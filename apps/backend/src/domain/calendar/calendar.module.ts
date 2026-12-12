import { Module } from "@nestjs/common";
import { AuditModule } from "../../shared/audit/index.js";
import { ClockModule } from "../../shared/clock/index.js";
import { AdminCalendarController } from "./admin-calendar.controller.js";
import { CalendarController } from "./calendar.controller.js";
import { CalendarService } from "./calendar.service.js";

@Module({
  imports: [AuditModule, ClockModule],
  controllers: [CalendarController, AdminCalendarController],
  providers: [CalendarService],
  exports: [CalendarService],
})
export class CalendarModule {}
