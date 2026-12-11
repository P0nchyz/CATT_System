import { Injectable, Logger } from "@nestjs/common";
import type { Job } from "pg-boss";
import type { QueuePayload } from "../../shared/event-bus/index.js";
import { PrismaService } from "../../prisma/prisma.service.js";

@Injectable()
export class SendEmailHandler {
  private readonly logger = new Logger(SendEmailHandler.name);

  constructor(private readonly prisma: PrismaService) {}

  /** Throw on failure so pg-boss retries. Must be idempotent (at-least-once delivery). */
  async handle(jobs: Job<QueuePayload<"send-email">>[]) {
    for (const job of jobs) {
      this.logger.log(`TODO send email to ${job.data.to} (job ${job.id})`);
    }
  }
}
