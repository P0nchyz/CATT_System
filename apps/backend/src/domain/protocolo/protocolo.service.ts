import { Injectable } from "@nestjs/common";
import {
  MAX_DIRECTORES,
  type AlumnoRef,
  type CreateProtocoloRequest,
  type DirectorInput,
  type ExternoChoiceList,
  type ExternoLookup,
  type SolicitudInput,
  type ProfesorChoiceList,
  type ProtocoloDetail,
  type ProtocoloInvitationList,
  type ProtocoloState,
  type ProtocoloSummaryList,
} from "@CATT_System/contracts";
import { Prisma, type ProtocoloState as DbState } from "../../generated/prisma/client.js";
import { fromDbDate } from "../../shared/clock/index.js";
import { PrismaService } from "../../prisma/prisma.service.js";
import { AuditService, type AuditEntry } from "../../shared/audit/index.js";
import { DomainEvents } from "../../shared/events/index.js";
import { ArchivoService } from "../archivo/index.js";
import { NotificationRegistry } from "../notification/index.js";
import { CalendarService } from "../calendar/index.js";
import { ProfileService } from "../profile/index.js";
import { PropuestaError, PropuestaService } from "../propuesta/index.js";
import { ejecucionInclude, toEjecucionRef } from "./ejecucion-ref.js";
import { ProtocoloError } from "./protocolo.errors.js";
import { protocoloTrack, tracksOf, type Track } from "./protocolo.track.js";
import { protocoloAudience, registerProtocoloNotifications } from "./protocolo.notifications.js";

/** Who is asking: enough to decide what they may see. */
export interface Viewer {
  userId: string;
  type: "ALUMNO" | "PROFESOR" | "PERSONAL_CATT" | "DIRECTOR_EXTERNO";
}

const userSelect = { name: true, lastName: true, secondLastName: true } as const;

const fileSelect = { id: true, filename: true, size: true, contentType: true } as const;

const detailInclude = {
  periodo: { select: { id: true, year: true, term: true } },
  propuesta: { select: { id: true, title: true } },
  formato: { select: fileSelect },
  miembros: { include: { alumno: { include: { user: { select: userSelect } } } } },
  invitaciones: { include: { alumno: { include: { user: { select: userSelect } } } } },
  directores: {
    orderBy: { position: "asc" },
    include: {
      profesor: { include: { user: { select: userSelect } } },
      externo: { include: { user: { select: userSelect } } },
      solicitud: { include: { cv: { select: fileSelect }, cedulaFile: { select: fileSelect } } },
    },
  },
  eventos: { orderBy: { at: "asc" } },
  slots: {
    orderBy: { slot: "asc" },
    include: {
      academia: { select: { id: true, nombre: true } },
      sinodal: { include: { user: { select: userSelect } } },
      voluntarios: { include: { profesor: { include: { user: { select: userSelect } } } } },
      evaluaciones: {
        include: {
          archivo: { select: fileSelect },
          sinodal: { include: { user: { select: userSelect } } },
        },
      },
    },
  },
  dictamenes: { orderBy: { round: "asc" }, include: { archivo: { select: fileSelect } } },
  ejecuciones: { orderBy: { assignedAt: "asc" }, include: ejecucionInclude },
} satisfies Prisma.ProtocoloInclude;
type ProtocoloRow = Prisma.ProtocoloGetPayload<{ include: typeof detailInclude }>;

export const PDF = "application/pdf";

const lower = <T extends string>(s: T) => s.toLowerCase() as Lowercase<T>;
const alumnoRef = (a: {
  userId: string;
  numeroBoleta: string;
  user: { name: string; lastName: string; secondLastName: string | null };
}): AlumnoRef => ({
  userId: a.userId,
  numeroBoleta: a.numeroBoleta,
  name: a.user.name,
  lastName: a.user.lastName,
  secondLastName: a.user.secondLastName,
});

/** An approved externo may be picked before they accept their invitation (no account yet). */
const PICKABLE_EXTERNO: Prisma.UserWhereInput = {
  deletedAt: null,
  OR: [{ account: null }, { account: { status: "ACTIVE", deletedAt: null } }],
};
const ACTIVE_USER = { deletedAt: null, account: { status: "ACTIVE", deletedAt: null } } as const;
const fail = (code: ConstructorParameters<typeof ProtocoloError>[0], message: string) =>
  new ProtocoloError(code, message);

/**
 * Protocolo drafts: members, invitations, directores, the formato and the submission.
 *  - a student is in at most one protocolo (database index; checked here for a clear error);
 *  - every member has the same rights, and only while the protocolo is a draft;
 *  - 1 to 2 directores, profesor or externo; an externo needs a profesor next to them;
 *  - submitting needs today inside the registration window of the current period.
 * Writes lock the protocolo row and are audited in the same transaction.
 */
