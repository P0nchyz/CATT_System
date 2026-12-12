import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import {
  CreateBucketCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import type { EnvConfig } from "../../config/env.schema.js";

const ALREADY_THERE = new Set(["BucketAlreadyOwnedByYou", "BucketAlreadyExists"]);
const MISSING = new Set(["NotFound", "NoSuchBucket"]);

type S3Error = { name?: string; $metadata?: { httpStatusCode?: number } };

/** No HTTP status means we never got an answer (storage still booting); 5xx is the server's fault. */
function isTransient(e: S3Error) {
  const status = e.$metadata?.httpStatusCode;
  return status === undefined || status >= 500;
}

@Injectable()
export class StorageService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(StorageService.name);
  readonly client: S3Client;
  readonly bucket: string;
  private readonly createBucketOnStart: boolean;

  constructor(config: ConfigService<EnvConfig, true>) {
    const accessKeyId = config.get("S3_ACCESS_KEY_ID");
    const secretAccessKey = config.get("S3_SECRET_ACCESS_KEY");
    this.bucket = config.get("S3_BUCKET");
    this.createBucketOnStart =
      config.get("S3_CREATE_BUCKET") ?? config.get("NODE_ENV") !== "production";
    this.client = new S3Client({
      endpoint: config.get("S3_ENDPOINT"),
      region: config.get("S3_REGION"),
      forcePathStyle: config.get("S3_FORCE_PATH_STYLE"),
      ...(accessKeyId && secretAccessKey && { credentials: { accessKeyId, secretAccessKey } }),
    });
  }

  /**
   * Never blocks or crashes startup: if storage stays unreachable the API still serves
   * everything else, and `/api/health/ready` reports `storage` as down.
   */
  async onModuleInit() {
    if (!this.createBucketOnStart) return;
    try {
      const result = await this.ensureBucket();
      if (result === "created") this.logger.log(`Created bucket "${this.bucket}"`);
    } catch (e) {
      this.logger.error(`Could not ensure bucket "${this.bucket}": ${(e as Error).message}`);
    }
  }

  onModuleDestroy() {
    this.client.destroy();
  }

  /**
   * Idempotent and safe to run from several processes at once (API and worker may race:
   * losing the race counts as success). Retries while the storage service is still starting;
   * auth and configuration errors fail immediately.
   */
  async ensureBucket(): Promise<"exists" | "created"> {
    const attempts = 8;
    for (let attempt = 1; ; attempt++) {
      try {
        return await this.headOrCreate();
      } catch (e) {
        if (!isTransient(e as S3Error) || attempt === attempts) throw e;
        const delay = Math.min(500 * 2 ** (attempt - 1), 5000);
        this.logger.warn(
          `Storage not ready (attempt ${attempt}/${attempts}), retrying in ${delay}ms`,
        );
        await this.sleep(delay);
      }
    }
  }

  /** Throws unless the bucket is reachable with the configured credentials. */
  async ping(): Promise<void> {
    await this.client.send(new HeadBucketCommand({ Bucket: this.bucket }));
  }

  async put(key: string, body: Buffer, contentType: string): Promise<void> {
    await this.client.send(
      new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: body, ContentType: contentType }),
    );
  }

  /** Whole object in memory: meant for small files (the largest we store is 10 MB). */
  async get(key: string): Promise<Buffer> {
    const res = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
    if (!res.Body) throw new Error(`Empty object "${key}"`);
    return Buffer.from(await res.Body.transformToByteArray());
  }

  async delete(key: string): Promise<void> {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }

  protected sleep(ms: number) {
    return new Promise<void>((resolve) => setTimeout(resolve, ms));
  }

  private async headOrCreate(): Promise<"exists" | "created"> {
    try {
      await this.ping();
      return "exists";
    } catch (e) {
      if (!MISSING.has((e as S3Error).name ?? "")) throw e;
    }
    try {
      await this.client.send(new CreateBucketCommand({ Bucket: this.bucket }));
      return "created";
    } catch (e) {
      if (ALREADY_THERE.has((e as S3Error).name ?? "")) return "exists";
      throw e;
    }
  }
}
