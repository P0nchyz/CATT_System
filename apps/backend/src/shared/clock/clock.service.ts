import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { EnvConfig } from "../../config/env.schema.js";
import { PrismaService } from "../../prisma/prisma.service.js";
import { AuditService } from "../audit/index.js";
import { fromDbDate, institutionDate, toDbDate } from "./institution-date.js";

/**
 * The only place business rules get "today" from (period states, deadlines, ...).
 * It is a calendar day in the institution's time zone, and can be moved for demos when
 * `DEMO_CLOCK` is on. Security timers (sessions, lockouts, invitation expiry) deliberately
 * keep using real time and must not use this.
 */
@Injectable()
export class ClockService {
  readonly demoEnabled: boolean;

  constructor(
    config: ConfigService<EnvConfig, true>,
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {
    this.demoEnabled = config.get("DEMO_CLOCK");
  }

  /** `YYYY-MM-DD`. */
  async today(): Promise<string> {
    return (await this.snapshot()).today;
  }

  async snapshot(): Promise<{ today: string; simulated: boolean }> {
    // A leftover row is ignored when the demo flag is off.
    const row = this.demoEnabled
      ? await this.prisma.simulatedClock.findUnique({ where: { id: 1 } })
      : null;
    return row
      ? { today: fromDbDate(row.today), simulated: true }
      : { today: institutionDate(new Date()), simulated: false };
  }

  /** Callers check `demoEnabled` first. */
  async simulate(actorId: string, date: string) {
    await this.prisma.$transaction(async (tx) => {
      await tx.simulatedClock.upsert({
        where: { id: 1 },
        create: { id: 1, today: toDbDate(date) },
        update: { today: toDbDate(date) },
      });
      await this.audit.record(tx, {
        actorId,
        action: "clock.simulated",
        entityType: "clock",
        entityId: "1",
        metadata: { date },
      });
    });
  }

  async reset(actorId: string) {
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.simulatedClock.deleteMany({});
      if (count === 0) return;
      await this.audit.record(tx, {
        actorId,
        action: "clock.reset",
        entityType: "clock",
        entityId: "1",
      });
    });
  }
}
