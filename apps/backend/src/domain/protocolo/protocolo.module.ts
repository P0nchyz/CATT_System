import { Module } from "@nestjs/common";
import { AuditModule } from "../../shared/audit/index.js";
import { ArchivoModule } from "../archivo/index.js";
import { CalendarModule } from "../calendar/index.js";
import { ClockModule } from "../../shared/clock/index.js";
import { NotificationModule } from "../notification/index.js";
import { PropuestaModule } from "../propuesta/index.js";
import { ProfileModule } from "../profile/index.js";
import { IdentityModule } from "../identity/index.js";
import { ProtocoloEvaluacionService } from "./protocolo.evaluacion.service.js";
import { ProtocoloSinodalService } from "./protocolo.sinodal.service.js";
import { ProtocoloReviewService } from "./protocolo.review.service.js";
import { ProtocoloScanners } from "./protocolo.scanners.js";
import { ProtocoloService } from "./protocolo.service.js";
import { ProtocolosController } from "./protocolos.controller.js";

@Module({
  imports: [
    AuditModule,
    ArchivoModule,
    CalendarModule,
    ClockModule,
    IdentityModule,
    NotificationModule,
    ProfileModule,
    PropuestaModule,
  ],
  controllers: [ProtocolosController],
  providers: [
    ProtocoloService,
    ProtocoloReviewService,
    ProtocoloSinodalService,
    ProtocoloEvaluacionService,
    ProtocoloScanners,
  ],
  exports: [ProtocoloService],
})
export class ProtocoloModule {}
