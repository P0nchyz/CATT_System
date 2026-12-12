import { Module } from "@nestjs/common";
import { AuditModule } from "../../shared/audit/index.js";
import { SecurityModule } from "../../shared/security/index.js";
import { ArchivoModule } from "../archivo/index.js";
import { MessagingController } from "./messaging.controller.js";
import { MessagingGateway } from "./messaging.gateway.js";
import { MessagingService } from "./messaging.service.js";

@Module({
  imports: [AuditModule, ArchivoModule, SecurityModule],
  controllers: [MessagingController],
  providers: [MessagingService, MessagingGateway],
  exports: [MessagingService, MessagingGateway],
})
export class MessagingModule {}
