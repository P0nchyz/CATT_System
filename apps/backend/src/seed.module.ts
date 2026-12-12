import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { envSchema } from "./config/env.schema.js";
import { AcademiaModule } from "./domain/academia/index.js";
import { CalendarModule } from "./domain/calendar/index.js";
import { IdentityModule } from "./domain/identity/index.js";
import { ProtocoloModule } from "./domain/protocolo/index.js";
import { PrismaModule } from "./prisma/prisma.module.js";

/** Minimal graph for the seed: the domain services, no HTTP server or queue. */
@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      validationSchema: envSchema,
      envFilePath: ["../../.env"],
    }),
    PrismaModule,
    IdentityModule,
    AcademiaModule,
    CalendarModule,
    ProtocoloModule,
  ],
})
export class SeedModule {}
