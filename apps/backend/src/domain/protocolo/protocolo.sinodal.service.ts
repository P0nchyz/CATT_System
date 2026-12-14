import { Injectable } from "@nestjs/common";
import type { SinodalQueue } from "@CATT_System/contracts";
import { Prisma, type ProtocoloState as DbState } from "../../generated/prisma/client.js";
import { PrismaService } from "../../prisma/prisma.service.js";
import { CalendarService } from "../calendar/index.js";
import { toDbDate } from "../../shared/clock/index.js";
import { ProtocoloError } from "./protocolo.errors.js";
import { lockProfesor, lockProtocolo, ProtocoloService, slotClock } from "./protocolo.service.js";

const fail = (code: ConstructorParameters<typeof ProtocoloError>[0], message: string) =>
  new ProtocoloError(code, message);

const userSelect = { name: true, lastName: true, secondLastName: true } as const;
const SLOTS = [1, 2, 3];
export const REVIEW_WORKING_DAYS = 5;

/**
 * The three sinodal places of a protocolo, from the academies' confirmation to the start of the
 * review:
 *  - personal sets an academia per slot (private in ACADEMY_APPROVED), then confirms all three;
 *  - the academia's jefe assigns a member, or publishes the slot so members volunteer;
 *  - a sinodal is a member of the slot's academia, not a director of the protocolo, holds one
 *    slot per protocolo, and is under the period's limit (re-checked here, no override);
 *  - personal starts the review once the three slots are filled.
 * Volunteering never uses up the limit: only held slots count.
 */
