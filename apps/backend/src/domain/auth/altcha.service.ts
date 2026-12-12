import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createChallenge, randomInt, verifySolution, type Challenge } from "altcha-lib";
import { deriveKey } from "altcha-lib/algorithms/pbkdf2";
import { z } from "zod";
import type { EnvConfig } from "../../config/env.schema.js";
import { PrismaService } from "../../prisma/prisma.service.js";

const DEV_SECRET = "dev-only-insecure-altcha-secret-change-me";
const TTL_SECONDS = 5 * 60;
// Deterministic mode: the browser derives keys one counter at a time, `cost` PBKDF2
// iterations each, until it hits the secret counter. Expected work is counter * cost
// (~1M iterations, about a second), so the counter range must NOT scale with `cost`.
const COUNTER_MIN = 500;
const COUNTER_MAX = 1500;

const payloadSchema = z.object({
  challenge: z.object({
    parameters: z.looseObject({}),
    signature: z.string(),
  }),
  solution: z.object({
    counter: z.number(),
    derivedKey: z.string(),
    time: z.number().optional(),
  }),
});

/** Proof-of-work captcha (altcha). Challenges are signed (stateless) and single-use. */
@Injectable()
export class AltchaService {
  private readonly hmacSignatureSecret: string;
  private readonly hmacKeySignatureSecret: string;
  private readonly cost: number;

  constructor(
    config: ConfigService<EnvConfig, true>,
    private readonly prisma: PrismaService,
  ) {
    const secret = config.get("ALTCHA_SECRET") ?? DEV_SECRET;
    this.hmacSignatureSecret = secret;
    this.hmacKeySignatureSecret = `${secret}:key`;
    this.cost = config.get("ALTCHA_COST");
  }

  createChallenge() {
    return createChallenge({
      algorithm: "PBKDF2/SHA-256",
      cost: this.cost,
      counter: randomInt(COUNTER_MIN, COUNTER_MAX),
      deriveKey,
      expiresAt: Math.floor(Date.now() / 1000) + TTL_SECONDS,
      hmacSignatureSecret: this.hmacSignatureSecret,
      hmacKeySignatureSecret: this.hmacKeySignatureSecret,
    });
  }

  /** `payload` is the base64 JSON the widget submits. True once per challenge. */
  async verify(payload: string | undefined): Promise<boolean> {
    if (!payload) return false;
    let parsed;
    try {
      parsed = payloadSchema.parse(JSON.parse(Buffer.from(payload, "base64").toString("utf8")));
      const result = await verifySolution({
        challenge: parsed.challenge as unknown as Challenge,
        solution: parsed.solution,
        deriveKey,
        hmacSignatureSecret: this.hmacSignatureSecret,
        hmacKeySignatureSecret: this.hmacKeySignatureSecret,
      });
      if (!result.verified) return false;
    } catch {
      return false;
    }
    return this.consume(parsed.challenge.signature);
  }

  /** Replay protection: the first use of a signature wins. */
  private async consume(signature: string) {
    try {
      await this.prisma.altchaUsedChallenge.create({
        data: { signature, expiresAt: new Date(Date.now() + TTL_SECONDS * 1000) },
      });
      // Opportunistic cleanup keeps the table tiny.
      await this.prisma.altchaUsedChallenge.deleteMany({
        where: { expiresAt: { lt: new Date() } },
      });
      return true;
    } catch {
      return false;
    }
  }
}
