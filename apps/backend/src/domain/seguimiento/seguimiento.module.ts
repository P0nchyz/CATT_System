import { Module } from "@nestjs/common";
import { AuditModule } from "../../shared/audit/index.js";
import { ClockModule } from "../../shared/clock/index.js";
import { MessagingModule } from "../messaging/index.js";
import { NotificationModule } from "../notification/index.js";
import { ProfileModule } from "../profile/index.js";
import { ProtocoloModule } from "../protocolo/index.js";
import { DirectoryService } from "./directory.service.js";
import { EjecucionService } from "./ejecucion.service.js";
import { GrupoService } from "./grupo.service.js";
import { ResultadoService } from "./resultado.service.js";
import { SeguimientoScanners } from "./seguimiento.scanners.js";
import {
  AdminDirectoryController,
  AdminGruposController,
  EjecucionesController,
  GruposController,
} from "./seguimiento.controller.js";

@Module({
  imports: [
    AuditModule,
    ClockModule,
    MessagingModule,
    NotificationModule,
    ProfileModule,
    ProtocoloModule,
  ],
  controllers: [
    AdminDirectoryController,
    AdminGruposController,
    GruposController,
    EjecucionesController,
  ],
  providers: [
    DirectoryService,
    GrupoService,
    EjecucionService,
    ResultadoService,
    SeguimientoScanners,
  ],
  exports: [GrupoService],
})
export class SeguimientoModule {}