@Injectable()
export class ProtocoloService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly archivos: ArchivoService,
    private readonly calendar: CalendarService,
    private readonly propuestas: PropuestaService,
    private readonly events: DomainEvents,
    profiles: ProfileService,
    notifications: NotificationRegistry,
  ) {
    registerProtocoloNotifications(notifications, this.prisma);
    // Whatever happens to a protocolo, the open pages of the people concerned reload.
    events.on(async (e) => {
      const id = e.data.protocoloId;
      if (!e.type.startsWith("protocolo.") || typeof id !== "string") return;
      events.emit({
        type: "data.changed",
        recipients: await protocoloAudience(this.prisma, id),
        data: { topics: [`protocolo:${id}`, "protocolos", "grupos", "canales"] },
      });
    });
    // Members, directores and staff can download the formato of a protocolo they can see.
    archivos.registerUsage((tx, id) => fileInUse(tx, id));
    // Anyone who can see a protocolo may see the profiles of its members and directores.
    profiles.registerRelation(async (viewerId, targetId) => {
      const viewer = await this.prisma.user.findUnique({ where: { id: viewerId } });
      if (!viewer) return false;
      const rows = await this.prisma.protocolo.findMany({
        where: {
          OR: [
            { miembros: { some: { alumnoId: targetId } } },
            { directores: { some: { OR: [{ profesorId: targetId }, { externoId: targetId }] } } },
          ],
        },
        include: detailInclude,
      });
      const jefeOf = await this.jefeAcademiaId(viewerId);
      const memberOf = await this.academiasOf(viewerId);
      return rows.some((p) => canSee(p, { userId: viewerId, type: viewer.type }, jefeOf, memberOf));
    });
    archivos.registerReader(async (userId, archivoId) => {
      const p = await this.prisma.protocolo.findFirst({
        where: {
          OR: [
            { formatoId: archivoId },
            { formatosAnteriores: { some: { archivoId } } },
            { dictamenes: { some: { archivoId } } },
            { slots: { some: { evaluaciones: { some: { archivoId } } } } },
            {
              directores: {
                some: { solicitud: { OR: [{ cvId: archivoId }, { cedulaFileId: archivoId }] } },
              },
            },
          ],
        },
        include: detailInclude,
      });
      if (!p) return false;
      const user = await this.prisma.user.findUnique({ where: { id: userId } });
      if (!user) return false;
      const viewer = { userId, type: user.type };
      const evaluation = p.slots
        .flatMap((x) => x.evaluaciones)
        .find((e) => e.archivoId === archivoId);
      // An evaluation is for the sinodales (once they uploaded theirs) and personal only.
      if (evaluation) return visibleEvaluations(p, viewer).some((e) => e.archivoId === archivoId);
      return canSee(p, viewer, await this.jefeAcademiaId(userId), await this.academiasOf(userId));
    });
  }

  // ---------------------------------------------------------------- reading

  async get(id: string, viewer: Viewer): Promise<ProtocoloDetail> {
    const p = await this.prisma.protocolo.findUnique({ where: { id }, include: detailInclude });
    const jefeOf = await this.jefeAcademiaId(viewer.userId);
    if (!p || !canSee(p, viewer, jefeOf, await this.academiasOf(viewer.userId))) throw notFound();
    const suggestion =
      viewer.type === "PERSONAL_CATT" && p.state === "FORMAT_CHECK"
        ? await this.suggestPublicId(p.periodo?.year)
        : null;
    const { today } = await this.calendar.submissionContext();
    const tracks = await this.tracksFor([p]);
    return toDetail(p, viewer, suggestion, jefeOf, today, tracks);
  }

  /** Tracks of every member of these protocolos, in one query. */
  private tracksFor(rows: ProtocoloRow[]) {
    return tracksOf(this.prisma, [
      ...new Set(rows.flatMap((p) => p.miembros.map((m) => m.alumnoId))),
    ]);
  }

  /** The academias this profesor belongs to. */
  private async academiasOf(userId: string): Promise<Set<string>> {
    const rows = await this.prisma.academiaMiembro.findMany({ where: { profesorId: userId } });
    return new Set(rows.map((m) => m.academiaId));
  }

  /** The academia this profesor heads, if any. */
  private async jefeAcademiaId(userId: string): Promise<string | null> {
    return (await this.prisma.academia.findFirst({ where: { jefeId: userId } }))?.id ?? null;
  }

  /** The viewer's own protocolo (null if they are not in one). */
  async mine(alumnoId: string): Promise<ProtocoloDetail | null> {
    const m = await this.prisma.protocoloMiembro.findFirst({
      where: { alumnoId, endedAt: null },
    });
    return m ? this.get(m.protocoloId, { userId: alumnoId, type: "ALUMNO" }) : null;
  }

  /** Every protocolo (personal_CATT), optionally in one state. */
  async list(state?: ProtocoloState): Promise<ProtocoloSummaryList> {
    const rows = await this.prisma.protocolo.findMany({
      where: state ? { state: state.toUpperCase() as DbState } : {},
      orderBy: { createdAt: "desc" },
      include: detailInclude,
    });
    const tracks = await this.tracksFor(rows);
    return { items: rows.map((p) => summary(p, tracks)) };
  }

  /** Protocolos where the user is a director. */
  async directed(userId: string): Promise<ProtocoloSummaryList> {
    const rows = await this.prisma.protocolo.findMany({
      where: { directores: { some: { OR: [{ profesorId: userId }, { externoId: userId }] } } },
      orderBy: { createdAt: "desc" },
      include: detailInclude,
    });
    const tracks = await this.tracksFor(rows);
    return { items: rows.map((p) => summary(p, tracks)) };
  }

  async invitationsFor(alumnoId: string): Promise<ProtocoloInvitationList> {
    const rows = await this.prisma.protocoloInvitacion.findMany({
      where: { alumnoId },
      orderBy: { createdAt: "asc" },
      include: { protocolo: true },
    });
    const inviters = await this.prisma.user.findMany({
      where: { id: { in: rows.map((r) => r.invitedById) } },
      select: { id: true, ...userSelect },
    });
    return {
      items: rows.map((r) => {
        const u = inviters.find((x) => x.id === r.invitedById);
        return {
          protocoloId: r.protocoloId,
          title: r.protocolo.title,
          invitedBy: {
            userId: r.invitedById,
            name: u?.name ?? "",
            lastName: u?.lastName ?? "",
            secondLastName: u?.secondLastName ?? null,
          },
          createdAt: r.createdAt.toISOString(),
        };
      }),
    };
  }

  /** Active alumnos without a protocolo whose boleta or name matches every word of `q`. */
  async searchAlumnos(actorId: string, q: string): Promise<AlumnoRef[]> {
    const terms = q.split(/\s+/).filter(Boolean);
    const rows = await this.prisma.alumno.findMany({
      where: {
        userId: { not: actorId },
        protocolos: { none: { endedAt: null } },
        user: ACTIVE_USER,
        AND: terms.map((t) => ({
          OR: [
            { numeroBoleta: { startsWith: t } },
            { user: { name: { contains: t, mode: "insensitive" as const } } },
            { user: { lastName: { contains: t, mode: "insensitive" as const } } },
            { user: { secondLastName: { contains: t, mode: "insensitive" as const } } },
          ],
        })),
      },
      include: { user: { select: userSelect } },
      orderBy: [{ user: { lastName: "asc" } }, { user: { name: "asc" } }],
      take: 100,
    });
    // Only students of the same track can team up.
    const tracks = await tracksOf(this.prisma, [actorId, ...rows.map((r) => r.userId)]);
    return rows
      .filter((r) => tracks.get(r.userId) === tracks.get(actorId))
      .slice(0, 20)
      .map(alumnoRef);
  }

  /** Active profesores, flagged when they already direct as many protocolos as the period allows. */
  async profesorChoices(alumnoId: string): Promise<ProfesorChoiceList> {
    const ctx = await this.calendar.submissionContext();
    const own = await this.prisma.protocoloMiembro.findFirst({
      where: { alumnoId, endedAt: null },
    });
    const profesores = await this.prisma.profesor.findMany({
      where: { user: ACTIVE_USER },
      include: { user: { select: userSelect } },
      orderBy: [{ user: { lastName: "asc" } }, { user: { name: "asc" } }],
    });
    const counts = await this.prisma.protocoloDirector.groupBy({
      by: ["profesorId"],
      where: {
        profesorId: { in: profesores.map((p) => p.userId) },
        protocolo: { state: { notIn: UNCOUNTED }, id: own ? { not: own.protocoloId } : undefined },
      },
      _count: { _all: true },
    });
    const used = new Map(counts.map((c) => [c.profesorId, c._count._all]));
    const max = ctx.periodo?.maxDirectoresPorProfesor;
    return {
      periodoLabel: ctx.periodo?.label ?? null,
      items: profesores.map((p) => ({
        userId: p.userId,
        name: p.user.name,
        lastName: p.user.lastName,
        secondLastName: p.user.secondLastName,
        // Only a hint: directores can be picked at any time, the limit is checked at submission.
        atLimit: max !== undefined && (used.get(p.userId) ?? 0) >= max,
      })),
    };
  }

  /** `YYYY-AXXX`: the protocolo's period year, the letter A and the highest number plus one. */
  async suggestPublicId(year: number | undefined): Promise<string | null> {
    if (year === undefined) return null;
    const rows = await this.prisma.protocolo.findMany({
      where: { publicId: { not: null } },
      select: { publicId: true },
    });
    const max = Math.max(0, ...rows.map((r) => Number(r.publicId!.slice(-3)) || 0));
    return `${year}-A${String(max + 1).padStart(3, "0")}`;
  }

  // ---------------------------------------------------------------- drafts

  async create(actorId: string, input: CreateProtocoloRequest): Promise<string> {
    return this.guarded(() =>
      this.transact(async (tx) => {
        if (await tx.protocoloMiembro.findFirst({ where: { alumnoId: actorId, endedAt: null } })) {
          throw inAProtocolo();
        }
        // Starting from a proposal: its data is the starting point, and its profesor directs.
        const origin = input.propuestaId
          ? await this.propuestas.claim(tx, actorId, input.propuestaId)
          : null;
        const p = await tx.protocolo.create({
          data: {
            title: input.title ?? origin!.title,
            description: input.description ?? origin?.description ?? "",
            authorId: actorId,
            propuestaId: input.propuestaId ?? null,
            miembros: { create: { alumnoId: actorId } },
          },
        });
        if (origin) await this.addProposingDirector(tx, p.id, origin.profesorId);
        // Being in a protocolo cancels every other pending invitation.
        await tx.protocoloInvitacion.deleteMany({ where: { alumnoId: actorId } });
        await this.event(tx, p.id, actorId, "created", null, "DRAFT");
        await this.record(tx, actorId, "protocolo.created", p.id, { title: p.title });
        return p.id;
      }).catch((error: unknown) => {
        if (error instanceof PropuestaError) throw fail("propuesta_invalid", error.message);
        throw error;
      }),
    );
  }

  /** The proposing profesor becomes the first director (the limit is checked at submission). */
  private async addProposingDirector(
    tx: Prisma.TransactionClient,
    protocoloId: string,
    profesorId: string,
  ) {
    const active = await tx.user.findFirst({
      where: { id: profesorId, type: "PROFESOR", ...ACTIVE_USER },
    });
    if (!active) return;
    await tx.protocoloDirector.create({ data: { protocoloId, position: 1, profesorId } });
  }

  async update(actorId: string, id: string, input: { title?: string; description?: string }) {
    await this.transact(async (tx) => {
      await this.lockDraft(tx, id, actorId, true);
      await tx.protocolo.update({ where: { id }, data: input });
      await this.record(tx, actorId, "protocolo.updated", id, { fields: Object.keys(input) });
    });
  }

  async setFormato(actorId: string, id: string, archivoId: string) {
    const stale = await this.guarded(() =>
      this.transact(async (tx) => {
        const p = await this.lockDraft(tx, id, actorId, true);
        const uploader = await tx.archivo.findUnique({ where: { id: archivoId } });
        const isMember = uploader
          ? !!(await tx.protocoloMiembro.findUnique({
              where: { protocoloId_alumnoId: { protocoloId: id, alumnoId: uploader.uploadedById } },
            }))
          : false;
        if (!uploader || !isMember || uploader.contentType !== PDF) {
          throw fail("archivo_invalid", "El archivo no es válido");
        }
        if (p.formatoId === archivoId) return null;
        if (await fileInUse(tx, archivoId))
          throw fail("archivo_invalid", "El archivo ya está en uso");
        await tx.protocolo.update({ where: { id }, data: { formatoId: archivoId } });
        await this.record(tx, actorId, "protocolo.formato_set", id, { archivoId });
        if (!p.formatoId) return null;
        // While restructuring, the formato the sinodales evaluated is kept (earlier-round files).
        if (p.state === "RESTRUCTURING" && p.formatoId === p.baselineFormatoId) {
          await tx.protocoloFormatoAnterior.create({
            data: { protocoloId: id, round: p.round, archivoId: p.formatoId },
          });
          return null;
        }
        return this.archivos.discard(tx, p.formatoId);
      }),
    );
    await this.archivos.purge([stale]);
  }

  async setDirectores(actorId: string, id: string, input: DirectorInput[]) {
    const stale = await this.guarded(() =>
      this.transact(async (tx) => {
        await this.lockDraft(tx, id, actorId);
        await this.assertDirectoresShape(input);
        const old = await tx.protocoloDirector.findMany({
          where: { protocoloId: id },
          include: { solicitud: true },
        });
        await this.assertActiveDirectores(tx, input);

        // The old requests go first so their files can be reused or discarded.
        const oldFiles = old.flatMap((d) =>
          d.solicitud ? [d.solicitud.cvId, d.solicitud.cedulaFileId] : [],
        );
        await tx.protocoloDirector.deleteMany({ where: { protocoloId: id } });
        for (const d of input)
          if (d.type === "solicitud") await this.assertSolicitud(tx, id, d, oldFiles);
        for (const [i, d] of input.entries()) {
          await tx.protocoloDirector.create({
            data: {
              protocoloId: id,
              position: i + 1,
              ...(d.type === "profesor" && { profesorId: d.userId }),
              ...(d.type === "externo" && { externoId: d.userId }),
              ...(d.type === "solicitud" && {
                solicitud: {
                  create: {
                    name: d.name,
                    lastName: d.lastName,
                    secondLastName: d.secondLastName || null,
                    email: d.email,
                    phone: d.phone,
                    cedula: d.cedula,
                    cvId: d.cvArchivoId,
                    cedulaFileId: d.cedulaArchivoId,
                  },
                },
              }),
            },
          });
        }
        const kept = new Set(
          input.flatMap((d) => (d.type === "solicitud" ? [d.cvArchivoId, d.cedulaArchivoId] : [])),
        );
        // Whoever is newly named (an existing account) is told.
        const before = new Set(old.flatMap((d) => [d.profesorId, d.externoId]));
        for (const d of input) {
          if (d.type !== "solicitud" && !before.has(d.userId)) {
            this.notify(tx, id, actorId, "director_named", { userId: d.userId });
          }
        }
        const dropped: (string | null)[] = [];
        for (const file of oldFiles.filter((f) => !kept.has(f)))
          dropped.push(await this.archivos.discard(tx, file));
        await this.record(tx, actorId, "protocolo.directores_set", id, {
          directores: input.map((d) =>
            d.type === "solicitud" ? { type: d.type, cedula: d.cedula, email: d.email } : d,
          ),
        });
        return dropped;
      }),
    );
    await this.archivos.purge(stale);
  }

  /**
   * Personal puts another person in the place of a director, from the review on until the
   * protocolo closes. The old director is told, and so is the new one.
   */
  async replaceDirector(
    actorId: string,
    id: string,
    position: number,
    input: { type: "profesor" | "externo"; userId: string },
  ) {
    await this.transact(async (tx) => {
      const p = await lockProtocolo(tx, id);
      if (p.state === "DRAFT" || p.state === "CLOSED" || p.state === "CANCELED") {
        throw fail("not_replaceable", "Los directores de este protocolo no se pueden reemplazar");
      }
      const slots = await tx.protocoloDirector.findMany({ where: { protocoloId: id } });
      const slot = slots.find((d) => d.position === position);
      if (!slot) throw fail("not_found", "No hay director en esa posición");
      const current = slot.profesorId ?? slot.externoId;
      if (!current) {
        throw fail("director_pending", "Esa posición espera la aprobación de un director externo");
      }
      if (slots.some((d) => d.profesorId === input.userId || d.externoId === input.userId)) {
        throw fail("director_duplicate", "Esa persona ya es director del protocolo");
      }
      await this.assertActiveDirectores(tx, [input]);
      // The same people rules as when the stage was placed.
      const [stages, sinodales] = await Promise.all([
        tx.ejecucion.findMany({
          where: { protocoloId: id },
          include: { grupo: { select: { titularId: true } } },
        }),
        tx.sinodalSlot.findMany({ where: { protocoloId: id, sinodalId: input.userId } }),
      ]);
      if (
        sinodales.length > 0 ||
        stages.some((e) => e.grupo.titularId === input.userId || e.seguimientoId === input.userId)
      ) {
        throw fail(
          "director_conflict",
          "Esa persona es sinodal, titular o profesor de seguimiento de este protocolo",
        );
      }
      await tx.protocoloDirector.update({
        where: { protocoloId_position: { protocoloId: id, position } },
        data: {
          profesorId: input.type === "profesor" ? input.userId : null,
          externoId: input.type === "externo" ? input.userId : null,
        },
      });
      this.notify(tx, id, actorId, "director_named", { userId: input.userId });
      this.notify(tx, id, actorId, "director_removed", { userId: current });
      await this.record(tx, actorId, "protocolo.director_replaced", id, {
        position,
        from: current,
        to: input.userId,
      });
    });
  }

  /** The externos who have an account, for students to pick from. */
  async externoChoices(): Promise<ExternoChoiceList> {
    const rows = await this.prisma.directorExterno.findMany({
      where: { user: PICKABLE_EXTERNO },
      include: { user: { include: { emails: { where: { isPrimary: true }, take: 1 } } } },
      orderBy: [{ user: { lastName: "asc" } }, { user: { name: "asc" } }],
    });
    return { items: rows.map(externoChoice) };
  }

  /** Name and email of the externo with this cédula, if one exists. */
  async lookupExterno(cedula: string): Promise<ExternoLookup> {
    const row = await this.prisma.directorExterno.findUnique({
      where: { cedula },
      include: { user: { include: { emails: { where: { isPrimary: true }, take: 1 } } } },
    });
    return { externo: row && !row.user.deletedAt ? externoChoice(row) : null };
  }

  // ---------------------------------------------------------------- members

  async invite(actorId: string, id: string, alumnoId: string) {
    await this.guarded(() =>
      this.transact(async (tx) => {
        await this.lockDraft(tx, id, actorId);
        const target = await tx.alumno.findFirst({
          where: { userId: alumnoId, user: ACTIVE_USER },
        });
        if (!target) throw fail("target_not_found", "El alumno no existe o no está activo");
        if (await tx.protocoloMiembro.findFirst({ where: { alumnoId, endedAt: null } })) {
          throw fail("target_in_protocolo", "El alumno ya participa en un protocolo");
        }
        await this.assertSameTrack(tx, id, alumnoId);
        if (
          await tx.protocoloInvitacion.findUnique({
            where: { protocoloId_alumnoId: { protocoloId: id, alumnoId } },
          })
        ) {
          throw fail("already_invited", "El alumno ya tiene una invitación pendiente");
        }
        await tx.protocoloInvitacion.create({
          data: { protocoloId: id, alumnoId, invitedById: actorId },
        });
        await this.event(tx, id, actorId, "member_invited", null, null, null, { alumnoId });
        await this.record(tx, actorId, "protocolo.invited", id, { alumnoId });
      }),
    );
  }

  async cancelInvitation(actorId: string, id: string, alumnoId: string) {
    await this.transact(async (tx) => {
      await this.lockDraft(tx, id, actorId);
      const { count } = await tx.protocoloInvitacion.deleteMany({
        where: { protocoloId: id, alumnoId },
      });
      if (count === 0) throw noInvitation();
      await this.event(tx, id, actorId, "invitation_cancelled", null, null, null, { alumnoId });
      await this.record(tx, actorId, "protocolo.invitation_cancelled", id, { alumnoId });
    });
  }

  async acceptInvitation(actorId: string, id: string) {
    await this.guarded(() =>
      this.transact(async (tx) => {
        const invitation = await tx.protocoloInvitacion.findUnique({
          where: { protocoloId_alumnoId: { protocoloId: id, alumnoId: actorId } },
        });
        if (!invitation) throw noInvitation();
        await lockProtocolo(tx, id);
        if (await tx.protocoloMiembro.findFirst({ where: { alumnoId: actorId, endedAt: null } })) {
          throw inAProtocolo();
        }
        await this.assertSameTrack(tx, id, actorId);
        await tx.protocoloMiembro.create({ data: { protocoloId: id, alumnoId: actorId } });
        // Joining one protocolo rejects every other pending invitation.
        await tx.protocoloInvitacion.deleteMany({ where: { alumnoId: actorId } });
        await this.event(tx, id, actorId, "member_joined");
        await this.record(tx, actorId, "protocolo.joined", id, {});
      }),
    );
  }

  async rejectInvitation(actorId: string, id: string) {
    await this.transact(async (tx) => {
      const { count } = await tx.protocoloInvitacion.deleteMany({
        where: { protocoloId: id, alumnoId: actorId },
      });
      if (count === 0) throw noInvitation();
      await this.event(tx, id, actorId, "invitation_rejected");
      await this.record(tx, actorId, "protocolo.invitation_rejected", id, {});
    });
  }

  /**
   * A member leaves the draft. The last member leaving deletes it, and only with `confirm`
   * (the UI warns first).
   */
  async leave(actorId: string, id: string, confirm: boolean): Promise<{ deleted: boolean }> {
    const key = await this.transact(async (tx) => {
      const p = await this.lockDraft(tx, id, actorId);
      const members = await tx.protocoloMiembro.count({ where: { protocoloId: id } });
      if (members > 1) {
        await tx.protocoloMiembro.delete({
          where: { protocoloId_alumnoId: { protocoloId: id, alumnoId: actorId } },
        });
        await this.event(tx, id, actorId, "member_left");
        await this.record(tx, actorId, "protocolo.left", id, {});
        return { deleted: false as const, keys: [] };
      }
      if (!confirm) {
        throw fail("last_member", "Eres el último integrante: el borrador se eliminará");
      }
      const requests = await tx.solicitudDirectorExterno.findMany({ where: { protocoloId: id } });
      if (p.propuestaId) await this.propuestas.releaseDraft(tx, p.propuestaId);
      await tx.protocolo.delete({ where: { id } });
      const keys: (string | null)[] = [];
      const files = [p.formatoId, ...requests.flatMap((r) => [r.cvId, r.cedulaFileId])];
      for (const f of files) if (f) keys.push(await this.archivos.discard(tx, f));
      await this.record(tx, actorId, "protocolo.deleted", id, { title: p.title });
      return { deleted: true as const, keys };
    });
    await this.archivos.purge(key.keys);
    return { deleted: key.deleted };
  }

  // ---------------------------------------------------------------- submit

  async submit(actorId: string, id: string) {
    await this.transact(async (tx) => {
      const p = await this.lockDraft(tx, id, actorId);
      await this.assertSameTrack(tx, id);
      const ctx = await this.calendar.submissionContext();
      if (!ctx.periodo) throw fail("outside_window", "No hay un periodo en curso");
      if (!ctx.windowOpen) {
        throw fail("outside_window", "Hoy no está abierta la ventana de registro de protocolos");
      }
      if ((await tx.protocoloInvitacion.count({ where: { protocoloId: id } })) > 0) {
        throw fail(
          "pending_invites",
          "Hay invitaciones pendientes: cancélalas o espera su respuesta",
        );
      }
      if (!p.description.trim()) throw fail("incomplete", "Falta la descripción");
      if (!p.formatoId) throw fail("incomplete", "Falta el formato en PDF");

      const directores = await tx.protocoloDirector.findMany({
        where: { protocoloId: id },
        include: { solicitud: true },
        orderBy: { position: "asc" },
      });
      const input: DirectorInput[] = directores.map((d) =>
        d.profesorId
          ? { type: "profesor", userId: d.profesorId }
          : d.solicitud
            ? {
                type: "solicitud",
                name: d.solicitud.name,
                lastName: d.solicitud.lastName,
                secondLastName: d.solicitud.secondLastName ?? undefined,
                email: d.solicitud.email,
                phone: d.solicitud.phone,
                cedula: d.solicitud.cedula,
                cvArchivoId: d.solicitud.cvId,
                cedulaArchivoId: d.solicitud.cedulaFileId,
              }
            : { type: "externo", userId: d.externoId! },
      );
      if (input.length === 0) throw fail("incomplete", "Falta al menos un director");
      await this.assertDirectoresShape(input);
      await this.assertActiveDirectores(tx, input);
      // Another draft's request may have been approved since: the data must still be free.
      for (const d of input) if (d.type === "solicitud") await this.assertSolicitudFree(tx, d);
      for (const d of input) {
        // This draft's own row is already counted.
        if (d.type !== "profesor") continue;
        await this.assertUnderLimit(tx, d.userId, id, ctx.periodo.maxDirectoresPorProfesor);
      }

      await tx.protocolo.update({
        where: { id },
        data: { state: "FORMAT_CHECK", periodoId: ctx.periodo.id, submittedAt: new Date() },
      });
      await this.event(tx, id, actorId, "submitted", "DRAFT", "FORMAT_CHECK");
      await this.record(tx, actorId, "protocolo.submitted", id, { periodoId: ctx.periodo.id });
    });
  }

  // ---------------------------------------------------------------- internals

  /** Locks the protocolo, and checks the actor is one of its members and it is still a draft. */
  private async lockDraft(
    tx: Prisma.TransactionClient,
    id: string,
    actorId: string,
    allowRestructuring = false,
  ) {
    const p = await lockProtocolo(tx, id);
    const member = await tx.protocoloMiembro.findUnique({
      where: { protocoloId_alumnoId: { protocoloId: id, alumnoId: actorId } },
    });
    if (!member) throw notFound(); // Not their protocolo: do not reveal it exists.
    if (p.state !== "DRAFT" && !(allowRestructuring && p.state === "RESTRUCTURING")) {
      throw fail("not_draft", "El protocolo ya no es un borrador");
    }
    return p;
  }

  /**
   * Every student of a protocolo is in the same track (normal or recovery). With `alumnoId`, that
   * student (about to join) must match the current members; without, the members must match each other.
   */
  private async assertSameTrack(tx: Prisma.TransactionClient, id: string, alumnoId?: string) {
    const members = await tx.protocoloMiembro.findMany({
      where: { protocoloId: id, endedAt: null },
    });
    const ids = [...members.map((m) => m.alumnoId), ...(alumnoId ? [alumnoId] : [])];
    const tracks = await tracksOf(tx, ids);
    if (new Set(ids.map((x) => tracks.get(x))).size > 1) {
      throw fail(
        "track_mismatch",
        "Todos los integrantes deben estar en la misma vía (normal o recuperación)",
      );
    }
  }

  private async assertDirectoresShape(input: DirectorInput[]) {
    const keys = new Set(input.map(directorKey));
    if (keys.size !== input.length) {
      throw fail("directores_invalid", "Un director no puede aparecer dos veces");
    }
    const requests = input.filter((d) => d.type === "solicitud");
    if (new Set(requests.map((d) => d.email)).size !== requests.length) {
      throw fail("directores_invalid", "Un director no puede aparecer dos veces");
    }
    if (input.length > MAX_DIRECTORES) {
      throw fail("directores_invalid", `Máximo ${MAX_DIRECTORES} directores`);
    }
    if (input.some((d) => d.type !== "profesor") && !input.some((d) => d.type === "profesor")) {
      throw fail("directores_invalid", "Un director externo requiere un profesor como director");
    }
  }

  private async assertActiveDirectores(tx: Prisma.TransactionClient, input: DirectorInput[]) {
    for (const d of input) {
      if (d.type === "solicitud") continue;
      const found = await tx.user.findFirst({
        where: {
          id: d.userId,
          type: d.type === "profesor" ? "PROFESOR" : "DIRECTOR_EXTERNO",
          ...(d.type === "profesor" ? ACTIVE_USER : PICKABLE_EXTERNO),
        },
      });
      if (!found)
        throw fail("director_not_found", "El director no existe o no tiene cuenta activa");
    }
  }

  /** The cédula and email of a request must not belong to anyone registered. */
  async assertSolicitudFree(tx: Prisma.TransactionClient, d: SolicitudInput) {
    if (await tx.directorExterno.findUnique({ where: { cedula: d.cedula } })) {
      throw fail(
        "cedula_registered",
        "Esa cédula ya está registrada: elige al director externo existente",
      );
    }
    if (await tx.userEmail.findFirst({ where: { email: d.email } })) {
      throw fail("email_taken", "Ese correo ya pertenece a un usuario");
    }
  }

  /**
   * A request's files: PDFs uploaded by a member, not used anywhere else (the files of the
   * requests being replaced are free again).
   */
  private async assertSolicitud(
    tx: Prisma.TransactionClient,
    protocoloId: string,
    d: SolicitudInput,
    reusable: string[],
  ) {
    await this.assertSolicitudFree(tx, d);
    if (d.cvArchivoId === d.cedulaArchivoId) {
      throw fail("archivo_invalid", "El CV y la cédula deben ser archivos distintos");
    }
    for (const archivoId of [d.cvArchivoId, d.cedulaArchivoId]) {
      const archivo = await tx.archivo.findUnique({ where: { id: archivoId } });
      const member =
        !!archivo &&
        !!(await tx.protocoloMiembro.findUnique({
          where: { protocoloId_alumnoId: { protocoloId, alumnoId: archivo.uploadedById } },
        }));
      if (!member || archivo.contentType !== PDF) {
        throw fail("archivo_invalid", "El archivo no es válido");
      }
      if (!reusable.includes(archivoId) && (await fileInUse(tx, archivoId))) {
        throw fail("archivo_invalid", "El archivo ya está en uso");
      }
    }
  }

  /**
   * At submission: the protocolos the profesor already directs (submitted and still running, not
   * this one) plus this one must not exceed the maximum.
   */
  private async assertUnderLimit(
    tx: Prisma.TransactionClient,
    profesorId: string,
    protocoloId: string,
    max: number,
  ) {
    await lockProfesor(tx, profesorId);
    const others = await tx.protocoloDirector.count({
      where: {
        profesorId,
        protocoloId: { not: protocoloId },
        protocolo: { state: { notIn: UNCOUNTED } },
      },
    });
    if (others + 1 > max) {
      throw fail("profesor_at_limit", "El profesor ya dirige el máximo de protocolos permitido");
    }
  }

  /**
   * A transaction whose notifications (`event`, `notify`) go out after it commits. Every write of
   * the protocolo services uses it.
   */
  transact<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return this.events.transaction(this.prisma, fn);
  }

  /** Tells (after commit) that something happened to a protocolo: `protocolo.<kind>`. */
  notify(
    tx: Prisma.TransactionClient,
    protocoloId: string,
    actorId: string,
    kind: string,
    data: Record<string, unknown> = {},
  ) {
    this.events.queue(tx, {
      type: `protocolo.${kind}`,
      recipients: [],
      actorId,
      data: { protocoloId, ...data },
    });
  }

  /**
   * Timeline entry (and, after commit, the notification of the same kind); also used by the other
   * services of this module. `extra` is ids for the notification rules, e.g. the invited alumno.
   */
  event(
    tx: Prisma.TransactionClient,
    protocoloId: string,
    actorId: string,
    kind: string,
    from: DbState | null = null,
    to: DbState | null = null,
    reason: string | null = null,
    extra: Record<string, unknown> = {},
  ) {
    this.notify(tx, protocoloId, actorId, kind, { ...extra, from, to, reason });
    return tx.protocoloEvento.create({
      data: { protocoloId, actorId, kind, fromState: from, toState: to, reason },
    });
  }

  /** Audit entry; also used by the review service of this module. */
  record(
    tx: Prisma.TransactionClient,
    actorId: string,
    action: string,
    protocoloId: string,
    metadata: NonNullable<AuditEntry["metadata"]>,
  ) {
    return this.audit.record(tx, {
      actorId,
      action,
      entityType: "protocolo",
      entityId: protocoloId,
      metadata,
    });
  }

  /** Maps the database's own guard (one protocolo per student) to a domain error. */
  private async guarded<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        const target = JSON.stringify(error.meta ?? "");
        if (target.includes("formato")) throw fail("archivo_invalid", "El archivo ya está en uso");
        throw inAProtocolo();
      }
      throw error;
    }
  }
}

