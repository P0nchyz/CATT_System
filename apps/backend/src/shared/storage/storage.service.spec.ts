import type { ConfigService } from "@nestjs/config";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { StorageService } from "./storage.service.js";

const s3Error = (name: string, status?: number) =>
  Object.assign(new Error(name), { name, $metadata: { httpStatusCode: status } });

function setup(env: Record<string, unknown> = {}) {
  const values: Record<string, unknown> = {
    S3_ENDPOINT: "http://localhost:8333",
    S3_REGION: "us-east-1",
    S3_BUCKET: "catt-files",
    S3_FORCE_PATH_STYLE: true,
    NODE_ENV: "development",
    ...env,
  };
  const service = new StorageService({ get: (k: string) => values[k] } as unknown as ConfigService<
    never,
    true
  >);
  const send = vi.fn();
  (service as unknown as { client: unknown }).client = { send, destroy: vi.fn() };
  const sleep = vi
    .spyOn(service as unknown as { sleep: () => Promise<void> }, "sleep")
    .mockResolvedValue();
  const commands = () => send.mock.calls.map(([c]) => c.constructor.name);
  return { service, send, sleep, commands };
}

describe("StorageService.ensureBucket", () => {
  let t: ReturnType<typeof setup>;
  beforeEach(() => {
    t = setup();
  });

  it("does nothing when the bucket exists", async () => {
    t.send.mockResolvedValueOnce({});
    await expect(t.service.ensureBucket()).resolves.toBe("exists");
    expect(t.commands()).toEqual(["HeadBucketCommand"]);
  });

  it("creates the bucket when it is missing", async () => {
    t.send.mockRejectedValueOnce(s3Error("NotFound", 404)).mockResolvedValueOnce({});
    await expect(t.service.ensureBucket()).resolves.toBe("created");
    expect(t.commands()).toEqual(["HeadBucketCommand", "CreateBucketCommand"]);
  });

  it("treats losing a creation race as success", async () => {
    t.send
      .mockRejectedValueOnce(s3Error("NotFound", 404))
      .mockRejectedValueOnce(s3Error("BucketAlreadyOwnedByYou", 409));
    await expect(t.service.ensureBucket()).resolves.toBe("exists");
  });

  it("retries while storage is unreachable, then succeeds", async () => {
    t.send
      .mockRejectedValueOnce(new Error("ECONNREFUSED"))
      .mockRejectedValueOnce(s3Error("InternalError", 503))
      .mockResolvedValueOnce({});
    await expect(t.service.ensureBucket()).resolves.toBe("exists");
    expect(t.sleep).toHaveBeenCalledTimes(2);
  });

  it("gives up after the last attempt", async () => {
    t.send.mockRejectedValue(new Error("ECONNREFUSED"));
    await expect(t.service.ensureBucket()).rejects.toThrow("ECONNREFUSED");
    expect(t.send).toHaveBeenCalledTimes(8);
  });

  it("fails fast on auth errors without retrying", async () => {
    t.send.mockRejectedValue(s3Error("Forbidden", 403));
    await expect(t.service.ensureBucket()).rejects.toThrow("Forbidden");
    expect(t.send).toHaveBeenCalledTimes(1);
    expect(t.sleep).not.toHaveBeenCalled();
  });
});

describe("StorageService.onModuleInit", () => {
  it("never throws, even when storage is down", async () => {
    const t = setup();
    t.send.mockRejectedValue(s3Error("Forbidden", 403));
    await expect(t.service.onModuleInit()).resolves.toBeUndefined();
  });

  it("skips bucket creation in production by default", async () => {
    const t = setup({ NODE_ENV: "production" });
    await t.service.onModuleInit();
    expect(t.send).not.toHaveBeenCalled();
  });

  it("honours an explicit S3_CREATE_BUCKET=true in production", async () => {
    const t = setup({ NODE_ENV: "production", S3_CREATE_BUCKET: true });
    t.send.mockResolvedValueOnce({});
    await t.service.onModuleInit();
    expect(t.send).toHaveBeenCalledTimes(1);
  });
});
