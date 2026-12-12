import { Injectable } from "@nestjs/common";
import {
  periodoLabel,
  type CalendarEvent,
  type CalendarEventInput,
  type CurrentPeriodo,
  type Periodo,
  type PeriodoDetail,
  type PeriodoInput,
} from "@CATT_System/contracts";
import { Prisma } from "../../generated/prisma/client.js";
import { PrismaService } from "../../prisma/prisma.service.js";
import { AuditService } from "../../shared/audit/index.js";
import { ClockService, fromDbDate, toDbDate } from "../../shared/clock/index.js";
import { CalendarError } from "./calendar.errors.js";

type PeriodoRow = Prisma.PeriodoGetPayload<object>;
type EventRow = Prisma.CalendarEventGetPayload<object>;

const toPeriodo = (p: PeriodoRow, today: string): Periodo => {
  const startsOn = fromDbDate(p.startsOn);
  const endsOn = fromDbDate(p.endsOn);
  return {
    id: p.id,
    label: periodoLabel(p.year, p.term),
    year: p.year,
    term: p.term,
    startsOn,
    endsOn,
    maxDirectoresPorProfesor: p.maxDirectoresPorProfesor,
    maxSinodalesPorProfesor: p.maxSinodalesPorProfesor,
    state: today < startsOn ? "future" : today > endsOn ? "past" : "current",
  };
};

const toEvent = (e: EventRow): CalendarEvent => ({
  id: e.id,
  periodoId: e.periodoId,
  title: e.title,
  description: e.description,
  kind: KIND_OUT[e.kind],
  startsOn: fromDbDate(e.startsOn),
  endsOn: fromDbDate(e.endsOn),
});

const KIND_OUT = {
  INFORMATIONAL: "informational",
  REGISTRATION: "registration",
  HOLIDAY: "holiday",
} as const;
const KIND_IN = {
  informational: "INFORMATIONAL",
  registration: "REGISTRATION",
  holiday: "HOLIDAY",
} as const;

const NIL_UUID = "00000000-0000-0000-0000-000000000000";

/** True when a database error is the named constraint (the driver wraps it differently per version). */
const violates = (error: unknown, constraint: string) => {
  const e = error as { message?: string; meta?: unknown; cause?: unknown };
  return [e?.message, JSON.stringify(e?.meta ?? ""), String(e?.cause ?? "")].some((s) =>
    s?.includes(constraint),
  );
};

/**
 * The academic calendar: periods ("2026/1") and the informative events inside them.
 *  - two terms per year, dates are calendar days (inclusive), periods never overlap but may
 *    leave gaps (checked here for a friendly error, and by an exclusion constraint for races);
 *  - an event lies inside its period, and a period cannot shrink past its events;
 *  - period state (past/current/future) is derived from `ClockService.today()`, never stored,
 *    so nothing has to run when a period starts or ends.
 * Writes lock the period row and are audited in the same transaction.
 */