/** Protocolos that do not count toward a profesor's director limit: unsubmitted, canceled, finished. */
const UNCOUNTED: DbState[] = ["DRAFT", "CANCELED", "CLOSED"];

/** Serialises limit checks for one profesor across protocolos. */
export async function lockProfesor(tx: Prisma.TransactionClient, profesorId: string) {
  await tx.$queryRaw`SELECT user_id FROM profesores WHERE user_id = ${profesorId}::uuid FOR UPDATE`;
}

export async function lockProtocolo(tx: Prisma.TransactionClient, id: string) {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM protocolos WHERE id = ${id}::uuid FOR UPDATE`;
  if (rows.length === 0) throw notFound();
  return tx.protocolo.findUniqueOrThrow({ where: { id } });
}

/** Slots become visible to a jefe once personal confirms the academias. */
const PRE_CONFIRMATION: DbState[] = ["DRAFT", "FORMAT_CHECK", "ACADEMY_APPROVED"];

/**
 * Who may open a protocolo. Besides its people, the members of an academia whose slot is open to
 * volunteers (the call of the sinodal queue) can read it, to judge whether they are a good fit.
 */
function canSee(
  p: ProtocoloRow,
  viewer: Viewer,
  jefeOf: string | null,
  memberOf: ReadonlySet<string> = new Set(),
) {
  return (
    (p.state === "SINODAL_SELECTION" &&
      p.slots.some(
        (x) => x.published && !x.sinodalId && !!x.academiaId && memberOf.has(x.academiaId),
      )) ||
    viewer.type === "PERSONAL_CATT" ||
    p.slots.some((x) => x.sinodalId === viewer.userId) ||
    p.slots.some((x) => x.voluntarios.some((v) => v.profesorId === viewer.userId)) ||
    (jefeOf !== null &&
      !PRE_CONFIRMATION.includes(p.state) &&
      p.slots.some((x) => x.academiaId === jefeOf)) ||
    p.miembros.some((m) => m.alumnoId === viewer.userId) ||
    p.directores.some((d) => d.profesorId === viewer.userId || d.externoId === viewer.userId) ||
    // Who heads the group and who follows the protocolo in it.
    p.ejecuciones.some(
      (e) => e.seguimientoId === viewer.userId || e.grupo.titularId === viewer.userId,
    )
  );
}

function toDetail(
  p: ProtocoloRow,
  viewer: Viewer,
  suggestedPublicId: string | null,
  jefeOf: string | null,
  today: string,
  tracks: Map<string, Track>,
): ProtocoloDetail {
  const isMember = p.miembros.some((m) => m.alumnoId === viewer.userId);
  const state: ProtocoloState = lower(p.state);
  return {
    id: p.id,
    title: p.title,
    description: p.description,
    state,
    track: lower(protocoloTrack(p, tracks)),
    ejecuciones: p.ejecuciones.map(toEjecucionRef),
    round: p.round,
    publicId: p.publicId,
    propuesta: p.propuesta,
    periodo: p.periodo && { id: p.periodo.id, label: `${p.periodo.year}/${p.periodo.term}` },
    formato: p.formato,
    miembros: p.miembros.map((m) => alumnoRef(m.alumno)),
    invitaciones: isMember ? p.invitaciones.map((i) => alumnoRef(i.alumno)) : [],
    directores: p.directores.map((d) => {
      if (d.solicitud) {
        const r = d.solicitud;
        return {
          position: d.position,
          type: "solicitud" as const,
          userId: null,
          name: r.name,
          lastName: r.lastName,
          secondLastName: r.secondLastName,
          solicitud: {
            email: r.email,
            phone: r.phone,
            cedula: r.cedula,
            cv: r.cv,
            cedulaFile: r.cedulaFile,
          },
        };
      }
      const person = d.profesor ?? d.externo!;
      return {
        position: d.position,
        type: d.profesorId ? ("profesor" as const) : ("externo" as const),
        userId: person.userId,
        name: person.user.name,
        lastName: person.user.lastName,
        secondLastName: person.user.secondLastName,
        solicitud: null,
      };
    }),
    sinodales: sinodalesFor(p, viewer, jefeOf, today),
    evaluaciones: visibleEvaluations(p, viewer).map((e) => ({
      slot: e.slot,
      round: e.round,
      verdict: lower(e.verdict),
      sinodal: person(e.sinodal),
      archivo: e.archivo,
    })),
    dictamenes: p.dictamenes.map((d) => ({
      round: d.round,
      approved: d.approved,
      reason: isMember || viewer.type === "PERSONAL_CATT" ? d.reason : null,
      archivo: d.archivo,
    })),
    canEvaluate: canEvaluate(p, viewer.userId),
    canRestructure: isMember && p.state === "RESTRUCTURING",
    timeline:
      isMember || viewer.type === "PERSONAL_CATT"
        ? p.eventos.map((e) => ({
            at: e.at.toISOString(),
            kind: e.kind,
            fromState: e.fromState && lower(e.fromState),
            toState: e.toState && lower(e.toState),
            reason: e.reason,
          }))
        : [],
    isMember,
    suggestedPublicId,
    canEdit: isMember && p.state === "DRAFT",
  };
}

const person = (u: {
  userId: string;
  user: { name: string; lastName: string; secondLastName: string | null };
}) => ({
  userId: u.userId,
  name: u.user.name,
  lastName: u.user.lastName,
  secondLastName: u.user.secondLastName,
});

/**
 * Personal sees every slot, with pre-assigned academias and volunteers. A jefe sees the slots and
 * the volunteers of their own academia. Sinodales and volunteers see who holds each slot.
 * Once a dictamen exists, everyone who can see the protocolo sees who its sinodales are (never the
 * volunteers); before that, students and directores see none of it.
 */
function sinodalesFor(p: ProtocoloRow, viewer: Viewer, jefeOf: string | null, today: string) {
  const staff = viewer.type === "PERSONAL_CATT";
  const isJefe = jefeOf !== null && !PRE_CONFIRMATION.includes(p.state);
  const holds = p.slots.some(
    (x) =>
      x.sinodalId === viewer.userId || x.voluntarios.some((v) => v.profesorId === viewer.userId),
  );
  const decided = p.dictamenes.length > 0;
  if (!staff && !holds && !decided && !(isJefe && p.slots.some((x) => x.academiaId === jefeOf))) {
    return [];
  }
  return p.slots
    .filter((x) => staff || x.academiaId !== null)
    .map((x) => ({
      slot: x.slot,
      academia: x.academia,
      published: x.published,
      sinodal: x.sinodal ? person(x.sinodal) : null,
      volunteers:
        staff || (isJefe && x.academiaId === jefeOf)
          ? x.voluntarios.map((v) => person(v.profesor))
          : [],
      ...slotClock(p, x, today),
    }));
}

/** The review's clock for one slot: due date, whether it is late, whether it is done. */
export function slotClock(
  p: { state: DbState; round: number },
  x: { dueDate: Date | null; evaluaciones: { round: number }[] },
  today: string,
) {
  const evaluated = x.evaluaciones.some((e) => e.round === p.round);
  const dueDate = x.dueDate ? fromDbDate(x.dueDate) : null;
  const running = p.state === "IN_EVALUATION" || p.state === "SINODAL_SELECTION";
  return { dueDate, evaluated, overdue: running && !!dueDate && dueDate < today && !evaluated };
}

/** The slot of this profesor, when they may still upload this round's evaluation. */
function canEvaluate(p: ProtocoloRow, userId: string) {
  const mine = p.slots.find((x) => x.sinodalId === userId);
  if (!mine || mine.evaluaciones.some((e) => e.round === p.round)) return false;
  return p.state === "IN_EVALUATION" || (p.state === "SINODAL_SELECTION" && mine.dueDate !== null);
}

/**
 * Personal sees every evaluation. A sinodal sees them once they uploaded theirs for the round, and
 * the earlier rounds' ones. Nobody else does: students and directores only get the dictamen.
 */
function visibleEvaluations(p: ProtocoloRow, viewer: Viewer) {
  const all = p.slots.flatMap((x) => x.evaluaciones);
  if (viewer.type === "PERSONAL_CATT") return all;
  const mine = p.slots.find((x) => x.sinodalId === viewer.userId);
  if (!mine) return [];
  return all.filter((e) => e.round < p.round || mine.evaluaciones.some((m) => m.round === e.round));
}

const summary = (p: ProtocoloRow, tracks: Map<string, Track>) => ({
  id: p.id,
  title: p.title,
  state: lower(p.state),
  track: lower(protocoloTrack(p, tracks)),
  publicId: p.publicId,
  miembros: p.miembros.map((m) => alumnoRef(m.alumno)),
});

const externoChoice = (row: {
  userId: string;
  user: {
    name: string;
    lastName: string;
    secondLastName: string | null;
    emails: { email: string }[];
  };
}) => ({
  userId: row.userId,
  name: row.user.name,
  lastName: row.user.lastName,
  secondLastName: row.user.secondLastName,
  email: row.user.emails[0]?.email ?? null,
});

const directorKey = (d: DirectorInput) =>
  d.type === "solicitud" ? `solicitud:${d.cedula}` : `${d.type}:${d.userId}`;

/** A file is taken when a protocolo, a request or an externo already holds it. */
export async function fileInUse(tx: Prisma.TransactionClient, archivoId: string) {
  const counts = await Promise.all([
    tx.protocolo.count({ where: { formatoId: archivoId } }),
    tx.solicitudDirectorExterno.count({
      where: { OR: [{ cvId: archivoId }, { cedulaFileId: archivoId }] },
    }),
    tx.directorExterno.count({ where: { OR: [{ cvId: archivoId }, { cedulaFileId: archivoId }] } }),
    tx.sinodalEvaluacion.count({ where: { archivoId } }),
    tx.protocoloDictamen.count({ where: { archivoId } }),
    tx.protocoloFormatoAnterior.count({ where: { archivoId } }),
  ]);
  return counts.some((n) => n > 0);
}

const notFound = () => fail("not_found", "El protocolo no existe");
const inAProtocolo = () => fail("already_in_protocolo", "Ya participas en un protocolo");
const noInvitation = () => fail("no_invitation", "No hay una invitación pendiente");
