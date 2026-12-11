import { Module, OnApplicationBootstrap } from "@nestjs/common";
import { ConfigModule, ConfigService } from "@nestjs/config";
import { envSchema, type EnvConfig } from "./config/env.schema.js";
import { PrismaModule } from "./prisma/prisma.module.js";
import { QueueModule, BossService } from "./shared/event-bus/index.js";
import { WorkerHeartbeatModule } from "./shared/health/index.js";
import { LoggingModule } from "./shared/logging/index.js";
import { NotificationModule, SendEmailHandler } from "./domain/notification/index.js";

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      validationSchema: envSchema,
      envFilePath: ["../../.env"],
    }),
    LoggingModule,
    PrismaModule,
    QueueModule.register("worker"),
    NotificationModule,
    WorkerHeartbeatModule,
  ],
})
export class WorkerModule implements OnApplicationBootstrap {
  constructor(
    private readonly boss: BossService,
    private readonly config: ConfigService<EnvConfig, true>,
    private readonly sendEmail: SendEmailHandler,
  ) {}

  async onApplicationBootstrap() {
    const localConcurrency = this.config.get("WORKER_CONCURRENCY");
    await this.boss.work("send-email", (jobs) => this.sendEmail.handle(jobs), {
      localConcurrency,
    });
  }
}
