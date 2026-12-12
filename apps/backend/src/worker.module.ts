import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { envSchema } from "./config/env.schema.js";
import { PrismaModule } from "./prisma/prisma.module.js";
import { QueueModule } from "./shared/event-bus/index.js";
import { WorkerHeartbeatModule } from "./shared/health/index.js";
import { LoggingModule } from "./shared/logging/index.js";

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
    WorkerHeartbeatModule,
  ],
})
/** Job handlers register here with `boss.work(...)`; none exist yet. */
export class WorkerModule {}
