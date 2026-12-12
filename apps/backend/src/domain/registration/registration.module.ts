import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/index.js";
import { IdentityModule } from "../identity/index.js";
import { InvitationsController } from "./invitations.controller.js";
import { RegistrationController } from "./registration.controller.js";

@Module({
  imports: [IdentityModule, AuthModule],
  controllers: [RegistrationController, InvitationsController],
})
export class RegistrationModule {}
