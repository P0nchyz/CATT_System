import { Injectable } from "@nestjs/common";
import { CanalAccess, isInvited } from "./canal.access.js";
import { PrismaService } from "../../prisma/prisma.service.js";
import { ClockService, toDbDate } from "../../shared/clock/index.js";
import { DomainEvents } from "../../shared/events/index.js";
import { SchedulerService } from "../../shared/scheduler/index.js";

const nextDay = (date: string) => {
  const d = new Date(`${date}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};

/**
 * The day before an assignment is due, the alumnos of its stage who have not handed in are told
 * (once: the notification rule ignores repeats, so re-running or a missed day is harmless).
 */
@Injectable()
export class CanalScanners {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: ClockService,
    private readonly events: DomainEvents,
    private readonly access: CanalAccess,
    scheduler: SchedulerService,
  ) {
    scheduler.register({
      name: "canal.assignment-due",
      cron: "0 7 * * *",
      run: () => this.assignmentsDue(),
    });
    scheduler.register({
      name: "canal.meeting-due",
      cron: "0 7 * * *",
      run: () => this.meetingsDue(),
    });
  }

  async assignmentsDue() {
    const dueOn = nextDay(await this.clock.today());
    const tareas = await this.prisma.canalTarea.findMany({
      where: {
        dueOn: toDbDate(dueOn),
        item: { entrega: { is: null }, ejecucion: { state: "IN_PROGRESS" } },
      },
      include: { item: { include: { ejecucion: { include: { intentos: true } } } } },
    });
    for (const t of tareas) {
      this.events.emit({
        type: "canal.assignment_due",
        recipients: [],
        data: {
          ejecucionId: t.item.ejecucionId,
          itemId: t.itemId,
          dueOn,
          userIds: t.item.ejecucion.intentos.map((i) => i.alumnoId),
        },
      });
    }
  }

  /** The day before a meeting, everyone who sees it is told (once per day and time). */
  async meetingsDue() {
    const heldOn = nextDay(await this.clock.today());
    const rows = await this.prisma.canalReunion.findMany({
      where: { heldOn: toDbDate(heldOn), item: { ejecucion: { state: "IN_PROGRESS" } } },
      include: { item: true },
    });
    for (const r of rows) {
      const channel = await this.access.load(r.item.ejecucionId);
      if (!channel) continue;
      const userIds = [...this.access.participants(channel)]
        .filter(([id, roles]) => id === r.item.authorId || isInvited(roles, r.invitedRoles))
        .map(([id]) => id);
      this.events.emit({
        type: "canal.meeting_due",
        recipients: [],
        data: {
          ejecucionId: r.item.ejecucionId,
          itemId: r.itemId,
          heldOn,
          heldAt: r.heldAt,
          userIds,
        },
      });
    }
  }
}
