import { Module } from "@nestjs/common";
import { AuditModule } from "../../shared/audit/index.js";
import { NotificationModule } from "../notification/index.js";
import { InvitationService } from "./invitation.service.js";
import { IdentityService } from "./identity.service.js";
import { PasswordService } from "./password.service.js";

@Module({
  imports: [AuditModule, NotificationModule],
  providers: [IdentityService, InvitationService, PasswordService],
  exports: [IdentityService, InvitationService, PasswordService],
})
export class IdentityModule {}
