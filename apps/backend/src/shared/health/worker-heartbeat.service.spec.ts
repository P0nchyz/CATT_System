import type { ConfigService } from "@nestjs/config";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BossService } from "../event-bus/index.js";
import { WorkerHeartbeat } from "./worker-heartbeat.service.js";

describe("WorkerHeartbeat", () => {
  let dir: string;
  let file: string;
  const getQueues = vi.fn();

  const make = () =>
    new WorkerHeartbeat(
      {
        get: (k: string) =>
          ({ WORKER_HEARTBEAT_FILE: file, WORKER_HEARTBEAT_INTERVAL_SECONDS: 15 })[k],
      } as unknown as ConfigService<never, true>,
      { boss: { getQueues } } as unknown as BossService,
    );

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "hb-"));
    file = join(dir, "heartbeat");
    getQueues.mockReset();
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  it("writes the heartbeat when the queue answers", async () => {
    getQueues.mockResolvedValue([]);
    expect(await make().beat()).toBe(true);
    expect(Number(await readFile(file, "utf8"))).toBeGreaterThan(0);
  });

  it("does not write when the queue is unreachable, and never throws", async () => {
    getQueues.mockRejectedValue(new Error("connection refused"));
    expect(await make().beat()).toBe(false);
    await expect(stat(file)).rejects.toThrow();
  });

  it("does not write when the queue hangs past the probe timeout", async () => {
    vi.useFakeTimers();
    try {
      getQueues.mockReturnValue(new Promise(() => {}));
      const pending = make().beat();
      await vi.advanceTimersByTimeAsync(5001);
      expect(await pending).toBe(false);
    } finally {
      vi.useRealTimers();
    }
    await expect(stat(file)).rejects.toThrow();
  });

  it("removes the heartbeat on shutdown so a stopped worker is not healthy", async () => {
    getQueues.mockResolvedValue([]);
    const hb = make();
    await hb.beat();
    await hb.onModuleDestroy();
    await expect(stat(file)).rejects.toThrow();
  });
});
