import { Module } from "@nestjs/common";
import { AuditModule } from "../../shared/audit/index.js";
import { ArchivoModule } from "../archivo/index.js";
import { MessagingModule } from "../messaging/index.js";
import { NotificationModule } from "../notification/index.js";
import { ProfileModule } from "../profile/index.js";
import { PropuestaService } from "./propuesta.service.js";
import { PropuestasController } from "./propuestas.controller.js";

@Module({
  imports: [AuditModule, ArchivoModule, ProfileModule, MessagingModule, NotificationModule],
  controllers: [PropuestasController],
  providers: [PropuestaService],
  exports: [PropuestaService],
})
export class PropuestaModule {}
