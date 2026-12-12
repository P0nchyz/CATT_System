import { Module } from "@nestjs/common";
import { AuditModule } from "../../shared/audit/index.js";
import { ArchivoModule } from "../archivo/index.js";
import { ProfileController } from "./profile.controller.js";
import { ProfileService } from "./profile.service.js";

@Module({
  imports: [AuditModule, ArchivoModule],
  controllers: [ProfileController],
  providers: [ProfileService],
  exports: [ProfileService],
})
export class ProfileModule {}
