import {
  DeleteBucketCommand,
  DeleteObjectCommand,
  HeadBucketCommand,
  PutObjectCommand,
  GetObjectCommand,
} from "@aws-sdk/client-s3";
import { ConfigModule } from "@nestjs/config";
import { Test } from "@nestjs/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { envSchema } from "../src/config/env.schema.js";
import { StorageModule, StorageService } from "../src/shared/storage/index.js";

describe("StorageService (integration, SeaweedFS)", () => {
  let storage: StorageService;
  let close: () => Promise<void>;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true, validationSchema: envSchema }),
        StorageModule,
      ],
    }).compile();
    // Deliberately no init(): each test drives ensureBucket itself.
    storage = moduleRef.get(StorageService);
    close = () => moduleRef.close();
  });

  afterAll(async () => {
    await close();
  });

  it("creates the bucket, then finds it on the next call", async () => {
    // Start clean in case a previous run left the bucket behind.
    // A previous run may have left an object behind, which would block the bucket delete.
    await storage.client
      .send(new DeleteObjectCommand({ Bucket: storage.bucket, Key: "probe.txt" }))
      .catch(() => {});
    await storage.client.send(new DeleteBucketCommand({ Bucket: storage.bucket })).catch(() => {});

    expect(await storage.ensureBucket()).toBe("created");
    expect(await storage.ensureBucket()).toBe("exists");
    await expect(
      storage.client.send(new HeadBucketCommand({ Bucket: storage.bucket })),
    ).resolves.toBeDefined();
  });

  it("copes with concurrent callers (API and worker starting together)", async () => {
    // A previous run may have left an object behind, which would block the bucket delete.
    await storage.client
      .send(new DeleteObjectCommand({ Bucket: storage.bucket, Key: "probe.txt" }))
      .catch(() => {});
    await storage.client.send(new DeleteBucketCommand({ Bucket: storage.bucket })).catch(() => {});
    const results = await Promise.all(Array.from({ length: 6 }, () => storage.ensureBucket()));
    expect(results.filter((r) => r === "created").length).toBeLessThanOrEqual(1);
    await expect(storage.ping()).resolves.toBeUndefined();
  });

  it("can store and read back an object with the configured credentials", async () => {
    await storage.ensureBucket();
    await storage.client.send(
      new PutObjectCommand({ Bucket: storage.bucket, Key: "probe.txt", Body: "hola" }),
    );
    const res = await storage.client.send(
      new GetObjectCommand({ Bucket: storage.bucket, Key: "probe.txt" }),
    );
    expect(await res.Body!.transformToString()).toBe("hola");
  });
});
