import { Module } from "@nestjs/common";
import { IdentityModule } from "../identity/index.js";
import { ProfesoresController } from "./profesores.controller.js";
import { RegistrationsController } from "./registrations.controller.js";

@Module({
  imports: [IdentityModule],
  controllers: [RegistrationsController, ProfesoresController],
})
export class AdminModule {}
