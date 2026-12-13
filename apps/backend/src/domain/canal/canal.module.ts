import { Module } from "@nestjs/common";
import { AuditModule } from "../../shared/audit/index.js";
import { ClockModule } from "../../shared/clock/index.js";
import { ArchivoModule } from "../archivo/index.js";
import { MessagingModule } from "../messaging/index.js";
import { NotificationModule } from "../notification/index.js";
import { ProfileModule } from "../profile/index.js";
import { CanalAccess } from "./canal.access.js";
import { AgendaController, CanalController, MyCanalesController } from "./canal.controller.js";
import { CanalScanners } from "./canal.scanners.js";
import { CanalService } from "./canal.service.js";

@Module({
  imports: [
    AuditModule,
    ArchivoModule,
    ClockModule,
    MessagingModule,
    NotificationModule,
    ProfileModule,
  ],
  controllers: [MyCanalesController, CanalController, AgendaController],
  providers: [CanalAccess, CanalService, CanalScanners],
})
export class CanalModule {}
