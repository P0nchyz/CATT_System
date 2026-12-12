import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { PgBoss, type Job, type SendOptions, type WorkOptions } from "pg-boss";
import type { EnvConfig } from "../../config/env.schema.js";
import { QUEUES, type QueueDef, type QueueName, type QueuePayload } from "./queues.js";

// Widened so the code also compiles while the registry is empty.
const REGISTRY: Record<string, QueueDef> = QUEUES;

export const BOSS_ROLE = Symbol("BOSS_ROLE");
export type BossRole = "api" | "worker";

@Injectable()
export class BossService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(BossService.name);
  readonly boss: PgBoss;

  constructor(
    config: ConfigService<EnvConfig, true>,
    @Inject(BOSS_ROLE) private readonly role: BossRole,
  ) {
    const isWorker = role === "worker";
    this.boss = new PgBoss({
      connectionString: config.get("DATABASE_URL"),
      schema: config.get("PGBOSS_SCHEMA"),
      application_name: `catt-${role}`,
      // Only the worker owns maintenance and cron scheduling.
      // TODO: verify these option names against pg-boss v12 docs.
      supervise: isWorker,
      schedule: isWorker,
    });
    this.boss.on("error", (e) => this.logger.error(e));
  }

  async onModuleInit() {
    await this.boss.start();
    // Object order matters: dead-letter queues are declared first.
    for (const q of Object.values(REGISTRY)) {
      await this.boss.createQueue(q.name, q.options);
    }
  }

  async onModuleDestroy() {
    await this.boss.stop({ graceful: true, timeout: 30_000 });
  }

  send<K extends QueueName>(name: K, data: QueuePayload<K>, opts?: SendOptions) {
    return this.boss.send(name, REGISTRY[name].schema.parse(data) as object, opts);
  }

  /**
   * Registers a handler. Payloads are re-validated per job: an invalid one can never
   * succeed, so it is moved to the queue's dead-letter queue (or failed if none) instead
   * of being retried, and the valid jobs of the batch still reach the handler.
   */
  work<K extends QueueName>(
    name: K,
    handler: (jobs: Job<QueuePayload<K>>[]) => Promise<void>,
    opts: WorkOptions = {},
  ) {
    const def = REGISTRY[name];
    return this.boss.work<QueuePayload<K>>(name, opts, async (jobs) => {
      const valid: Job<QueuePayload<K>>[] = [];
      for (const job of jobs) {
        const parsed = def.schema.safeParse(job.data);
        if (parsed.success) valid.push(job);
        else await this.rejectInvalid(name, job, parsed.error.message);
      }
      if (valid.length > 0) await handler(valid);
    });
  }

  private async rejectInvalid(name: QueueName, job: { id: string; data: unknown }, reason: string) {
    this.logger.error(`Invalid payload for job ${job.id} on "${name}": ${reason}`);
    const options: { deadLetter?: string } = REGISTRY[name].options ?? {};
    if (options.deadLetter) {
      await this.boss.send(options.deadLetter, {
        jobId: job.id,
        queue: name,
        data: job.data,
        reason,
      });
      await this.boss.complete(name, job.id);
    } else {
      await this.boss.fail(name, job.id, { reason });
    }
  }
}
