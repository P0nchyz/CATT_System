import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { envSchema } from "./config/env.schema.js";
import { IdentityModule } from "./domain/identity/index.js";
import { PrismaModule } from "./prisma/prisma.module.js";

/** Minimal graph for the CLI: no HTTP server, queue or storage, so it works with the API down. */
@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      validationSchema: envSchema,
      envFilePath: ["../../.env"],
    }),
    PrismaModule,
    IdentityModule,
  ],
})
export class CliModule {}
