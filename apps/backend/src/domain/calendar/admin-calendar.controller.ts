import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
} from "@nestjs/common";
import { ApiCreatedResponse, ApiOperation, ApiTags } from "@nestjs/swagger";
import {
  calendarEventInputSchema,
  periodoDetailSchema,
  periodoInputSchema,
  setClockRequestSchema,
  type PeriodoDetail,
} from "@CATT_System/contracts";
import { zodSchema } from "../../shared/docs/index.js";
import { ClockService } from "../../shared/clock/index.js";
import { SchedulerService } from "../../shared/scheduler/index.js";
import { CurrentUser, Roles, type AuthContext } from "../../shared/security/index.js";
import { asHttp } from "./calendar.errors.js";
import { CalendarService } from "./calendar.service.js";

/** Periods, their events and the demo clock. personal_CATT only. */
@ApiTags("admin")
@Roles("PERSONAL_CATT")
@Controller("admin")
export class AdminCalendarController {
  constructor(
    private readonly calendar: CalendarService,
    private readonly clock: ClockService,
    private readonly scheduler: SchedulerService,
  ) {}

  @ApiOperation({ summary: "Create a period" })
  @ApiCreatedResponse({ schema: zodSchema(periodoDetailSchema) })
  @Post("periodos")
  async create(@Body() body: unknown, @CurrentUser() me: AuthContext): Promise<PeriodoDetail> {
    const input = periodoInputSchema.parse(body);
    const id = await asHttp(() => this.calendar.create(me.userId, input));
    return asHttp(() => this.calendar.detail(id));
  }

  @ApiOperation({ summary: "Replace a period's year, term and dates" })
  @Put("periodos/:id")
  async update(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentUser() me: AuthContext,
  ): Promise<PeriodoDetail> {
    const input = periodoInputSchema.parse(body);
    await asHttp(() => this.calendar.update(me.userId, id, input));
    return asHttp(() => this.calendar.detail(id));
  }

  @ApiOperation({ summary: "Delete a period and its events (irreversible)" })
  @HttpCode(204)
  @Delete("periodos/:id")
  async remove(@Param("id", ParseUUIDPipe) id: string, @CurrentUser() me: AuthContext) {
    await asHttp(() => this.calendar.remove(me.userId, id));
  }

  @ApiOperation({ summary: "Add an event to a period" })
  @ApiCreatedResponse({ schema: zodSchema(periodoDetailSchema) })
  @Post("periodos/:id/events")
  async addEvent(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentUser() me: AuthContext,
  ): Promise<PeriodoDetail> {
    const input = calendarEventInputSchema.parse(body);
    await asHttp(() => this.calendar.addEvent(me.userId, id, input));
    return asHttp(() => this.calendar.detail(id));
  }

  @ApiOperation({ summary: "Replace an event's title, description and dates" })
  @HttpCode(204)
  @Put("events/:eventId")
  async updateEvent(
    @Param("eventId", ParseUUIDPipe) eventId: string,
    @Body() body: unknown,
    @CurrentUser() me: AuthContext,
  ) {
    const input = calendarEventInputSchema.parse(body);
    await asHttp(() => this.calendar.updateEvent(me.userId, eventId, input));
  }

  @ApiOperation({ summary: "Delete an event" })
  @HttpCode(204)
  @Delete("events/:eventId")
  async removeEvent(
    @Param("eventId", ParseUUIDPipe) eventId: string,
    @CurrentUser() me: AuthContext,
  ) {
    await asHttp(() => this.calendar.removeEvent(me.userId, eventId));
  }

  @ApiOperation({ summary: "Demo: move 'today' (only when DEMO_CLOCK is on)" })
  @HttpCode(204)
  @Put("clock")
  async simulate(@Body() body: unknown, @CurrentUser() me: AuthContext) {
    this.requireDemo();
    await this.clock.simulate(me.userId, setClockRequestSchema.parse(body).date);
    // What is due changes with the date: check now instead of waiting for the next day.
    await this.scheduler.runAllSoon();
  }

  @ApiOperation({ summary: "Demo: back to the real date" })
  @HttpCode(204)
  @Delete("clock")
  async resetClock(@CurrentUser() me: AuthContext) {
    this.requireDemo();
    await this.clock.reset(me.userId);
    await this.scheduler.runAllSoon();
  }

  private requireDemo() {
    if (!this.clock.demoEnabled) throw new ForbiddenException("Demo clock is disabled");
  }
}
