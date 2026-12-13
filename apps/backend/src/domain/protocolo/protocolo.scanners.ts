import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service.js";
import { ClockService, fromDbDate } from "../../shared/clock/index.js";
import { DomainEvents } from "../../shared/events/index.js";
import { SchedulerService } from "../../shared/scheduler/index.js";

const nextDay = (date: string) => {
  const d = new Date(`${date}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};

/**
 * Time-based checks of the protocolo domain. They ask the database what is due today (by the
 * business clock, which the demo can move) and emit events; the notification rules do the rest and
 * ignore repeats, so running a scan twice, or after a missed day, is harmless.
 */
@Injectable()
export class ProtocoloScanners {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: ClockService,
    private readonly events: DomainEvents,
    scheduler: SchedulerService,
  ) {
    scheduler.register({
      name: "protocolo.review-deadlines",
      cron: "0 7 * * *",
      run: () => this.reviewDeadlines(),
    });
  }

  /**
   * Sinodales who have not uploaded this round's evaluation: told the day before the due date, and
   * (with personal) once it has passed.
   */
  async reviewDeadlines() {
    const today = await this.clock.today();
    const tomorrow = nextDay(today);
    const slots = await this.prisma.sinodalSlot.findMany({
      where: {
        sinodalId: { not: null },
        dueDate: { not: null },
        protocolo: { state: { in: ["IN_EVALUATION", "SINODAL_SELECTION"] } },
      },
      include: {
        protocolo: { select: { round: true } },
        evaluaciones: { select: { round: true } },
      },
    });
    for (const s of slots) {
      const round = s.protocolo.round;
      if (s.evaluaciones.some((e) => e.round === round)) continue;
      const dueDate = fromDbDate(s.dueDate!);
      const data = {
        protocoloId: s.protocoloId,
        slot: s.slot,
        round,
        profesorId: s.sinodalId,
        dueDate,
      };
      if (dueDate === tomorrow) {
        this.events.emit({ type: "protocolo.review_due", recipients: [], data });
      } else if (dueDate < today) {
        this.events.emit({ type: "protocolo.review_overdue", recipients: [], data });
      }
    }
  }
}
