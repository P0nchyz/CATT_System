import { Module } from "@nestjs/common";
import { AuditModule } from "../../shared/audit/index.js";
import { IdentityModule } from "../identity/index.js";
import { AcademiaService } from "./academia.service.js";
import { AcademiasController } from "./academias.controller.js";
import { AdminAcademiasController } from "./admin-academias.controller.js";

@Module({
  imports: [AuditModule, IdentityModule],
  controllers: [AcademiasController, AdminAcademiasController],
  providers: [AcademiaService],
  exports: [AcademiaService],
})
export class AcademiaModule {}
