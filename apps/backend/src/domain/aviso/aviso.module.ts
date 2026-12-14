import { Module } from "@nestjs/common";
import { AuditModule } from "../../shared/audit/index.js";
import { ClockModule } from "../../shared/clock/index.js";
import { ArchivoModule } from "../archivo/index.js";
import { NotificationModule } from "../notification/index.js";
import { AvisoService } from "./aviso.service.js";
import { AvisosController } from "./avisos.controller.js";

@Module({
  imports: [AuditModule, ArchivoModule, ClockModule, NotificationModule],
  controllers: [AvisosController],
  providers: [AvisoService],
})
export class AvisoModule {}
