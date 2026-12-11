import { Module } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { LoggerModule } from "nestjs-pino";
import type { EnvConfig } from "../../config/env.schema.js";
import { buildPinoOptions } from "./pino-options.js";

/** Structured JSON logs (pretty in development), with one request log line per API call. */
@Module({
  imports: [
    LoggerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<EnvConfig, true>) =>
        buildPinoOptions({
          LOG_LEVEL: config.get("LOG_LEVEL"),
          LOG_PRETTY: config.get("LOG_PRETTY"),
          NODE_ENV: config.get("NODE_ENV"),
        }),
    }),
  ],
})
export class LoggingModule {}