@Injectable()
export class CalendarService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly clock: ClockService,
  ) {}

  async list(): Promise<Periodo[]> {
    const today = await this.clock.today();
    const rows = await this.prisma.periodo.findMany({ orderBy: { startsOn: "asc" } });
    return rows.map((p) => toPeriodo(p, today));
  }

  /** The period containing today (null in a gap) and the next one to start. */
  async current(): Promise<CurrentPeriodo> {
    const today = await this.clock.today();
    const day = toDbDate(today);
    const [current, next] = await Promise.all([
      this.prisma.periodo.findFirst({ where: { startsOn: { lte: day }, endsOn: { gte: day } } }),
      this.prisma.periodo.findFirst({
        where: { startsOn: { gt: day } },
        orderBy: { startsOn: "asc" },
      }),
    ]);
    return {
      today,
      current: current ? toPeriodo(current, today) : null,
      next: next ? toPeriodo(next, today) : null,
    };
  }

  /**
   * What submitting needs to know right now: the period containing today and whether today is
   * inside its registration window. `periodo` is null in a gap between periods.
   */
  async submissionContext() {
    const today = await this.clock.today();
    const day = toDbDate(today);
    const p = await this.prisma.periodo.findFirst({
      where: { startsOn: { lte: day }, endsOn: { gte: day } },
      include: {
        events: { where: { kind: "REGISTRATION", startsOn: { lte: day }, endsOn: { gte: day } } },
      },
    });
    return {
      today,
      periodo: p && {
        id: p.id,
        label: periodoLabel(p.year, p.term),
        maxDirectoresPorProfesor: p.maxDirectoresPorProfesor,
        maxSinodalesPorProfesor: p.maxSinodalesPorProfesor,
      },
      windowOpen: !!p && p.events.length > 0,
    };
  }

  /**
   * The date that is `n` working days after `from` (`from` itself is not counted). Working days
   * are Monday to Friday minus the days covered by holiday events.
   */
  async addWorkingDays(from: string, n: number): Promise<string> {
    const holidays = await this.prisma.calendarEvent.findMany({
      where: { kind: "HOLIDAY", endsOn: { gte: toDbDate(from) } },
    });
    const isHoliday = (day: string) =>
      holidays.some((h) => fromDbDate(h.startsOn) <= day && day <= fromDbDate(h.endsOn));
    let day = from;
    let left = n;
    while (left > 0) {
      const next = new Date(toDbDate(day).getTime() + 24 * 60 * 60 * 1000);
      day = fromDbDate(next);
      const weekday = next.getUTCDay();
      if (weekday !== 0 && weekday !== 6 && !isHoliday(day)) left -= 1;
    }
    return day;
  }

  async detail(id: string): Promise<PeriodoDetail> {
    const today = await this.clock.today();
    const p = await this.prisma.periodo.findUnique({
      where: { id },
      include: { events: { orderBy: [{ startsOn: "asc" }, { createdAt: "asc" }] } },
    });
    if (!p) throw notFound();
    return { ...toPeriodo(p, today), events: p.events.map(toEvent) };
  }

  async create(actor: string, input: PeriodoInput): Promise<string> {
    return this.guarded(() =>
      this.prisma.$transaction(async (tx) => {
        await assertNoOverlap(tx, input, NIL_UUID);
        const limits = await this.limitsFor(tx, input);
        const p = await tx.periodo.create({ data: { ...periodoData(input), ...limits } });
        await this.audit.record(tx, {
          actorId: actor,
          action: "periodo.created",
          entityType: "periodo",
          entityId: p.id,
          metadata: { label: periodoLabel(p.year, p.term), ...range(input) },
        });
        return p.id;
      }),
    );
  }

  async update(actor: string, id: string, input: PeriodoInput): Promise<void> {
    await this.guarded(() =>
      this.prisma.$transaction(async (tx) => {
        const before = await lockPeriodo(tx, id);
        await assertNoOverlap(tx, input, id);
        const outside = await tx.calendarEvent.count({
          where: {
            periodoId: id,
            OR: [
              { startsOn: { lt: toDbDate(input.startsOn) } },
              { endsOn: { gt: toDbDate(input.endsOn) } },
            ],
          },
        });
        if (outside > 0) {
          throw new CalendarError(
            "events_outside_period",
            `${outside} evento(s) quedarían fuera de las nuevas fechas del periodo`,
          );
        }
        await tx.periodo.update({
          where: { id },
          data: { ...periodoData(input), ...limitData(input) },
        });
        await this.audit.record(tx, {
          actorId: actor,
          action: "periodo.updated",
          entityType: "periodo",
          entityId: id,
          metadata: {
            from: { label: periodoLabel(before.year, before.term), ...range(before) },
            to: { label: periodoLabel(input.year, input.term), ...range(input) },
          },
        });
      }),
    );
  }

  /** Hard delete; its events go with it. */
  async remove(actor: string, id: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const p = await lockPeriodo(tx, id);
      const events = await tx.calendarEvent.count({ where: { periodoId: id } });
      await tx.periodo.delete({ where: { id } });
      await this.audit.record(tx, {
        actorId: actor,
        action: "periodo.deleted",
        entityType: "periodo",
        entityId: id,
        metadata: { label: periodoLabel(p.year, p.term), ...range(p), events },
      });
    });
  }

  async addEvent(actor: string, periodoId: string, input: CalendarEventInput): Promise<string> {
    return this.guardedEvent(() =>
      this.prisma.$transaction(async (tx) => {
        const p = await lockPeriodo(tx, periodoId);
        assertInside(p, input);
        const kind = KIND_IN[input.kind ?? "informational"];
        await assertSingleRegistration(tx, periodoId, kind, NIL_UUID);
        const e = await tx.calendarEvent.create({
          data: {
            periodoId,
            title: input.title,
            description: input.description || null,
            kind,
            startsOn: toDbDate(input.startsOn),
            endsOn: toDbDate(input.endsOn),
          },
        });
        await this.audit.record(tx, {
          actorId: actor,
          action: "calendar_event.created",
          entityType: "calendar_event",
          entityId: e.id,
          metadata: { periodoId, title: e.title, kind: e.kind, ...range(input) },
        });
        return e.id;
      }),
    );
  }

  async updateEvent(actor: string, eventId: string, input: CalendarEventInput): Promise<void> {
    await this.guardedEvent(() =>
      this.prisma.$transaction(async (tx) => {
        const existing = await tx.calendarEvent.findUnique({ where: { id: eventId } });
        if (!existing) throw eventNotFound();
        const p = await lockPeriodo(tx, existing.periodoId);
        assertInside(p, input);
        const kind = KIND_IN[input.kind ?? "informational"];
        await assertSingleRegistration(tx, existing.periodoId, kind, eventId);
        const { count } = await tx.calendarEvent.updateMany({
          where: { id: eventId },
          data: {
            title: input.title,
            description: input.description || null,
            kind,
            startsOn: toDbDate(input.startsOn),
            endsOn: toDbDate(input.endsOn),
          },
        });
        if (count === 0) throw eventNotFound();
        await this.audit.record(tx, {
          actorId: actor,
          action: "calendar_event.updated",
          entityType: "calendar_event",
          entityId: eventId,
          metadata: { periodoId: existing.periodoId, title: input.title, kind, ...range(input) },
        });
      }),
    );
  }

  async removeEvent(actor: string, eventId: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.calendarEvent.deleteMany({ where: { id: eventId } });
      if (count === 0) throw eventNotFound();
      await this.audit.record(tx, {
        actorId: actor,
        action: "calendar_event.deleted",
        entityType: "calendar_event",
        entityId: eventId,
      });
    });
  }

  /** A new period copies the latest existing one's limits unless it sets its own. */
  private async limitsFor(tx: Prisma.TransactionClient, input: PeriodoInput) {
    const last = await tx.periodo.findFirst({ orderBy: { startsOn: "desc" } });
    const maxDirectoresPorProfesor =
      input.maxDirectoresPorProfesor ?? last?.maxDirectoresPorProfesor;
    const maxSinodalesPorProfesor = input.maxSinodalesPorProfesor ?? last?.maxSinodalesPorProfesor;
    if (maxDirectoresPorProfesor === undefined || maxSinodalesPorProfesor === undefined) {
      throw new CalendarError(
        "limits_required",
        "El primer periodo debe definir los límites de directores y sinodales por profesor",
      );
    }
    return { maxDirectoresPorProfesor, maxSinodalesPorProfesor };
  }

  private async guardedEvent<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw registrationExists();
      }
      throw error;
    }
  }

  /** Maps the database's own guards (year/term unique, no-overlap constraint) to domain errors. */
  private async guarded<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new CalendarError("period_taken", "Ya existe un periodo con ese año y semestre");
      }
      if (violates(error, "periodos_no_overlap")) {
        throw new CalendarError("overlap", "Las fechas se traslapan con otro periodo");
      }
      throw error;
    }
  }
}

