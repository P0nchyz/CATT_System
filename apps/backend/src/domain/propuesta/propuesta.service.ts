import { Injectable } from "@nestjs/common";
import {
  fullName,
  MAX_PENDING_CONSULTAS,
  MAX_PROPUESTA_FILES,
  type Consulta,
  type PropuestaDetail,
  type PropuestaList,
} from "@CATT_System/contracts";
import { Prisma, type ConsultaState, type PropuestaState } from "../../generated/prisma/client.js";
import { PrismaService } from "../../prisma/prisma.service.js";
import { AuditService, type AuditEntry } from "../../shared/audit/index.js";
import { DomainEvents, type DomainEvent } from "../../shared/events/index.js";
import { ArchivoService } from "../archivo/index.js";
import { MessagingService } from "../messaging/index.js";
import { NotificationRegistry } from "../notification/index.js";
import { ProfileService } from "../profile/index.js";
import { PropuestaError } from "./propuesta.errors.js";

export interface Viewer {
  userId: string;
  type: "ALUMNO" | "PROFESOR" | "PERSONAL_CATT" | "DIRECTOR_EXTERNO";
}

const PDF = "application/pdf";
/** What conversations opened from an inquiry record as their origin. */
const ORIGIN = "consulta";
const userSelect = { name: true, lastName: true, secondLastName: true } as const;
const fileSelect = { id: true, filename: true, size: true, contentType: true } as const;
const lower = <T extends string>(s: T) => s.toLowerCase() as Lowercase<T>;
const fail = (code: ConstructorParameters<typeof PropuestaError>[0], message: string) =>
  new PropuestaError(code, message);

const detailInclude = {
  profesor: { include: { user: { select: userSelect } } },
  archivos: { include: { archivo: { select: fileSelect } }, orderBy: { createdAt: "asc" } },
} satisfies Prisma.PropuestaProfesorInclude;
type PropuestaRow = Prisma.PropuestaProfesorGetPayload<{ include: typeof detailInclude }>;

const consultaInclude = {
  propuesta: { select: { title: true } },
  alumno: { include: { user: { select: userSelect } } },
} satisfies Prisma.ConsultaInclude;
type ConsultaRow = Prisma.ConsultaGetPayload<{ include: typeof consultaInclude }>;

const toConsulta = (c: ConsultaRow, conversations: Map<string, string>): Consulta => ({
  id: c.id,
  conversationId: conversations.get(c.id) ?? null,
  propuestaId: c.propuestaId,
  propuestaTitle: c.propuesta.title,
  alumno: {
    userId: c.alumnoId,
    numeroBoleta: c.alumno.numeroBoleta,
    name: c.alumno.user.name,
    lastName: c.alumno.user.lastName,
    secondLastName: c.alumno.user.secondLastName,
  },
  message: c.message,
  state: lower(c.state),
  response: c.response,
  createdAt: c.createdAt.toISOString(),
  updatedAt: c.updatedAt.toISOString(),
});

const person = (p: {
  userId: string;
  user: { name: string; lastName: string; secondLastName: string | null };
}) => ({
  userId: p.userId,
  name: p.user.name,
  lastName: p.user.lastName,
  secondLastName: p.user.secondLastName,
});

/**
 * Profesor proposals and the inquiries students make about them:
 *  - a profesor owns any number of proposals (only the title is required) with up to five PDFs;
 *  - proposals are public; archived ones are only for their owner and personal;
 *  - an active alumno outside any protocolo sends one inquiry per proposal while it is open,
 *    and may have several waiting (up to a cap);
 *  - the owner accepts or denies; a denial can be reversed, an accepted inquiry can be closed;
 *  - an inquiry is withdrawn by the student, who can then ask again (not after a denial).
 * The states `IN_DEVELOPMENT`, `CLOSED` and `SELECTED` belong to the protocolo link (a later step).
 */
