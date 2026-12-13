import { Module } from "@nestjs/common";
import { AuditModule } from "../../shared/audit/index.js";
import { ClockModule } from "../../shared/clock/index.js";
import { MessagingModule } from "../messaging/index.js";
import { NotificationModule } from "../notification/index.js";
import { ProtocoloModule } from "../protocolo/index.js";
import { EjecucionService } from "./ejecucion.service.js";
import { GrupoService } from "./grupo.service.js";
import { ResultadoService } from "./resultado.service.js";
import { SeguimientoScanners } from "./seguimiento.scanners.js";
import {
  AdminGruposController,
  EjecucionesController,
  GruposController,
} from "./seguimiento.controller.js";

@Module({
  imports: [AuditModule, ClockModule, MessagingModule, NotificationModule, ProtocoloModule],
  controllers: [AdminGruposController, GruposController, EjecucionesController],
  providers: [GrupoService, EjecucionService, ResultadoService, SeguimientoScanners],
  exports: [GrupoService],
})
export class SeguimientoModule {}