@Injectable()
export class ProtocoloSinodalService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly protocolos: ProtocoloService,
    private readonly calendar: CalendarService,
  ) {}

  // ---------------------------------------------------------------- personal

  /** Sets (or changes) the academia of a slot. Not once the slot has a sinodal. */
  async setAcademia(actorId: string, id: string, slot: number, academiaId: string) {
    await this.protocolos.transact(async (tx) => {
      const p = await lockProtocolo(tx, id);
      if (p.state !== "ACADEMY_APPROVED" && p.state !== "SINODAL_SELECTION") {
        throw fail(
          "not_sinodal_stage",
          "El protocolo no está en la etapa de selección de sinodales",
        );
      }
      if (!(await tx.academia.findUnique({ where: { id: academiaId } }))) {
        throw fail("academia_not_found", "La academia no existe");
      }
      const current = await tx.sinodalSlot.findUnique({
        where: { protocoloId_slot: { protocoloId: id, slot } },
      });
      if (current?.sinodalId) {
        throw fail(
          "slot_filled",
          "El lugar ya tiene sinodal: quítalo antes de cambiar la academia",
        );
      }
      // A different academia starts from scratch: no publication, no volunteers.
      await tx.sinodalVoluntario.deleteMany({ where: { protocoloId: id, slot } });
      await tx.sinodalSlot.upsert({
        where: { protocoloId_slot: { protocoloId: id, slot } },
        create: { protocoloId: id, slot, academiaId },
        update: { academiaId, published: false },
      });
      await this.protocolos.record(tx, actorId, "protocolo.slot_academia_set", id, {
        slot,
        academiaId,
      });
    });
  }

  /** Confirms the three academias at once; the jefes see the protocolo from now on. */
  async confirm(actorId: string, id: string) {
    await this.protocolos.transact(async (tx) => {
      const p = await lockProtocolo(tx, id);
      if (p.state !== "ACADEMY_APPROVED") {
        throw fail("not_sinodal_stage", "El protocolo no está pendiente de confirmar academias");
      }
      const slots = await tx.sinodalSlot.findMany({ where: { protocoloId: id } });
      if (!SLOTS.every((n) => slots.some((s) => s.slot === n && s.academiaId))) {
        throw fail("slots_incomplete", "Falta elegir la academia de algún lugar");
      }
      await tx.protocolo.update({ where: { id }, data: { state: "SINODAL_SELECTION" } });
      await this.protocolos.event(
        tx,
        id,
        actorId,
        "academias_confirmed",
        "ACADEMY_APPROVED",
        "SINODAL_SELECTION",
      );
      await this.protocolos.record(tx, actorId, "protocolo.academias_confirmed", id, {});
    });
  }

  /** Starts the review once every slot has a sinodal. */
  async start(actorId: string, id: string) {
    await this.protocolos.transact(async (tx) => {
      const p = await lockProtocolo(tx, id);
      if (p.state !== "SINODAL_SELECTION") {
        throw fail("not_sinodal_stage", "El protocolo no está en selección de sinodales");
      }
      const slots = await tx.sinodalSlot.findMany({ where: { protocoloId: id } });
      if (!SLOTS.every((n) => slots.some((s) => s.slot === n && s.sinodalId))) {
        throw fail("slots_incomplete", "Faltan sinodales por asignar");
      }
      await tx.protocolo.update({ where: { id }, data: { state: "IN_EVALUATION" } });
      await this.startClocks(tx, id);
      await this.protocolos.event(
        tx,
        id,
        actorId,
        "review_started",
        "SINODAL_SELECTION",
        "IN_EVALUATION",
      );
      await this.protocolos.record(tx, actorId, "protocolo.review_started", id, {});
    });
  }

  // ---------------------------------------------------------------- jefe

  async publish(actorId: string, id: string, slot: number) {
    await this.protocolos.transact(async (tx) => {
      const row = await this.openSlot(tx, id, slot, actorId, false);
      if (row.sinodalId) throw fail("slot_filled", "El lugar ya tiene sinodal");
      await tx.sinodalSlot.update({
        where: { protocoloId_slot: { protocoloId: id, slot } },
        data: { published: true },
      });
      await this.protocolos.record(tx, actorId, "protocolo.slot_published", id, { slot });
    });
  }

  /** Withdraws the call; the volunteers are dropped. */
  async unpublish(actorId: string, id: string, slot: number) {
    await this.protocolos.transact(async (tx) => {
      await this.openSlot(tx, id, slot, actorId, false);
      await tx.sinodalVoluntario.deleteMany({ where: { protocoloId: id, slot } });
      await tx.sinodalSlot.update({
        where: { protocoloId_slot: { protocoloId: id, slot } },
        data: { published: false },
      });
      await this.protocolos.record(tx, actorId, "protocolo.slot_unpublished", id, { slot });
    });
  }

  /** The jefe names a member of the academia (a volunteer or not). */
  async assign(actorId: string, id: string, slot: number, profesorId: string) {
    await this.protocolos.transact(async (tx) => {
      const row = await this.openSlot(tx, id, slot, actorId, false);
      if (row.sinodalId) throw fail("slot_filled", "El lugar ya tiene sinodal");
      await this.assertEligible(tx, id, row.academiaId!, profesorId);
      await tx.sinodalVoluntario.deleteMany({
        where: { protocoloId: id, OR: [{ slot }, { profesorId }] },
      });
      await tx.sinodalSlot.update({
        where: { protocoloId_slot: { protocoloId: id, slot } },
        data: {
          sinodalId: profesorId,
          published: false,
          assignedAt: new Date(),
          assignedById: actorId,
        },
      });
      await this.protocolos.event(tx, id, actorId, "sinodal_assigned", null, null, null, {
        profesorId,
      });
      await this.resumeIfReady(tx, id, actorId);
      await this.protocolos.record(tx, actorId, "protocolo.sinodal_assigned", id, {
        slot,
        profesorId,
      });
    });
  }

  /** The jefe of the academia or personal empties a slot, until the review starts. */
  async unassign(actorId: string, isStaff: boolean, id: string, slot: number) {
    await this.protocolos.transact(async (tx) => {
      const row = await this.openSlot(tx, id, slot, actorId, isStaff, true);
      if (!row.sinodalId) throw fail("not_volunteer", "El lugar no tiene sinodal");
      const p = await tx.protocolo.findUniqueOrThrow({ where: { id } });
      // Whoever already uploaded this round's evaluation stays.
      if (
        await tx.sinodalEvaluacion.findFirst({ where: { protocoloId: id, slot, round: p.round } })
      ) {
        throw fail("already_evaluated", "El sinodal ya subió su evaluación");
      }
      if (p.state === "IN_EVALUATION") {
        await tx.protocolo.update({ where: { id }, data: { state: "SINODAL_SELECTION" } });
        await this.protocolos.event(
          tx,
          id,
          actorId,
          "sinodal_removed",
          "IN_EVALUATION",
          "SINODAL_SELECTION",
          null,
          { profesorId: row.sinodalId },
        );
      } else {
        await this.protocolos.event(tx, id, actorId, "sinodal_unassigned", null, null, null, {
          profesorId: row.sinodalId,
        });
      }
      await tx.sinodalSlot.update({
        where: { protocoloId_slot: { protocoloId: id, slot } },
        data: { sinodalId: null, assignedAt: null, assignedById: null, dueDate: null },
      });
      await this.protocolos.record(tx, actorId, "protocolo.sinodal_unassigned", id, {
        slot,
        profesorId: row.sinodalId,
      });
    });
  }

  // ---------------------------------------------------------------- members

  async volunteer(actorId: string, id: string, slot: number) {
    await this.protocolos.transact(async (tx) => {
      const row = await this.slotFor(tx, id, slot);
      if (!row.published || row.sinodalId) {
        throw fail("slot_not_open", "El lugar no está abierto a voluntarios");
      }
      await this.assertEligible(tx, id, row.academiaId!, actorId);
      try {
        await tx.sinodalVoluntario.create({ data: { protocoloId: id, slot, profesorId: actorId } });
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
          throw fail("already_volunteer", "Ya te ofreciste para este lugar");
        }
        throw error;
      }
      await this.protocolos.record(tx, actorId, "protocolo.volunteered", id, { slot });
    });
  }

  async withdraw(actorId: string, id: string, slot: number) {
    await this.protocolos.transact(async (tx) => {
      await lockProtocolo(tx, id);
      const { count } = await tx.sinodalVoluntario.deleteMany({
        where: { protocoloId: id, slot, profesorId: actorId },
      });
      if (count === 0) throw fail("not_volunteer", "No te habías ofrecido para este lugar");
      await this.protocolos.record(tx, actorId, "protocolo.volunteer_withdrawn", id, { slot });
    });
  }

  // ---------------------------------------------------------------- reading

  /**
   * The slots a profesor can act on: those of the academia they head (any state of the slot) and
   * the published, empty ones of the academias they belong to.
   */
  async queue(profesorId: string): Promise<SinodalQueue> {
    const [ctx, jefe, memberships] = await Promise.all([
      this.calendar.submissionContext(),
      this.prisma.academia.findFirst({ where: { jefeId: profesorId } }),
      this.prisma.academiaMiembro.findMany({ where: { profesorId } }),
    ]);
    const mine = new Set(memberships.map((m) => m.academiaId));
    const rows = await this.prisma.sinodalSlot.findMany({
      where: {
        OR: [
          ...(jefe
            ? [
                {
                  academiaId: jefe.id,
                  protocolo: {
                    state: { in: ["SINODAL_SELECTION", "IN_EVALUATION"] satisfies DbState[] },
                  },
                },
              ]
            : []),
          // The slots I hold: how a sinodal finds the protocolo to evaluate.
          {
            sinodalId: profesorId,
            protocolo: {
              state: {
                in: ["SINODAL_SELECTION", "IN_EVALUATION", "AWAITING_DICTAMEN"] satisfies DbState[],
              },
            },
          },
          {
            academiaId: { in: [...mine] },
            published: true,
            sinodalId: null,
            protocolo: { state: "SINODAL_SELECTION" },
          },
        ],
      },
      include: {
        protocolo: {
          include: { directores: true, slots: { select: { sinodalId: true } } },
        },
        academia: { select: { id: true, nombre: true } },
        sinodal: { include: { user: { select: userSelect } } },
        voluntarios: { include: { profesor: { include: { user: { select: userSelect } } } } },
        evaluaciones: { select: { round: true } },
      },
      orderBy: [{ protocolo: { createdAt: "asc" } }, { slot: "asc" }],
    });
    const held = await this.prisma.sinodalSlot.count({
      where: { sinodalId: profesorId, protocolo: { state: { notIn: ["CANCELED", "CLOSED"] } } },
    });
    const atLimit = !ctx.periodo || held >= ctx.periodo.maxSinodalesPorProfesor;
    const ref = (u: {
      userId: string;
      user: { name: string; lastName: string; secondLastName: string | null };
    }) => ({
      userId: u.userId,
      name: u.user.name,
      lastName: u.user.lastName,
      secondLastName: u.user.secondLastName,
      avatarId: null, // filled in per viewer by PersonPhotosInterceptor
    });
    return {
      items: rows.map((r) => {
        const isJefe = jefe?.id === r.academiaId;
        const clock = slotClock(r.protocolo, r, ctx.today);
        const volunteered = r.voluntarios.some((v) => v.profesorId === profesorId);
        const director = r.protocolo.directores.some((d) => d.profesorId === profesorId);
        const holding = r.protocolo.slots.some((s) => s.sinodalId === profesorId);
        return {
          protocoloId: r.protocoloId,
          title: r.protocolo.title,
          publicId: r.protocolo.publicId,
          slot: r.slot,
          academia: r.academia!,
          published: r.published,
          sinodal: r.sinodal ? ref(r.sinodal) : null,
          volunteers: isJefe ? r.voluntarios.map((v) => ref(v.profesor)) : [],
          isJefe,
          isSinodal: r.sinodalId === profesorId,
          canEvaluate:
            r.sinodalId === profesorId &&
            !clock.evaluated &&
            (r.protocolo.state === "IN_EVALUATION" ||
              (r.protocolo.state === "SINODAL_SELECTION" && r.dueDate !== null)),
          volunteered,
          canVolunteer:
            r.published &&
            !r.sinodalId &&
            mine.has(r.academiaId!) &&
            !volunteered &&
            !director &&
            !holding &&
            !atLimit,
          atLimit,
          state: r.protocolo.state.toLowerCase() as Lowercase<typeof r.protocolo.state>,
          ...clock,
        };
      }),
    };
  }

  // ---------------------------------------------------------------- internals

  private async slotFor(
    tx: Prisma.TransactionClient,
    id: string,
    slot: number,
    duringReview = false,
  ) {
    const p = await lockProtocolo(tx, id);
    if (p.state !== "SINODAL_SELECTION" && !(duringReview && p.state === "IN_EVALUATION")) {
      throw fail("not_sinodal_stage", "El protocolo no está en selección de sinodales");
    }
    const row = await tx.sinodalSlot.findUnique({
      where: { protocoloId_slot: { protocoloId: id, slot } },
    });
    if (!row?.academiaId) throw fail("not_found", "El protocolo no existe");
    return row;
  }

  /** The slot, for the jefe of its academia (or personal when `staff`). */
  private async openSlot(
    tx: Prisma.TransactionClient,
    id: string,
    slot: number,
    actorId: string,
    staff: boolean,
    duringReview = false,
  ) {
    const row = await this.slotFor(tx, id, slot, duringReview);
    if (staff) return row;
    const academia = await tx.academia.findUnique({ where: { id: row.academiaId! } });
    if (academia?.jefeId !== actorId) {
      throw fail("not_jefe", "Solo el jefe de la academia del lugar puede hacerlo");
    }
    return row;
  }

  /** Everyone's clock: five working days from today. Round 2 and the first start use it. */
  async startClocks(tx: Prisma.TransactionClient, id: string, onlyMissing = false) {
    const { today } = await this.calendar.submissionContext();
    const due = await this.calendar.addWorkingDays(today, REVIEW_WORKING_DAYS);
    await tx.sinodalSlot.updateMany({
      where: { protocoloId: id, ...(onlyMissing && { dueDate: null }) },
      data: { dueDate: toDbDate(due) },
    });
  }

  /**
   * A review that already started and lost a sinodal resumes by itself when the slot refills: only
   * the replacements get a fresh clock, the others keep theirs.
   */
  private async resumeIfReady(tx: Prisma.TransactionClient, id: string, actorId: string) {
    const p = await tx.protocolo.findUniqueOrThrow({ where: { id } });
    if (p.state !== "SINODAL_SELECTION") return;
    const slots = await tx.sinodalSlot.findMany({ where: { protocoloId: id } });
    const full = SLOTS.every((n) => slots.some((s) => s.slot === n && s.sinodalId));
    const started = slots.some((s) => s.dueDate !== null);
    if (!full || !started) return;
    await tx.protocolo.update({ where: { id }, data: { state: "IN_EVALUATION" } });
    await this.startClocks(tx, id, true);
    await this.protocolos.event(
      tx,
      id,
      actorId,
      "review_resumed",
      "SINODAL_SELECTION",
      "IN_EVALUATION",
    );
  }

  /** Shared by assigning and volunteering: who may hold a slot of this protocolo. */
  private async assertEligible(
    tx: Prisma.TransactionClient,
    protocoloId: string,
    academiaId: string,
    profesorId: string,
  ) {
    const profesor = await tx.profesor.findFirst({
      where: {
        userId: profesorId,
        user: { deletedAt: null, account: { status: "ACTIVE", deletedAt: null } },
        membresias: { some: { academiaId } },
      },
    });
    if (!profesor)
      throw fail("sinodal_invalid", "El profesor no es un miembro activo de la academia");
    if (await tx.protocoloDirector.findFirst({ where: { protocoloId, profesorId } })) {
      throw fail("sinodal_invalid", "Un director del protocolo no puede ser su sinodal");
    }
    if (await tx.sinodalSlot.findFirst({ where: { protocoloId, sinodalId: profesorId } })) {
      throw fail("already_sinodal", "El profesor ya es sinodal de este protocolo");
    }
    const ctx = await this.calendar.submissionContext();
    if (!ctx.periodo) throw fail("no_period", "No hay un periodo en curso");
    await lockProfesor(tx, profesorId);
    const held = await tx.sinodalSlot.count({
      where: { sinodalId: profesorId, protocolo: { state: { notIn: ["CANCELED", "CLOSED"] } } },
    });
    if (held >= ctx.periodo.maxSinodalesPorProfesor) {
      throw fail("profesor_at_limit", "El profesor ya tiene el máximo de protocolos como sinodal");
    }
  }
}
