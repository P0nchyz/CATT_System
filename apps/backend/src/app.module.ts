import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { envSchema } from "./config/env.schema.js";
import { AppController } from "./app.controller.js";
import { AppService } from "./app.service.js";
import { AcademiaModule } from "./domain/academia/index.js";
import { AdminModule } from "./domain/admin/index.js";
import { CalendarModule } from "./domain/calendar/index.js";
import { CanalModule } from "./domain/canal/index.js";
import { ArchivoModule } from "./domain/archivo/index.js";
import { AuthModule } from "./domain/auth/index.js";
import { AvisoModule } from "./domain/aviso/index.js";
import { MessagingModule } from "./domain/messaging/index.js";
import { NotificationModule } from "./domain/notification/index.js";
import { ProfileModule } from "./domain/profile/index.js";
import { PropuestaModule } from "./domain/propuesta/index.js";
import { ProtocoloModule } from "./domain/protocolo/index.js";
import { RegistrationModule } from "./domain/registration/index.js";
import { SeguimientoModule } from "./domain/seguimiento/index.js";
import { PrismaModule } from "./prisma/prisma.module.js";
import { EventsModule } from "./shared/events/index.js";
import { AuditModule } from "./shared/audit/index.js";
import { HealthModule } from "./shared/health/index.js";
import { HttpModule } from "./shared/http/index.js";
import { LoggingModule } from "./shared/logging/index.js";
import { SecurityModule } from "./shared/security/index.js";
import { StorageModule } from "./shared/storage/index.js";
import { RealtimeModule } from "./shared/realtime/index.js";
import { SchedulerModule } from "./shared/scheduler/index.js";
import { QueueModule } from "./shared/event-bus/index.js";

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      validationSchema: envSchema,
      envFilePath: ["../../.env"],
    }),
    LoggingModule,
    PrismaModule,
    AuditModule,
    EventsModule,
    HttpModule,
    SecurityModule,
    RealtimeModule,
    SchedulerModule,
    AuthModule,
    RegistrationModule,
    AdminModule,
    AcademiaModule,
    ArchivoModule,
    AvisoModule,
    CalendarModule,
    CanalModule,
    NotificationModule,
    MessagingModule,
    ProfileModule,
    PropuestaModule,
    ProtocoloModule,
    SeguimientoModule,
    StorageModule,
    HealthModule,
    QueueModule.register("api"),
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
