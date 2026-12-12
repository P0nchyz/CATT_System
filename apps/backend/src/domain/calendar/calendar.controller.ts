import { Controller, Get, Param, ParseUUIDPipe } from "@nestjs/common";
import { ApiOkResponse, ApiOperation, ApiTags } from "@nestjs/swagger";
import {
  clockSchema,
  currentPeriodoSchema,
  periodoDetailSchema,
  periodoListSchema,
  type Clock,
  type CurrentPeriodo,
  type PeriodoDetail,
  type PeriodoList,
} from "@CATT_System/contracts";
import { zodSchema } from "../../shared/docs/index.js";
import { ClockService } from "../../shared/clock/index.js";
import { asHttp } from "./calendar.errors.js";
import { CalendarService } from "./calendar.service.js";

/** Read access for everyone logged in. */
@ApiTags("calendar")
@Controller()
export class CalendarController {
  constructor(
    private readonly calendar: CalendarService,
    private readonly clock: ClockService,
  ) {}

  @ApiOperation({ summary: "The system's 'today' and whether it is simulated (demo)" })
  @ApiOkResponse({ schema: zodSchema(clockSchema) })
  @Get("clock")
  async today(): Promise<Clock> {
    return { ...(await this.clock.snapshot()), demoEnabled: this.clock.demoEnabled };
  }

  @ApiOperation({ summary: "All periods, oldest first" })
  @ApiOkResponse({ schema: zodSchema(periodoListSchema) })
  @Get("periodos")
  async list(): Promise<PeriodoList> {
    return { items: await this.calendar.list() };
  }

  @ApiOperation({ summary: "The current period (null in a gap) and the next one" })
  @ApiOkResponse({ schema: zodSchema(currentPeriodoSchema) })
  @Get("periodos/current")
  current(): Promise<CurrentPeriodo> {
    return this.calendar.current();
  }

  @ApiOperation({ summary: "One period with its events" })
  @ApiOkResponse({ schema: zodSchema(periodoDetailSchema) })
  @Get("periodos/:id")
  detail(@Param("id", ParseUUIDPipe) id: string): Promise<PeriodoDetail> {
    return asHttp(() => this.calendar.detail(id));
  }
}
