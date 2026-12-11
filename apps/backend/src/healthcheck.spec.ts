import { mkdtemp, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { envSchema } from "./config/env.schema.js";
import { checkHeartbeat, DEFAULT_HEARTBEAT_FILE, DEFAULT_MAX_AGE_SECONDS } from "./healthcheck.js";

describe("checkHeartbeat", () => {
  let dir: string;
  let file: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "hb-"));
    file = join(dir, "heartbeat");
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  it("is unhealthy when the worker never wrote a heartbeat", async () => {
    expect(await checkHeartbeat(file, 45)).toMatchObject({ healthy: false });
  });

  it("is healthy for a fresh heartbeat", async () => {
    await writeFile(file, "x");
    expect(await checkHeartbeat(file, 45)).toEqual({ healthy: true });
  });

  it("is unhealthy once the heartbeat is older than the limit", async () => {
    await writeFile(file, "x");
    const old = new Date(Date.now() - 60_000);
    await utimes(file, old, old);
    const result = await checkHeartbeat(file, 45);
    expect(result).toMatchObject({ healthy: false });
    expect(result).toHaveProperty("reason", expect.stringContaining("60s ago"));
  });
});

describe("healthcheck defaults", () => {
  it("match the worker's env schema defaults", () => {
    const env = envSchema.parse({ DATABASE_URL: "postgresql://u:p@localhost:5432/x" });
    expect(env.WORKER_HEARTBEAT_FILE).toBe(DEFAULT_HEARTBEAT_FILE);
    // The limit must cover at least a few missed beats.
    expect(DEFAULT_MAX_AGE_SECONDS).toBeGreaterThanOrEqual(
      env.WORKER_HEARTBEAT_INTERVAL_SECONDS * 2,
    );
  });
});