const periodoData = (i: PeriodoInput) => ({
  year: i.year,
  term: i.term,
  startsOn: toDbDate(i.startsOn),
  endsOn: toDbDate(i.endsOn),
});

const limitData = (i: PeriodoInput) => ({
  ...(i.maxDirectoresPorProfesor !== undefined && {
    maxDirectoresPorProfesor: i.maxDirectoresPorProfesor,
  }),
  ...(i.maxSinodalesPorProfesor !== undefined && {
    maxSinodalesPorProfesor: i.maxSinodalesPorProfesor,
  }),
});

const range = (r: { startsOn: string | Date; endsOn: string | Date }) => ({
  startsOn: r.startsOn instanceof Date ? fromDbDate(r.startsOn) : r.startsOn,
  endsOn: r.endsOn instanceof Date ? fromDbDate(r.endsOn) : r.endsOn,
});

async function lockPeriodo(tx: Prisma.TransactionClient, id: string) {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM periodos WHERE id = ${id}::uuid FOR UPDATE`;
  if (rows.length === 0) throw notFound();
  return tx.periodo.findUniqueOrThrow({ where: { id } });
}

async function assertNoOverlap(
  tx: Prisma.TransactionClient,
  input: Pick<PeriodoInput, "startsOn" | "endsOn">,
  excludeId: string,
) {
  const rows = await tx.$queryRaw<{ year: number; term: number }[]>`
    SELECT year, term FROM periodos
    WHERE id <> ${excludeId}::uuid
      AND daterange(starts_on, ends_on, '[]') && daterange(${input.startsOn}::date, ${input.endsOn}::date, '[]')
    LIMIT 1`;
  const hit = rows[0];
  if (hit) {
    throw new CalendarError(
      "overlap",
      `Las fechas se traslapan con el periodo ${periodoLabel(hit.year, hit.term)}`,
    );
  }
}

async function assertSingleRegistration(
  tx: Prisma.TransactionClient,
  periodoId: string,
  kind: "INFORMATIONAL" | "REGISTRATION" | "HOLIDAY",
  excludeId: string,
) {
  if (kind !== "REGISTRATION") return;
  const other = await tx.calendarEvent.count({
    where: { periodoId, kind: "REGISTRATION", id: { not: excludeId } },
  });
  if (other > 0) throw registrationExists();
}

const registrationExists = () =>
  new CalendarError("registration_exists", "El periodo ya tiene una ventana de registro");

function assertInside(p: PeriodoRow, e: { startsOn: string; endsOn: string }) {
  if (e.startsOn < fromDbDate(p.startsOn) || e.endsOn > fromDbDate(p.endsOn)) {
    throw new CalendarError("event_outside_period", "El evento debe quedar dentro del periodo");
  }
}

const notFound = () => new CalendarError("not_found", "El periodo no existe");
const eventNotFound = () => new CalendarError("event_not_found", "El evento no existe");
