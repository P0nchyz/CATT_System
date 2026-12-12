import { Controller, Get } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { HealthCheck, HealthCheckService, HealthIndicatorService } from "@nestjs/terminus";
import { PrismaService } from "../../prisma/prisma.service.js";
import { BossService } from "../event-bus/index.js";
import { Public } from "../security/index.js";
import { StorageService } from "../storage/index.js";

const PROBE_TIMEOUT_MS = 3000;

@Public()
@ApiTags("health")
@Controller("health")
export class HealthController {
  constructor(
    private readonly health: HealthCheckService,
    private readonly indicator: HealthIndicatorService,
    private readonly prisma: PrismaService,
    private readonly boss: BossService,
    private readonly storage: StorageService,
  ) {}

  /** Process is up. No dependencies: use for liveness / container healthchecks. */
  @ApiOperation({ summary: "Liveness: the process is up" })
  @Get("live")
  live() {
    return { status: "ok" };
  }

  /** Dependencies reachable. Responds 503 listing what is down. */
  @ApiOperation({ summary: "Readiness: database, queue and storage reachable (503 if not)" })
  @Get("ready")
  @HealthCheck()
  ready() {
    return this.health.check([
      () =>
        this.indicator
          .check("database")
          .attempt(async () => {
            await this.prisma.$queryRaw`SELECT 1`;
          })
          .withTimeout(PROBE_TIMEOUT_MS),
      () =>
        this.indicator
          .check("queue")
          .attempt(async () => {
            await this.boss.boss.getQueues();
          })
          .withTimeout(PROBE_TIMEOUT_MS),
      () =>
        this.indicator
          .check("storage")
          .attempt(async () => {
            await this.storage.ping();
          })
          .withTimeout(PROBE_TIMEOUT_MS),
    ]);
  }
}
