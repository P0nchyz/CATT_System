import { Injectable, Logger, OnApplicationBootstrap, Optional } from "@nestjs/common";
import { INSTITUTION_TIME_ZONE } from "@CATT_System/contracts";
import { BossService } from "../event-bus/index.js";

/** A periodic check ("what is due?"). It must be safe to run any number of times. */
export interface Scanner {
  /** Unique, e.g. `protocolo.review-deadlines`. */
  name: string;
  /** Cron expression, evaluated in the institution's time zone. */
  cron: string;
  run: () => Promise<void>;
}

/**
 * Time-based work. Domains register scanners in their constructors (like notification rules); the
 * cron entries live in pg-boss (the worker process enqueues them on schedule) and the scanners run
 * in the API process, which has the domain rules, the websocket and the presence of each user.
 * A scanner never remembers what it already did: it asks the database what is due and emits events
 * with dedupe keys, so a repeated run (or the demo clock moving) does no harm.
 */
@Injectable()
export class SchedulerService implements OnApplicationBootstrap {
  private readonly logger = new Logger(SchedulerService.name);
  private readonly scanners = new Map<string, Scanner>();

  constructor(@Optional() private readonly boss?: BossService) {}

  register(scanner: Scanner) {
    if (this.scanners.has(scanner.name))
      throw new Error(`Scanner ${scanner.name} registered twice`);
    this.scanners.set(scanner.name, scanner);
  }

  names() {
    return [...this.scanners.keys()];
  }

  async onApplicationBootstrap() {
    // Standalone contexts (seed, CLI, some tests) have no queue.
    if (!this.boss) return;
    for (const s of this.scanners.values()) {
      await this.boss.boss.schedule(
        "scheduler.run",
        s.cron,
        { name: s.name },
        { key: s.name, tz: INSTITUTION_TIME_ZONE, missed: "once" },
      );
    }
    await this.boss.work("scheduler.run", async (jobs) => {
      for (const job of jobs) await this.run(job.data.name);
    });
  }

  /** Runs one scanner now, in this process. */
  async run(name: string) {
    const scanner = this.scanners.get(name);
    if (!scanner) {
      this.logger.warn(`Unknown scanner "${name}" ignored`);
      return;
    }
    try {
      await scanner.run();
    } catch (error) {
      this.logger.error(`Scanner ${name} failed`, error);
      throw error;
    }
  }

  /** Asks for every scanner to run soon (the demo clock moved: what is due may have changed). */
  async runAllSoon() {
    if (!this.boss) return;
    for (const name of this.scanners.keys()) {
      // One pending job per scanner is enough, however many times the date moves.
      await this.boss.send("scheduler.run", { name }, { singletonKey: `soon:${name}` });
    }
  }
}
