import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { rm, writeFile } from "node:fs/promises";
import type { EnvConfig } from "../../config/env.schema.js";
import { BossService } from "../event-bus/index.js";

const PROBE_TIMEOUT_MS = 5000;

/**
 * The worker has no HTTP port, so its liveness is a file: while the process is running
 * and can reach the queue, it re-writes `WORKER_HEARTBEAT_FILE` every interval.
 * `dist/healthcheck.js` (the container healthcheck) fails when the file is missing or stale.
 *
 * A frozen event loop stops the timer, and an unreachable database stops the write, so
 * both show up as an old file.
 */
@Injectable()
export class WorkerHeartbeat implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(WorkerHeartbeat.name);
  private readonly file: string;
  private readonly intervalMs: number;
  private timer?: NodeJS.Timeout;

  constructor(
    config: ConfigService<EnvConfig, true>,
    private readonly boss: BossService,
  ) {
    this.file = config.get("WORKER_HEARTBEAT_FILE");
    this.intervalMs = config.get("WORKER_HEARTBEAT_INTERVAL_SECONDS") * 1000;
  }

  async onApplicationBootstrap() {
    await this.beat();
    this.timer = setInterval(() => void this.beat(), this.intervalMs);
    this.timer.unref();
  }

  async onModuleDestroy() {
    clearInterval(this.timer);
    // A stopped worker must not look alive.
    await rm(this.file, { force: true });
  }

  /** Writes the heartbeat only if the queue answers. Never throws. */
  async beat(): Promise<boolean> {
    try {
      await this.withTimeout(this.boss.boss.getQueues());
      await writeFile(this.file, String(Date.now()));
      return true;
    } catch (e) {
      this.logger.warn(`Heartbeat skipped, dependency unreachable: ${(e as Error).message}`);
      return false;
    }
  }

  private withTimeout<T>(promise: Promise<T>): Promise<T> {
    let timeout: NodeJS.Timeout;
    const timer = new Promise<never>((_, reject) => {
      timeout = setTimeout(() => reject(new Error("timed out")), PROBE_TIMEOUT_MS);
    });
    return Promise.race([promise, timer]).finally(() => clearTimeout(timeout));
  }
}