@Injectable()
export class PropuestaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly archivos: ArchivoService,
    private readonly messaging: MessagingService,
    private readonly events: DomainEvents,
    profiles: ProfileService,
    notifications: NotificationRegistry,
  ) {
    this.registerNotifications(notifications);
    // A profesor may see the profile of a student who made an inquiry about their proposals.
    profiles.registerRelation(async (viewerId, targetId) => {
      const found = await this.prisma.consulta.findFirst({
        where: {
          alumnoId: targetId,
          state: { not: "WITHDRAWN" },
          propuesta: { profesorId: viewerId },
        },
      });
      return !!found;
    });
    archivos.registerUsage(
      async (tx, id) => (await tx.propuestaArchivo.count({ where: { archivoId: id } })) > 0,
    );
    // The files of a proposal are public, unless it is archived.
    archivos.registerReader(async (userId, archivoId) => {
      const link = await this.prisma.propuestaArchivo.findUnique({
        where: { archivoId },
        include: { propuesta: true },
      });
      if (!link) return false;
      return link.propuesta.state !== "ARCHIVED" || link.propuesta.profesorId === userId;
    });
  }

  // ---------------------------------------------------------------- proposals

  async create(profesorId: string, input: { title: string; description?: string }) {
    return this.prisma.$transaction(async (tx) => {
      const p = await tx.propuestaProfesor.create({
        data: { profesorId, title: input.title, description: input.description ?? "" },
      });
      await this.record(tx, profesorId, "propuesta.created", p.id, { title: p.title });
      return p.id;
    });
  }

  /** Everything that is not archived. */
  async list(): Promise<PropuestaList> {
    const rows = await this.prisma.propuestaProfesor.findMany({
      where: { state: { not: "ARCHIVED" } },
      orderBy: { createdAt: "desc" },
      include: detailInclude,
    });
    return { items: rows.map((p) => this.summary(p, 0)) };
  }

  /** A profesor's own proposals, archived ones included, with their waiting inquiries. */
  async mine(profesorId: string): Promise<PropuestaList> {
    const rows = await this.prisma.propuestaProfesor.findMany({
      where: { profesorId },
      orderBy: { createdAt: "desc" },
      include: {
        ...detailInclude,
        _count: { select: { consultas: { where: { state: "PENDING" } } } },
      },
    });
    return { items: rows.map((p) => this.summary(p, p._count.consultas)) };
  }

  async get(id: string, viewer: Viewer): Promise<PropuestaDetail> {
    const p = await this.prisma.propuestaProfesor.findUnique({
      where: { id },
      include: detailInclude,
    });
    const isOwner = p?.profesorId === viewer.userId;
    const staff = viewer.type === "PERSONAL_CATT";
    if (!p || (p.state === "ARCHIVED" && !isOwner && !staff))
      throw fail("not_found", "La propuesta no existe");

    const all =
      isOwner || staff
        ? await this.prisma.consulta.findMany({
            where: { propuestaId: id, state: { not: "WITHDRAWN" } },
            orderBy: { createdAt: "asc" },
            include: consultaInclude,
          })
        : [];
    const mine =
      viewer.type === "ALUMNO"
        ? await this.prisma.consulta.findUnique({
            where: { propuestaId_alumnoId: { propuestaId: id, alumnoId: viewer.userId } },
            include: consultaInclude,
          })
        : null;
    const linked = await this.prisma.protocolo.findUnique({
      where: { propuestaId: id },
      select: { id: true },
    });
    const conversations = await this.messaging.idsByOrigin(
      ORIGIN,
      [...all, ...(mine ? [mine] : [])].map((c) => c.id),
    );
    return {
      id: p.id,
      title: p.title,
      description: p.description,
      state: lower(p.state),
      profesor: person(p.profesor),
      archivos: p.archivos.map((a) => a.archivo),
      createdAt: p.createdAt.toISOString(),
      isOwner,
      myConsulta: mine && mine.state !== "WITHDRAWN" ? toConsulta(mine, conversations) : null,
      consultas: all.map((c) => toConsulta(c, conversations)),
      canInquire:
        viewer.type === "ALUMNO" &&
        p.state === "OPEN" &&
        (await this.canInquire(viewer.userId, mine)),
      canStartDraft:
        viewer.type === "ALUMNO" &&
        p.state === "IN_DEVELOPMENT" &&
        mine?.state === "SELECTED" &&
        !linked &&
        !(await this.inAProtocolo(viewer.userId)),
      protocoloId: isOwner || staff ? (linked?.id ?? null) : null,
    };
  }

  async update(profesorId: string, id: string, input: { title?: string; description?: string }) {
    await this.prisma.$transaction(async (tx) => {
      await this.lockOwned(tx, id, profesorId);
      await tx.propuestaProfesor.update({ where: { id }, data: input });
      await this.record(tx, profesorId, "propuesta.updated", id, { fields: Object.keys(input) });
    });
  }

  /** Withdraws the proposal: its open inquiries are closed. */
  async archive(profesorId: string, id: string) {
    const closed = await this.events.transaction(this.prisma, async (tx) => {
      const p = await this.lockOwned(tx, id, profesorId);
      if (p.state === "ARCHIVED")
        throw fail("invalid_transition", "La propuesta ya está archivada");
      await tx.propuestaProfesor.update({ where: { id }, data: { state: "ARCHIVED" } });
      const ending = await tx.consulta.findMany({
        where: { propuestaId: id, state: { in: ["PENDING", "ACCEPTED", "SELECTED"] } },
        select: { id: true, alumnoId: true, state: true },
      });
      const ids = ending.map((c) => c.id);
      await tx.consulta.updateMany({ where: { id: { in: ids } }, data: { state: "CLOSED" } });
      // Students who were counting on it (accepted or selected) are told.
      for (const c of ending.filter((c) => c.state !== "PENDING")) {
        this.events.queue(tx, {
          type: "inquiry.closed",
          recipients: [c.alumnoId],
          data: { propuestaId: id, consultaId: c.id, reason: "archived" },
        });
      }
      // The draft that was implementing it keeps its data and goes on alone.
      await tx.protocolo.updateMany({ where: { propuestaId: id }, data: { propuestaId: null } });
      await this.record(tx, profesorId, "propuesta.archived", id, {});
      return this.messaging.closeByOrigin(tx, ORIGIN, ids, profesorId);
    });
    await this.messaging.announce([], closed);
  }

  async unarchive(profesorId: string, id: string) {
    await this.prisma.$transaction(async (tx) => {
      const p = await this.lockOwned(tx, id, profesorId);
      if (p.state !== "ARCHIVED")
        throw fail("invalid_transition", "La propuesta no está archivada");
      await tx.propuestaProfesor.update({ where: { id }, data: { state: "OPEN" } });
      await this.record(tx, profesorId, "propuesta.unarchived", id, {});
    });
  }

  async addFile(profesorId: string, id: string, archivoId: string) {
    await this.prisma.$transaction(async (tx) => {
      await this.lockOwned(tx, id, profesorId);
      const archivo = await tx.archivo.findUnique({ where: { id: archivoId } });
      if (
        !archivo ||
        archivo.uploadedById !== profesorId ||
        archivo.contentType !== PDF ||
        (await this.archivos.isUsed(tx, archivoId))
      ) {
        throw fail("archivo_invalid", "El archivo no es válido");
      }
      if (
        (await tx.propuestaArchivo.count({ where: { propuestaId: id } })) >= MAX_PROPUESTA_FILES
      ) {
        throw fail("too_many_files", `Máximo ${MAX_PROPUESTA_FILES} archivos`);
      }
      await tx.propuestaArchivo.create({ data: { propuestaId: id, archivoId } });
      await this.record(tx, profesorId, "propuesta.file_added", id, { archivoId });
    });
  }

  async removeFile(profesorId: string, id: string, archivoId: string) {
    const key = await this.prisma.$transaction(async (tx) => {
      await this.lockOwned(tx, id, profesorId);
      const { count } = await tx.propuestaArchivo.deleteMany({
        where: { propuestaId: id, archivoId },
      });
      if (count === 0) throw fail("not_found", "El archivo no está en la propuesta");
      await this.record(tx, profesorId, "propuesta.file_removed", id, { archivoId });
      return this.archivos.discard(tx, archivoId);
    });
    await this.archivos.purge([key]);
  }

  // ---------------------------------------------------------------- inquiries

  /** The student's inquiries, every state but withdrawn. */
  async myConsultas(alumnoId: string): Promise<Consulta[]> {
    const rows = await this.prisma.consulta.findMany({
      where: { alumnoId, state: { not: "WITHDRAWN" } },
      orderBy: { createdAt: "desc" },
      include: consultaInclude,
    });
    const conversations = await this.messaging.idsByOrigin(
      ORIGIN,
      rows.map((c) => c.id),
    );
    return rows.map((c) => toConsulta(c, conversations));
  }

  async inquire(alumnoId: string, propuestaId: string, message: string) {
    const sent = await this.prisma.$transaction(async (tx) => {
      const p = await lockPropuesta(tx, propuestaId);
      if (p.state === "ARCHIVED") throw fail("not_found", "La propuesta no existe");
      if (p.state !== "OPEN") throw fail("not_open", "La propuesta no está abierta a consultas");
      const existing = await tx.consulta.findUnique({
        where: { propuestaId_alumnoId: { propuestaId, alumnoId } },
      });
      if (existing && existing.state !== "WITHDRAWN") {
        throw fail("already_inquired", "Ya enviaste una consulta sobre esta propuesta");
      }
      if (
        (await tx.protocoloMiembro.findFirst({ where: { alumnoId, endedAt: null } })) ||
        (await tx.consulta.count({ where: { alumnoId, state: "SELECTED" } })) > 0
      ) {
        throw fail("alumno_busy", "Ya participas en un protocolo");
      }
      // The same student's other requests must not race past the cap.
      await tx.$queryRaw`SELECT user_id FROM alumnos WHERE user_id = ${alumnoId}::uuid FOR UPDATE`;
      if (
        (await tx.consulta.count({ where: { alumnoId, state: "PENDING" } })) >=
        MAX_PENDING_CONSULTAS
      ) {
        throw fail("too_many_pending", `Máximo ${MAX_PENDING_CONSULTAS} consultas pendientes`);
      }
      const row = existing
        ? await tx.consulta.update({
            where: { id: existing.id },
            data: { message, state: "PENDING", response: null },
          })
        : await tx.consulta.create({ data: { propuestaId, alumnoId, message } });
      await this.record(tx, alumnoId, "consulta.sent", row.id, { propuestaId });
      return { consultaId: row.id, profesorId: p.profesorId };
    });
    this.events.emit({
      type: "inquiry.received",
      recipients: [sent.profesorId],
      data: { propuestaId, consultaId: sent.consultaId },
    });
  }

  async withdraw(alumnoId: string, propuestaId: string) {
    const closed = await this.prisma.$transaction(async (tx) => {
      await lockPropuesta(tx, propuestaId);
      const c = await tx.consulta.findUnique({
        where: { propuestaId_alumnoId: { propuestaId, alumnoId } },
      });
      if (!c || c.state === "WITHDRAWN")
        throw fail("consulta_not_found", "No hay consulta que retirar");
      // After a denial, a closing or a selection there is nothing left to withdraw.
      const selected = c.state === "SELECTED";
      if (c.state !== "PENDING" && c.state !== "ACCEPTED" && !selected) {
        throw fail("invalid_transition", "La consulta ya no se puede retirar");
      }
      if (selected) {
        // Selected: the student can still step back, until the draft exists.
        if (await tx.protocolo.findUnique({ where: { propuestaId } })) {
          throw fail("draft_started", "El borrador ya se inició: elimínalo para retirarte");
        }
        await tx.propuestaProfesor.update({ where: { id: propuestaId }, data: { state: "OPEN" } });
      }
      await tx.consulta.update({ where: { id: c.id }, data: { state: "WITHDRAWN" } });
      await this.record(tx, alumnoId, "consulta.withdrawn", c.id, { propuestaId });
      return this.messaging.closeByOrigin(tx, ORIGIN, [c.id], alumnoId);
    });
    await this.messaging.announce([], closed);
  }

  /** Accepts a waiting inquiry, or a denied one (a denial can be reversed). */
  async accept(profesorId: string, propuestaId: string, consultaId: string) {
    await this.decide(
      profesorId,
      propuestaId,
      consultaId,
      ["PENDING", "DENIED"],
      "ACCEPTED",
      undefined,
      true,
    );
  }

  async deny(profesorId: string, propuestaId: string, consultaId: string, note?: string) {
    await this.decide(profesorId, propuestaId, consultaId, ["PENDING"], "DENIED", note, false);
  }

  /** Ends an accepted inquiry. */
  async close(profesorId: string, propuestaId: string, consultaId: string, note?: string) {
    await this.decide(profesorId, propuestaId, consultaId, ["ACCEPTED"], "CLOSED", note, false);
  }

  // ---------------------------------------------------------------- implementation

  /**
   * The profesor picks an accepted inquiry: the proposal is now in development and that student
   * may start the draft. The student's other inquiries are withdrawn.
   */
  async select(profesorId: string, propuestaId: string, consultaId: string) {
    const outcome = await this.prisma.$transaction(async (tx) => {
      const p = await this.lockOwned(tx, propuestaId, profesorId);
      if (p.state !== "OPEN") throw fail("not_open", "La propuesta no está abierta");
      const c = await tx.consulta.findFirst({ where: { id: consultaId, propuestaId } });
      if (!c) throw fail("consulta_not_found", "La consulta no existe");
      if (c.state !== "ACCEPTED") {
        throw fail("invalid_transition", "Solo se puede elegir una consulta aceptada");
      }
      if (await tx.protocoloMiembro.findFirst({ where: { alumnoId: c.alumnoId, endedAt: null } })) {
        throw fail("alumno_busy", "El alumno ya participa en un protocolo");
      }
      await tx.consulta.update({ where: { id: c.id }, data: { state: "SELECTED" } });
      await tx.propuestaProfesor.update({
        where: { id: propuestaId },
        data: { state: "IN_DEVELOPMENT" },
      });
      const others = await tx.consulta.findMany({
        where: { alumnoId: c.alumnoId, id: { not: c.id }, state: { in: ["PENDING", "ACCEPTED"] } },
        select: { id: true },
      });
      const ids = others.map((o) => o.id);
      await tx.consulta.updateMany({ where: { id: { in: ids } }, data: { state: "WITHDRAWN" } });
      await this.record(tx, profesorId, "consulta.selected", c.id, { propuestaId });
      return {
        alumnoId: c.alumnoId,
        closed: await this.messaging.closeByOrigin(tx, ORIGIN, ids, profesorId),
      };
    });
    await this.messaging.announce([], outcome.closed);
    this.events.emit({
      type: "inquiry.selected",
      recipients: [outcome.alumnoId],
      data: { propuestaId, consultaId },
    });
  }

  /** Takes the selection back while the student has not started the draft. */
  async unselect(profesorId: string, propuestaId: string, consultaId: string) {
    await this.prisma.$transaction(async (tx) => {
      const p = await this.lockOwned(tx, propuestaId, profesorId);
      const c = await tx.consulta.findFirst({ where: { id: consultaId, propuestaId } });
      if (!c) throw fail("consulta_not_found", "La consulta no existe");
      if (c.state !== "SELECTED" || p.state !== "IN_DEVELOPMENT") {
        throw fail("invalid_transition", "La consulta no está elegida");
      }
      if (await tx.protocolo.findUnique({ where: { propuestaId } })) {
        throw fail("draft_started", "El borrador ya se inició");
      }
      await tx.consulta.update({ where: { id: c.id }, data: { state: "ACCEPTED" } });
      await tx.propuestaProfesor.update({ where: { id: propuestaId }, data: { state: "OPEN" } });
      await this.record(tx, profesorId, "consulta.unselected", c.id, { propuestaId });
    });
  }

  /**
   * For the protocolo domain, inside its transaction: the student starts a draft from the
   * proposal they were selected for. Returns what to copy. The caller links the draft.
   */
  async claim(tx: Prisma.TransactionClient, alumnoId: string, propuestaId: string) {
    const p = await lockPropuesta(tx, propuestaId);
    const c = await tx.consulta.findUnique({
      where: { propuestaId_alumnoId: { propuestaId, alumnoId } },
    });
    if (
      p.state !== "IN_DEVELOPMENT" ||
      c?.state !== "SELECTED" ||
      (await tx.protocolo.findUnique({ where: { propuestaId } }))
    ) {
      throw fail("no_selection", "No fuiste elegido para implementar esta propuesta");
    }
    return { profesorId: p.profesorId, title: p.title, description: p.description };
  }

  /** The draft was deleted: the proposal is open again and its student can be picked anew. */
  async releaseDraft(tx: Prisma.TransactionClient, propuestaId: string) {
    const p = await lockPropuesta(tx, propuestaId);
    if (p.state !== "IN_DEVELOPMENT") return;
    await tx.propuestaProfesor.update({ where: { id: propuestaId }, data: { state: "OPEN" } });
    await tx.consulta.updateMany({
      where: { propuestaId, state: "SELECTED" },
      data: { state: "ACCEPTED" },
    });
  }

  /**
   * The draft got its public id: the proposal is closed and its other inquiries end.
   * Returns the conversations to announce once the caller's transaction committed.
   * `tx` must come from `DomainEvents.transaction` (the students' notices go out after the commit).
   */
  async closeImplemented(tx: Prisma.TransactionClient, propuestaId: string, actorId: string) {
    const p = await lockPropuesta(tx, propuestaId);
    if (p.state !== "IN_DEVELOPMENT") return [];
    await tx.propuestaProfesor.update({ where: { id: propuestaId }, data: { state: "CLOSED" } });
    const ending = await tx.consulta.findMany({
      where: { propuestaId, state: { in: ["PENDING", "ACCEPTED"] } },
      select: { id: true, alumnoId: true, state: true },
    });
    const ids = ending.map((c) => c.id);
    await tx.consulta.updateMany({ where: { id: { in: ids } }, data: { state: "CLOSED" } });
    for (const c of ending.filter((c) => c.state === "ACCEPTED")) {
      this.events.queue(tx, {
        type: "inquiry.closed",
        recipients: [c.alumnoId],
        data: { propuestaId, consultaId: c.id, reason: "implemented" },
      });
    }
    await this.record(tx, actorId, "propuesta.closed", propuestaId, {});
    return this.messaging.closeByOrigin(tx, ORIGIN, ids, actorId);
  }

  /** Tells the people of conversations closed inside a transaction of another domain. */
  announceClosed(conversationIds: string[]) {
    return this.messaging.announce([], conversationIds);
  }

  // ---------------------------------------------------------------- internals

  private async decide(
    profesorId: string,
    propuestaId: string,
    consultaId: string,
    from: ConsultaState[],
    to: ConsultaState,
    note: string | undefined,
    needsOpen: boolean,
  ) {
    const outcome = await this.prisma.$transaction(async (tx) => {
      const p = await this.lockOwned(tx, propuestaId, profesorId);
      const c = await tx.consulta.findFirst({ where: { id: consultaId, propuestaId } });
      if (!c) throw fail("consulta_not_found", "La consulta no existe");
      if (!from.includes(c.state))
        throw fail("invalid_transition", "La consulta no está en un estado que lo permita");
      if (needsOpen) {
        if (p.state !== "OPEN") throw fail("not_open", "La propuesta no está abierta");
        // A student who is already in a protocolo cannot start another one.
        if (
          await tx.protocoloMiembro.findFirst({ where: { alumnoId: c.alumnoId, endedAt: null } })
        ) {
          throw fail("alumno_busy", "El alumno ya participa en un protocolo");
        }
      }
      await tx.consulta.update({
        where: { id: c.id },
        data: { state: to, response: needsOpen ? null : (note ?? null) },
      });
      await this.record(tx, profesorId, `consulta.${to.toLowerCase()}`, c.id, { propuestaId });
      // Accepting opens the direct channel; closing the inquiry ends it.
      const opened =
        to === "ACCEPTED"
          ? [
              await this.messaging.openDirect(
                tx,
                { type: ORIGIN, id: c.id },
                [profesorId, c.alumnoId],
                profesorId,
              ),
            ]
          : [];
      const closed =
        to === "CLOSED" ? await this.messaging.closeByOrigin(tx, ORIGIN, [c.id], profesorId) : [];
      return { alumnoId: c.alumnoId, opened, closed };
    });
    await this.messaging.announce(outcome.opened, outcome.closed);
    if (to === "CLOSED") {
      this.events.emit({
        type: "inquiry.closed",
        recipients: [outcome.alumnoId],
        data: { propuestaId, consultaId, reason: "closed" },
      });
    }
    if (to === "ACCEPTED" || to === "DENIED") {
      this.events.emit({
        type: to === "ACCEPTED" ? "inquiry.accepted" : "inquiry.denied",
        recipients: [outcome.alumnoId],
        data: { propuestaId, consultaId },
      });
    }
  }

  /** What each inquiry event tells, and to whom (recipients come with the event). */
  private registerNotifications(registry: NotificationRegistry) {
    const titleOf = async (e: DomainEvent) => {
      const p = await this.prisma.propuestaProfesor.findUnique({
        where: { id: String(e.data.propuestaId) },
        select: { title: true },
      });
      return p?.title ?? "una propuesta";
    };
    registry.register({
      event: "inquiry.received",
      category: "propuesta",
      render: async (e) => {
        const c = await this.prisma.consulta.findUnique({
          where: { id: String(e.data.consultaId) },
          select: {
            alumno: {
              select: {
                user: { select: { name: true, lastName: true, secondLastName: true } },
              },
            },
          },
        });
        return {
          title: `${c ? fullName(c.alumno.user) : "Un alumno"} te hizo una consulta`,
          body: await titleOf(e),
          url: `/propuestas/${String(e.data.propuestaId)}`,
          data: { propuestaId: e.data.propuestaId, consultaId: e.data.consultaId },
        };
      },
    });
    const toStudent = (event: string, title: string) =>
      registry.register({
        event,
        category: "propuesta",
        render: async (e) => ({
          title,
          body: await titleOf(e),
          url: "/propuestas/consultas",
          data: { propuestaId: e.data.propuestaId, consultaId: e.data.consultaId },
        }),
      });
    toStudent("inquiry.accepted", "Aceptaron tu consulta");
    toStudent("inquiry.denied", "Rechazaron tu consulta");
    toStudent("inquiry.selected", "Te eligieron para desarrollar la propuesta");
    registry.register({
      event: "inquiry.closed",
      category: "propuesta",
      render: async (e) => ({
        title:
          e.data.reason === "archived"
            ? "Archivaron una propuesta en la que participabas"
            : e.data.reason === "implemented"
              ? "Otro equipo desarrolló la propuesta: tu consulta se cerró"
              : "Cerraron tu consulta",
        body: await titleOf(e),
        url: "/propuestas/consultas",
        data: { propuestaId: e.data.propuestaId, consultaId: e.data.consultaId },
      }),
    });
  }

  private inAProtocolo(alumnoId: string) {
    return this.prisma.protocoloMiembro.findFirst({ where: { alumnoId, endedAt: null } });
  }

  private async canInquire(alumnoId: string, mine: { state: ConsultaState } | null) {
    if (mine && mine.state !== "WITHDRAWN") return false;
    if (await this.inAProtocolo(alumnoId)) return false;
    if (await this.prisma.consulta.count({ where: { alumnoId, state: "SELECTED" } })) return false;
    return (
      (await this.prisma.consulta.count({ where: { alumnoId, state: "PENDING" } })) <
      MAX_PENDING_CONSULTAS
    );
  }

  private async lockOwned(tx: Prisma.TransactionClient, id: string, profesorId: string) {
    const p = await lockPropuesta(tx, id);
    if (p.profesorId !== profesorId) {
      // Archived or not, someone else's proposal can be read, but not changed.
      if (p.state === "ARCHIVED") throw fail("not_found", "La propuesta no existe");
      throw fail("not_owner", "Solo quien la propuso puede hacerlo");
    }
    return p;
  }

  private summary(p: PropuestaRow, pending: number) {
    return {
      id: p.id,
      title: p.title,
      state: lower(p.state) as Lowercase<PropuestaState>,
      profesor: person(p.profesor),
      createdAt: p.createdAt.toISOString(),
      pendingConsultas: pending,
    };
  }

  private record(
    tx: Prisma.TransactionClient,
    actorId: string,
    action: string,
    entityId: string,
    metadata: NonNullable<AuditEntry["metadata"]>,
  ) {
    return this.audit.record(tx, {
      actorId,
      action,
      entityType: action.startsWith("consulta") ? "consulta" : "propuesta",
      entityId,
      metadata,
    });
  }
}

async function lockPropuesta(tx: Prisma.TransactionClient, id: string) {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM propuestas_profesor WHERE id = ${id}::uuid FOR UPDATE`;
  if (rows.length === 0) throw fail("not_found", "La propuesta no existe");
  return tx.propuestaProfesor.findUniqueOrThrow({ where: { id } });
}
