import { Module } from "@nestjs/common";
import { AuditModule } from "../audit/index.js";
import { ClockService } from "./clock.service.js";

@Module({
  imports: [AuditModule],
  providers: [ClockService],
  exports: [ClockService],
})
export class ClockModule {}
