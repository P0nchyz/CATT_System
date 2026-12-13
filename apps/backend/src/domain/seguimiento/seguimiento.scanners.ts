import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service.js";
import { ClockService, toDbDate } from "../../shared/clock/index.js";
import { DomainEvents } from "../../shared/events/index.js";
import { SchedulerService } from "../../shared/scheduler/index.js";

/**
 * The titular is reminded once, after their group ended, of each protocolo whose stage they have not
 * finalized (the notification rule ignores repeats).
 */
@Injectable()
export class SeguimientoScanners {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: ClockService,
    private readonly events: DomainEvents,
    scheduler: SchedulerService,
  ) {
    scheduler.register({
      name: "seguimiento.finalize-due",
      cron: "0 7 * * *",
      run: () => this.finalizeDue(),
    });
  }

  async finalizeDue() {
    const today = await this.clock.today();
    const rows = await this.prisma.ejecucion.findMany({
      where: { state: "IN_PROGRESS", grupo: { endsOn: { lt: toDbDate(today) } } },
      include: { grupo: true, protocolo: { select: { title: true } } },
    });
    for (const e of rows) {
      this.events.emit({
        type: "seguimiento.finalize_due",
        recipients: [],
        data: {
          ejecucionId: e.id,
          titularId: e.grupo.titularId,
          code: e.grupo.code,
          title: e.protocolo.title,
        },
      });
    }
  }
}
