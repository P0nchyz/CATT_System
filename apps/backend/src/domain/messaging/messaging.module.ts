import { Module } from "@nestjs/common";
import { AuditModule } from "../../shared/audit/index.js";
import { SecurityModule } from "../../shared/security/index.js";
import { ArchivoModule } from "../archivo/index.js";
import { NotificationModule } from "../notification/index.js";
import { ProfileModule } from "../profile/index.js";
import { MessagingController } from "./messaging.controller.js";
import { MessagingService } from "./messaging.service.js";

@Module({
  imports: [AuditModule, ArchivoModule, NotificationModule, ProfileModule, SecurityModule],
  controllers: [MessagingController],
  providers: [MessagingService],
  exports: [MessagingService],
})
export class MessagingModule {}
