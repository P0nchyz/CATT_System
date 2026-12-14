import { Injectable } from "@nestjs/common";
import {
  MAX_CANAL_ATTACHMENTS,
  type Agenda,
  type MyCanales,
  type Canal,
  type CanalRole,
  type CreateCanalItemRequest,
  type GradeRequest,
  type MarkAttendanceRequest,
  type RsvpRequest,
  type SubmitRequest,
  type UpdateCanalItemRequest,
} from "@CATT_System/contracts";
import { Prisma, type TtRole } from "../../generated/prisma/client.js";
import { PrismaService } from "../../prisma/prisma.service.js";
import { AuditService, type AuditEntry } from "../../shared/audit/index.js";
import { ClockService, fromDbDate, toDbDate } from "../../shared/clock/index.js";
import { DomainEvents } from "../../shared/events/index.js";
import { ArchivoService } from "../archivo/index.js";
import { MessagingService } from "../messaging/index.js";
import { NotificationRegistry, staffIds } from "../notification/index.js";
import { ProfileService } from "../profile/index.js";
import { toEjecucionRef } from "../protocolo/index.js";
import { CanalAccess, accessInclude, isInvited, sees, type ChannelRow } from "./canal.access.js";
import { fail } from "./canal.errors.js";
import {
  itemInclude,
  person,
  personSelect,
  toCommentView,
  toItem,
  type ViewContext,
} from "./canal.view.js";

export interface Viewer {
  userId: string;
  type: "ALUMNO" | "PROFESOR" | "PERSONAL_CATT" | "DIRECTOR_EXTERNO";
}

/** The latest publications are shown; older ones are not paged yet. */
const ITEMS_SHOWN = 100;

const KIND_TO_DB = {
  announcement: "ANNOUNCEMENT",
  assignment: "ASSIGNMENT",
  meeting: "MEETING",
} as const;

const ROLE_TO_DB: Record<CanalRole, TtRole> = {
  alumno: "ALUMNO",
  director: "DIRECTOR",
  sinodal: "SINODAL",
  profesor_seguimiento: "PROFESOR_SEGUIMIENTO",
  profesor_titular: "PROFESOR_TITULAR",
};
/** What an author writes as when they are several things at once. */
const PUBLISH_AS = ["profesor_titular", "profesor_seguimiento", "director", "alumno"] as const;
const commentGroup = (itemId: string) => `canal-comment:${itemId}`;

/**
 * The channel of an execution: announcements (assignments and meetings will join them), their
 * comments, attachments and the chat of the alumnos and directores.
 *  - the alumnos always see everything published; for the other roles the author sets the audience
 *    and may change it at any time; the author always sees their own;
 *  - directores, seguimiento and titular publish; everyone who sees a publication may comment;
 *    personal_CATT only reads;
 *  - writing is possible while the stage runs and today is inside the group's dates; afterwards the
 *    channel is read-only (the audience can still be changed);
 *  - authors edit or delete their own publications and comments (a comment stays as a tombstone).
 */
@Injectable()
export class CanalService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: CanalAccess,
    private readonly audit: AuditService,
    private readonly archivos: ArchivoService,
    private readonly events: DomainEvents,
    private readonly clock: ClockService,
    private readonly messaging: MessagingService,
    registry: NotificationRegistry,
    profiles: ProfileService,
  ) {
    // People of the same stage (alumnos, directores, sinodales, seguimiento, titular) can open
    // each other's profile: names in the channel and the group link to it.
    profiles.registerRelation(async (viewerId, targetId) => {
      const takesPart = (id: string): Prisma.EjecucionWhereInput => ({
        OR: [
          { intentos: { some: { alumnoId: id } } },
          { seguimientoId: id },
          { grupo: { titularId: id } },
          { protocolo: { slots: { some: { sinodalId: id } } } },
          {
            protocolo: {
              directores: { some: { OR: [{ profesorId: id }, { externoId: id }] } },
            },
          },
        ],
      });
      const shared = await this.prisma.ejecucion.findFirst({
        where: { AND: [takesPart(viewerId), takesPart(targetId)] },
        select: { id: true },
      });
      return !!shared;
    });
    const urlOf = (e: { data: Record<string, unknown> }) => `/canal/${String(e.data.ejecucionId)}`;
    const titleOf = async (itemId: unknown) =>
      (await this.prisma.canalItem.findUnique({ where: { id: String(itemId) } }))?.title ?? "";
    registry.register({
      event: "canal.item_published",
      category: "canal",
      recipients: (e) => e.data.userIds as string[],
      render: async (e) => ({
        title: "Nueva publicación en el canal de tu protocolo",
        body: await titleOf(e.data.itemId),
        url: urlOf(e),
        data: { ejecucionId: e.data.ejecucionId, itemId: e.data.itemId },
      }),
    });
    registry.register({
      event: "canal.comment",
      category: "canal",
      recipients: (e) => e.data.userIds as string[],
      group: (e) => commentGroup(String(e.data.itemId)),
      render: async (e) => ({
        title: "Nuevos comentarios en una publicación",
        body: await titleOf(e.data.itemId),
        url: urlOf(e),
        data: { ejecucionId: e.data.ejecucionId, itemId: e.data.itemId },
      }),
    });
    registry.register({
      event: "canal.meeting_changed",
      category: "canal",
      recipients: (e) => e.data.userIds as string[],
      render: async (e) => ({
        title: "Cambió una reunión",
        body: await titleOf(e.data.itemId),
        url: urlOf(e),
        data: { ejecucionId: e.data.ejecucionId, itemId: e.data.itemId },
      }),
    });
    registry.register({
      event: "canal.meeting_due",
      category: "canal",
      recipients: (e) => e.data.userIds as string[],
      dedupe: (e) =>
        `canal.meeting_due:${String(e.data.itemId)}:${String(e.data.heldOn)}:${String(e.data.heldAt)}`,
      render: async (e) => ({
        title: "Mañana hay una reunión",
        body: await titleOf(e.data.itemId),
        url: urlOf(e),
        data: { ejecucionId: e.data.ejecucionId, itemId: e.data.itemId },
      }),
    });
    registry.register({
      event: "canal.submitted",
      category: "canal",
      recipients: (e) => e.data.userIds as string[],
      group: (e) => `canal-submission:${String(e.data.itemId)}`,
      render: async (e) => ({
        title: "Entrega recibida en una tarea",
        body: await titleOf(e.data.itemId),
        url: urlOf(e),
        data: { ejecucionId: e.data.ejecucionId, itemId: e.data.itemId },
      }),
    });
    registry.register({
      event: "canal.graded",
      category: "canal",
      recipients: (e) => e.data.userIds as string[],
      render: async (e) => ({
        title: "Tu tarea fue calificada",
        body: await titleOf(e.data.itemId),
        url: urlOf(e),
        data: { ejecucionId: e.data.ejecucionId, itemId: e.data.itemId },
      }),
    });
    registry.register({
      event: "canal.assignment_due",
      category: "canal",
      recipients: (e) => e.data.userIds as string[],
      dedupe: (e) => `canal.assignment_due:${String(e.data.itemId)}:${String(e.data.dueOn)}`,
      render: async (e) => ({
        title: "Mañana vence una tarea",
        body: await titleOf(e.data.itemId),
        url: urlOf(e),
        data: { ejecucionId: e.data.ejecucionId, itemId: e.data.itemId },
      }),
    });
    archivos.registerUsage(
      async (tx, id) =>
        (await tx.canalItemArchivo.count({ where: { archivoId: id } })) +
          (await tx.canalEntregaArchivo.count({ where: { archivoId: id } })) >
        0,
    );
    // Whoever sees a publication downloads its files.
    archivos.registerReader(async (userId, archivoId) => {
      // A hand-in is for the team and the author of the assignment.
      const hand = await this.prisma.canalEntregaArchivo.findUnique({
        where: { archivoId },
        include: { entrega: { include: { item: true } } },
      });
      if (hand) {
        const row = await this.access.load(hand.entrega.item.ejecucionId);
        return (
          !!row &&
          (hand.entrega.item.authorId === userId || this.access.rolesOf(row, userId).has("alumno"))
        );
      }
      const link = await this.prisma.canalItemArchivo.findUnique({
        where: { archivoId },
        include: { item: true },
      });
      const row = link && (await this.access.load(link.item.ejecucionId));
      return !!row && sees(this.access.rolesOf(row, userId), link.item, userId);
    });
  }

  // ---------------------------------------------------------------- reading

  async get(viewer: Viewer, ejecucionId: string): Promise<Canal> {
    const { row, roles, staff } = await this.access.resolve(
      viewer.userId,
      viewer.type === "PERSONAL_CATT",
      ejecucionId,
    );
    const everything = staff || roles.has("alumno");
    const items = await this.prisma.canalItem.findMany({
      where: {
        ejecucionId,
        ...(!everything && {
          OR: [
            { authorId: viewer.userId },
            { visibleRoles: { hasSome: [...roles].filter(isTt).map((r) => ROLE_TO_DB[r]) } },
          ],
        }),
      },
      orderBy: { id: "desc" },
      take: ITEMS_SHOWN,
      include: itemInclude,
    });
    const today = await this.clock.today();
    const view = await this.viewOf(row, roles, viewer.userId, today);
    const inChat = staff || roles.has("alumno") || roles.has("director");
    return {
      ejecucion: toEjecucionRef(row),
      protocolo: {
        id: row.protocolo.id,
        title: row.protocolo.title,
        publicId: row.protocolo.publicId,
      },
      roles: [...roles],
      canPublish: publisherRole(roles) !== null,
      canAssign: canAssign(roles),
      open: view.open,
      chatId: inChat ? await this.ensureChat(row, viewer.userId) : null,
      items: items.map((i) => toItem(i, view)),
    };
  }

  // ---------------------------------------------------------------- publications

  async publish(viewer: Viewer, ejecucionId: string, input: CreateCanalItemRequest) {
    const id = await this.transact(ejecucionId, async (tx) => {
      const { row, roles } = await this.writer(tx, viewer, ejecucionId);
      const authorRole = publisherRole(roles);
      if (!authorRole) throw fail("not_allowed", "No puedes publicar en este canal");
      if (input.kind === "assignment" && !canAssign(roles)) {
        throw fail("not_allowed", "Los alumnos no publican tareas");
      }
      if (input.kind === "meeting") this.assertInGroup(row, input.heldOn!);
      await this.checkFiles(tx, viewer.userId, input.archivoIds);
      const item = await tx.canalItem.create({
        data: {
          ejecucionId,
          kind: KIND_TO_DB[input.kind],
          authorId: viewer.userId,
          authorRole: ROLE_TO_DB[authorRole],
          title: input.title,
          body: input.body,
          // A meeting is seen by the roles it invites (the alumnos always see everything).
          visibleRoles:
            input.kind === "meeting"
              ? visibleFor(input.invitedRoles!)
              : [...new Set(input.visibleRoles)].map((r) => ROLE_TO_DB[r]),
          archivos: { create: input.archivoIds.map((archivoId) => ({ archivoId })) },
          ...(input.kind === "meeting" && {
            reunion: {
              create: {
                heldOn: toDbDate(input.heldOn!),
                heldAt: input.heldAt!,
                place: input.place ?? "",
                invitedRoles: invitedDb(input.invitedRoles!),
              },
            },
          }),
          ...(input.kind === "assignment" && {
            tarea: {
              create: {
                dueOn: input.dueOn ? toDbDate(input.dueOn) : null,
                maxPoints: input.rubric
                  ? input.rubric.reduce((sum, c) => sum + c.maxPoints, 0)
                  : (input.maxPoints ?? null),
                criterios: {
                  create: (input.rubric ?? []).map((c, position) => ({ ...c, position })),
                },
              },
            },
          }),
        },
      });
      await this.record(tx, viewer.userId, "canal.item_published", item.id, { ejecucionId });
      this.events.queue(tx, {
        type: "canal.item_published",
        recipients: [],
        actorId: viewer.userId,
        data: {
          ejecucionId,
          itemId: item.id,
          userIds: this.seeing(row, item).filter((u) => u !== viewer.userId),
        },
      });
      return item.id;
    });
    return this.itemOf(id, viewer.userId);
  }

  async update(viewer: Viewer, ejecucionId: string, itemId: string, patch: UpdateCanalItemRequest) {
    await this.transact(ejecucionId, async (tx) => {
      const { row, roles } = await this.writer(tx, viewer, ejecucionId);
      await this.ownItem(tx, viewer.userId, roles, ejecucionId, itemId);
      const { dueOn, heldOn, heldAt, place, invitedRoles, ...text } = patch;
      if (
        heldOn !== undefined ||
        heldAt !== undefined ||
        place !== undefined ||
        invitedRoles !== undefined
      ) {
        const reunion = await tx.canalReunion.findUnique({ where: { itemId } });
        if (!reunion) throw fail("not_meeting", "Solo las reuniones tienen día, hora o lugar");
        if (heldOn !== undefined) this.assertInGroup(row, heldOn);
        const moved =
          (heldOn !== undefined && heldOn !== fromDbDate(reunion.heldOn)) ||
          (heldAt !== undefined && heldAt !== reunion.heldAt) ||
          (place !== undefined && place !== reunion.place);
        await tx.canalReunion.update({
          where: { itemId },
          data: {
            ...(heldOn !== undefined && { heldOn: toDbDate(heldOn) }),
            ...(heldAt !== undefined && { heldAt }),
            ...(place !== undefined && { place }),
            ...(invitedRoles !== undefined && { invitedRoles: invitedDb(invitedRoles) }),
          },
        });
        let gained: string[] = [];
        if (invitedRoles !== undefined) {
          await tx.canalItem.update({
            where: { id: itemId },
            data: { visibleRoles: visibleFor(invitedRoles) },
          });
          const had = new Set(this.invitees(row, reunion.invitedRoles));
          gained = this.invitees(row, invitedDb(invitedRoles)).filter(
            (u) => !had.has(u) && u !== viewer.userId,
          );
          // People no longer invited lose their answer.
          await tx.canalAsistencia.deleteMany({
            where: {
              itemId,
              userId: {
                notIn: this.invitees(row, invitedDb(invitedRoles)),
              },
            },
          });
          if (gained.length > 0) {
            this.events.queue(tx, {
              type: "canal.item_published",
              recipients: [],
              actorId: viewer.userId,
              data: { ejecucionId, itemId, userIds: gained },
            });
          }
        }
        if (moved) {
          this.events.queue(tx, {
            type: "canal.meeting_changed",
            recipients: [],
            actorId: viewer.userId,
            data: {
              ejecucionId,
              itemId,
              userIds: this.invitees(
                row,
                invitedRoles ? invitedDb(invitedRoles) : reunion.invitedRoles,
              ).filter((u) => u !== viewer.userId && !gained.includes(u)),
            },
          });
        }
      }
      if (dueOn !== undefined) {
        const tarea = await tx.canalTarea.findUnique({ where: { itemId } });
        if (!tarea) throw fail("not_assignment", "Solo las tareas tienen fecha de entrega");
        await tx.canalTarea.update({
          where: { itemId },
          data: { dueOn: dueOn ? toDbDate(dueOn) : null },
        });
      }
      await tx.canalItem.update({ where: { id: itemId }, data: { ...text, editedAt: new Date() } });
      await this.record(tx, viewer.userId, "canal.item_updated", itemId, { ejecucionId });
    });
    return this.itemOf(itemId, viewer.userId);
  }

  /** Changing who sees it is allowed at any time; the people who gain it are told. */
  async setVisibility(
    viewer: Viewer,
    ejecucionId: string,
    itemId: string,
    audience: Exclude<CanalRole, "alumno">[],
  ) {
    await this.transact(ejecucionId, async (tx) => {
      const { row, roles } = await this.access.resolve(viewer.userId, false, ejecucionId, tx);
      const before = await this.ownItem(tx, viewer.userId, roles, ejecucionId, itemId);
      if (before.kind === "MEETING") {
        throw fail("use_invitation", "En una reunión se cambia a los invitados");
      }
      const visibleRoles = [...new Set(audience)].map((r) => ROLE_TO_DB[r]);
      const after = await tx.canalItem.update({ where: { id: itemId }, data: { visibleRoles } });
      const had = new Set(this.seeing(row, before));
      const gained = this.seeing(row, after).filter((u) => !had.has(u) && u !== viewer.userId);
      await this.record(tx, viewer.userId, "canal.visibility_set", itemId, {
        ejecucionId,
        roles: audience,
      });
      if (gained.length > 0) {
        this.events.queue(tx, {
          type: "canal.item_published",
          recipients: [],
          actorId: viewer.userId,
          data: { ejecucionId, itemId, userIds: gained },
        });
      }
    });
    return this.itemOf(itemId, viewer.userId);
  }

  async remove(viewer: Viewer, ejecucionId: string, itemId: string) {
    const keys = await this.transact(ejecucionId, async (tx) => {
      const { roles } = await this.writer(tx, viewer, ejecucionId);
      await this.ownItem(tx, viewer.userId, roles, ejecucionId, itemId);
      const files = [
        ...(await tx.canalItemArchivo.findMany({ where: { itemId } })),
        ...(await tx.canalEntregaArchivo.findMany({ where: { itemId } })),
      ];
      await tx.canalItem.delete({ where: { id: itemId } });
      const keys: (string | null)[] = [];
      for (const f of files) keys.push(await this.archivos.discard(tx, f.archivoId));
      await this.record(tx, viewer.userId, "canal.item_deleted", itemId, { ejecucionId });
      return keys;
    });
    await this.archivos.purge(keys);
  }

  // ---------------------------------------------------------------- assignments

  /**
   * The team's hand-in: any alumno of the group member's protocolo hands in (or replaces it) while
   * the channel is open and until the assignment has a grade. Late work is accepted and marked.
   */
  async submit(viewer: Viewer, ejecucionId: string, itemId: string, input: SubmitRequest) {
    const keys = await this.transact(ejecucionId, async (tx) => {
      const { roles } = await this.writer(tx, viewer, ejecucionId);
      if (!roles.has("alumno")) throw fail("not_allowed", "Solo los alumnos entregan");
      const item = await this.lockedItem(tx, ejecucionId, itemId);
      if (!(await tx.canalTarea.findUnique({ where: { itemId } }))) {
        throw fail("not_assignment", "La publicación no es una tarea");
      }
      if ((await tx.canalCalificacion.count({ where: { itemId } })) > 0) {
        throw fail("already_graded", "La tarea ya fue calificada");
      }
      const old = await tx.canalEntregaArchivo.findMany({ where: { itemId } });
      await tx.canalEntrega.deleteMany({ where: { itemId } });
      const keys: (string | null)[] = [];
      for (const f of old) keys.push(await this.archivos.discard(tx, f.archivoId));
      await this.checkFiles(tx, viewer.userId, input.archivoIds);
      const now = new Date();
      await tx.canalEntrega.create({
        data: {
          itemId,
          submittedById: viewer.userId,
          text: input.text,
          submittedAt: now,
          submittedOn: toDbDate(await this.clock.today()),
          archivos: { create: input.archivoIds.map((archivoId) => ({ archivoId })) },
        },
      });
      await this.record(tx, viewer.userId, "canal.submitted", itemId, { ejecucionId });
      this.events.queue(tx, {
        type: "canal.submitted",
        recipients: [],
        actorId: viewer.userId,
        data: {
          ejecucionId,
          itemId,
          userIds: item.authorId === viewer.userId ? [] : [item.authorId],
        },
      });
      return keys;
    });
    await this.archivos.purge(keys);
    return this.itemOf(itemId, viewer.userId);
  }

  /**
   * The author grades each alumno in whole points: without a rubric up to the assignment's
   * maximum, with one a score per criterion (never above the criterion's). Grades can be corrected
   * by the author while the channel is open (the stage runs and today is inside the group's dates);
   * the alumnos concerned are told when theirs changes.
   */
  async grade(viewer: Viewer, ejecucionId: string, itemId: string, input: GradeRequest) {
    await this.transact(ejecucionId, async (tx) => {
      const { row, roles } = await this.access.resolve(viewer.userId, false, ejecucionId, tx);
      if (!isOpen(row, await this.clock.today())) {
        throw fail("channel_closed", "El canal está en modo de solo lectura");
      }
      await this.ownItem(tx, viewer.userId, roles, ejecucionId, itemId);
      const tarea = await tx.canalTarea.findUnique({
        where: { itemId },
        include: { criterios: true },
      });
      if (!tarea) throw fail("not_assignment", "La publicación no es una tarea");
      const team = new Set(row.intentos.map((i) => i.alumnoId));
      const seen = new Set<string>();
      const changed: string[] = [];
      for (const g of input.grades) {
        if (!team.has(g.alumnoId) || seen.has(g.alumnoId)) {
          throw fail("grade_invalid", "El alumno no está en el equipo");
        }
        seen.add(g.alumnoId);
        let points: number;
        let scores: { criterioId: string; points: number }[] = [];
        if (tarea.criterios.length > 0) {
          const given = g.scores ?? [];
          const ids = new Set(given.map((s) => s.criterionId));
          if (
            given.length !== tarea.criterios.length ||
            ids.size !== given.length ||
            !tarea.criterios.every((c) => ids.has(c.id)) ||
            g.points !== undefined
          ) {
            throw fail("grade_invalid", "Falta calificar algún criterio de la rúbrica");
          }
          scores = given.map((s) => ({ criterioId: s.criterionId, points: s.points }));
          if (
            scores.some(
              (s) => s.points > tarea.criterios.find((c) => c.id === s.criterioId)!.maxPoints,
            )
          ) {
            throw fail("grade_invalid", "Un criterio supera su máximo");
          }
          points = scores.reduce((sum, s) => sum + s.points, 0);
        } else {
          if (g.points === undefined || g.scores) {
            throw fail("grade_invalid", "Falta la calificación");
          }
          points = g.points;
        }
        if (points > (tarea.maxPoints ?? 0)) {
          throw fail("grade_invalid", "La calificación supera el máximo de la tarea");
        }
        const before = await tx.canalCalificacion.findUnique({
          where: { itemId_alumnoId: { itemId, alumnoId: g.alumnoId } },
        });
        await tx.canalCalificacion.deleteMany({ where: { itemId, alumnoId: g.alumnoId } });
        await tx.canalCalificacion.create({
          data: {
            itemId,
            alumnoId: g.alumnoId,
            points,
            comment: g.comment,
            gradedById: viewer.userId,
            ...(before && { gradedAt: before.gradedAt }),
            criterios: { create: scores },
          },
        });
        if (!before || before.points !== points || before.comment !== g.comment) {
          changed.push(g.alumnoId);
        }
      }
      await this.record(tx, viewer.userId, "canal.graded", itemId, {
        ejecucionId,
        alumnos: [...seen],
      });
      if (changed.length > 0) {
        this.events.queue(tx, {
          type: "canal.graded",
          recipients: [],
          actorId: viewer.userId,
          data: { ejecucionId, itemId, userIds: changed.filter((u) => u !== viewer.userId) },
        });
      }
    });
    return this.itemOf(itemId, viewer.userId);
  }

  // ---------------------------------------------------------------- meetings

  /**
   * The author records attendance of the alumnos and directores who see the meeting, from the
   * day it is held and while the stage runs. It can be corrected.
   */
  async markAttendance(
    viewer: Viewer,
    ejecucionId: string,
    itemId: string,
    input: MarkAttendanceRequest,
  ) {
    await this.transact(ejecucionId, async (tx) => {
      const { row, roles } = await this.access.resolve(viewer.userId, false, ejecucionId, tx);
      await this.ownItem(tx, viewer.userId, roles, ejecucionId, itemId);
      const reunion = await tx.canalReunion.findUnique({ where: { itemId } });
      if (!reunion) throw fail("not_meeting", "La publicación no es una reunión");
      if (row.state !== "IN_PROGRESS") throw fail("channel_closed", "La etapa ya no está en curso");
      if (fromDbDate(reunion.heldOn) > (await this.clock.today())) {
        throw fail("meeting_not_held", "La reunión todavía no ocurre");
      }
      const attendees = new Set(this.invitees(row, reunion.invitedRoles));
      const seen = new Set<string>();
      for (const m of input.marks) {
        if (!attendees.has(m.userId) || seen.has(m.userId)) {
          throw fail("attendance_invalid", "Esa persona no asiste a la reunión");
        }
        seen.add(m.userId);
        const status = m.status.toUpperCase() as "PRESENT" | "ABSENT" | "EXCUSED";
        await tx.canalAsistencia.upsert({
          where: { itemId_userId: { itemId, userId: m.userId } },
          create: { itemId, userId: m.userId, status },
          update: { status, markedAt: new Date() },
        });
      }
      await this.record(tx, viewer.userId, "canal.attendance_marked", itemId, {
        ejecucionId,
        people: [...seen],
      });
    });
    return this.itemOf(itemId, viewer.userId);
  }

  /** Every channel (of a published group) the person is part of, the running ones first. */
  async mine(userId: string): Promise<MyCanales> {
    const rows = await this.prisma.ejecucion.findMany({
      where: {
        grupo: { state: "PUBLISHED" },
        OR: [
          { intentos: { some: { alumnoId: userId } } },
          { seguimientoId: userId },
          { grupo: { titularId: userId } },
          {
            protocolo: {
              directores: { some: { OR: [{ profesorId: userId }, { externoId: userId }] } },
            },
          },
          { protocolo: { slots: { some: { sinodalId: userId } } } },
        ],
      },
      orderBy: { startedAt: "desc" },
      include: accessInclude,
    });
    const order = { IN_PROGRESS: 0, ASSIGNED: 1, FINALIZED: 2 } as const;
    rows.sort((a, b) => order[a.state] - order[b.state]);
    return {
      items: rows.map((row) => ({
        id: row.id,
        stage: row.stage.toLowerCase() as MyCanales["items"][number]["stage"],
        state: row.state.toLowerCase() as MyCanales["items"][number]["state"],
        grupo: {
          code: row.grupo.code,
          startsOn: fromDbDate(row.grupo.startsOn),
          endsOn: fromDbDate(row.grupo.endsOn),
        },
        protocolo: {
          id: row.protocolo.id,
          title: row.protocolo.title,
          publicId: row.protocolo.publicId,
        },
        roles: [...this.access.rolesOf(row, userId)],
      })),
    };
  }

  /** An invitee says whether they will attend, until the day of the meeting (inclusive). */
  async rsvp(viewer: Viewer, ejecucionId: string, itemId: string, input: RsvpRequest) {
    await this.transact(ejecucionId, async (tx) => {
      const { row, roles } = await this.writer(tx, viewer, ejecucionId);
      await this.visibleItem(tx, viewer.userId, roles, ejecucionId, itemId);
      const reunion = await tx.canalReunion.findUnique({ where: { itemId } });
      if (!reunion) throw fail("not_meeting", "La publicación no es una reunión");
      if (!this.invitees(row, reunion.invitedRoles).includes(viewer.userId)) {
        throw fail("not_allowed", "No estás invitado a esta reunión");
      }
      if (fromDbDate(reunion.heldOn) < (await this.clock.today())) {
        throw fail("meeting_held", "La reunión ya pasó");
      }
      await tx.canalAsistencia.upsert({
        where: { itemId_userId: { itemId, userId: viewer.userId } },
        create: { itemId, userId: viewer.userId, willAttend: input.willAttend },
        update: { willAttend: input.willAttend },
      });
      await this.record(tx, viewer.userId, "canal.rsvp", itemId, {
        ejecucionId,
        willAttend: input.willAttend,
      });
    });
    return this.itemOf(itemId, viewer.userId);
  }

  /** The people holding one of the invited roles. */
  private invitees(row: ChannelRow, invited: TtRole[]) {
    return [...this.access.participants(row)]
      .filter(([, roles]) => isInvited(roles, invited))
      .map(([id]) => id);
  }

  /** The meetings coming up (from today) of every channel the person is in and may see. */
  async agenda(userId: string): Promise<Agenda> {
    const today = await this.clock.today();
    const rows = await this.prisma.canalReunion.findMany({
      where: {
        heldOn: { gte: toDbDate(today) },
        item: {
          ejecucion: {
            state: "IN_PROGRESS",
            OR: [
              { intentos: { some: { alumnoId: userId } } },
              { seguimientoId: userId },
              { grupo: { titularId: userId } },
              {
                protocolo: {
                  directores: { some: { OR: [{ profesorId: userId }, { externoId: userId }] } },
                },
              },
              { protocolo: { slots: { some: { sinodalId: userId } } } },
            ],
          },
        },
      },
      orderBy: [{ heldOn: "asc" }, { heldAt: "asc" }],
      take: 100,
      include: { item: true },
    });
    const items: Agenda["items"] = [];
    const channels = new Map<string, Awaited<ReturnType<CanalAccess["load"]>>>();
    for (const r of rows) {
      const id = r.item.ejecucionId;
      if (!channels.has(id)) channels.set(id, await this.access.load(id));
      const row = channels.get(id);
      if (!row) continue;
      const mine = this.access.rolesOf(row, userId);
      if (!(r.item.authorId === userId || isInvited(mine, r.invitedRoles))) continue;
      items.push({
        ejecucionId: id,
        itemId: r.itemId,
        title: r.item.title,
        heldOn: fromDbDate(r.heldOn),
        heldAt: r.heldAt,
        place: r.place,
        protocolo: {
          id: row.protocolo.id,
          title: row.protocolo.title,
          publicId: row.protocolo.publicId,
        },
        group: row.grupo.code,
      });
    }
    return { items };
  }

  /** A meeting is held inside the group's dates. */
  private assertInGroup(row: ChannelRow, day: string) {
    if (day < fromDbDate(row.grupo.startsOn) || day > fromDbDate(row.grupo.endsOn)) {
      throw fail("date_outside_group", "La fecha está fuera de las fechas del grupo");
    }
  }

  // ---------------------------------------------------------------- comments

  async comment(viewer: Viewer, ejecucionId: string, itemId: string, body: string) {
    const id = await this.transact(ejecucionId, async (tx) => {
      const { row, roles } = await this.writer(tx, viewer, ejecucionId);
      const item = await this.visibleItem(tx, viewer.userId, roles, ejecucionId, itemId);
      const c = await tx.canalComentario.create({
        data: { itemId, authorId: viewer.userId, body },
      });
      await this.record(tx, viewer.userId, "canal.comment_added", c.id, { ejecucionId, itemId });
      // The author of the publication and whoever commented before, if they still see it.
      const before = await tx.canalComentario.findMany({
        where: { itemId, deletedAt: null },
        select: { authorId: true },
      });
      const interested = new Set([item.authorId, ...before.map((b) => b.authorId)]);
      const seen = new Set(this.seeing(row, item));
      this.events.queue(tx, {
        type: "canal.comment",
        recipients: [],
        actorId: viewer.userId,
        data: {
          ejecucionId,
          itemId,
          commentId: c.id,
          userIds: [...interested].filter((u) => seen.has(u) && u !== viewer.userId),
        },
      });
      return c.id;
    });
    return this.commentOf(id, viewer.userId);
  }

  async editComment(viewer: Viewer, ejecucionId: string, commentId: string, body: string) {
    await this.transact(ejecucionId, async (tx) => {
      const { roles } = await this.writer(tx, viewer, ejecucionId);
      await this.ownComment(tx, viewer.userId, roles, ejecucionId, commentId);
      await tx.canalComentario.update({
        where: { id: commentId },
        data: { body, editedAt: new Date() },
      });
      await this.record(tx, viewer.userId, "canal.comment_edited", commentId, { ejecucionId });
    });
    return this.commentOf(commentId, viewer.userId);
  }

  /** Blanks the text and leaves a tombstone. */
  async removeComment(viewer: Viewer, ejecucionId: string, commentId: string) {
    await this.transact(ejecucionId, async (tx) => {
      const { roles } = await this.writer(tx, viewer, ejecucionId);
      await this.ownComment(tx, viewer.userId, roles, ejecucionId, commentId);
      await tx.canalComentario.update({
        where: { id: commentId },
        data: { body: "", deletedAt: new Date() },
      });
      await this.record(tx, viewer.userId, "canal.comment_deleted", commentId, { ejecucionId });
    });
    return this.commentOf(commentId, viewer.userId);
  }

  // ---------------------------------------------------------------- internals

  /** A transaction whose events go out after it commits; then the open pages are told to reload. */
  private async transact<T>(ejecucionId: string, fn: (tx: Prisma.TransactionClient) => Promise<T>) {
    const result = await this.events.transaction(this.prisma, fn);
    await this.changed(ejecucionId);
    return result;
  }

  /** Tells the people of the channel (their open tabs) that something in it changed. */
  private async changed(ejecucionId: string) {
    try {
      const row = await this.access.load(ejecucionId);
      if (!row) return;
      this.events.emit({
        type: "data.changed",
        recipients: [...this.access.participants(row).keys(), ...(await staffIds(this.prisma))],
        data: { topics: [`canal:${ejecucionId}`, "canales", "agenda"] },
      });
    } catch {
      // A page that does not refresh is not worth failing the request.
    }
  }

  /** Who sees this publication: the alumnos, the audience, and its author. */
  private seeing(row: ChannelRow, item: { authorId: string; visibleRoles: TtRole[] }) {
    return [...this.access.participants(row)]
      .filter(([userId, roles]) => sees(roles, item, userId))
      .map(([userId]) => userId);
  }

  /** The channel for a participant (never personal) while it is open for writing. */
  private async writer(tx: Prisma.TransactionClient, viewer: Viewer, ejecucionId: string) {
    const found = await this.access.resolve(
      viewer.userId,
      viewer.type === "PERSONAL_CATT",
      ejecucionId,
      tx,
    );
    if (found.roles.size === 0) throw fail("not_allowed", "Solo lectura");
    if (!isOpen(found.row, await this.clock.today())) {
      throw fail("channel_closed", "El canal está en modo de solo lectura");
    }
    return found;
  }

  private async lockedItem(tx: Prisma.TransactionClient, ejecucionId: string, itemId: string) {
    await tx.$queryRaw`SELECT id FROM canal_items WHERE id = ${itemId}::uuid FOR UPDATE`;
    const item = await tx.canalItem.findFirst({ where: { id: itemId, ejecucionId } });
    if (!item) throw fail("not_found", "La publicación no existe");
    return item;
  }

  private async ownItem(
    tx: Prisma.TransactionClient,
    userId: string,
    roles: Set<CanalRole>,
    ejecucionId: string,
    itemId: string,
  ) {
    const item = await this.lockedItem(tx, ejecucionId, itemId);
    // What you cannot see does not exist for you.
    if (!sees(roles, item, userId)) throw fail("not_found", "La publicación no existe");
    if (item.authorId !== userId) throw fail("not_author", "Solo quien la publicó puede cambiarla");
    return item;
  }

  private async visibleItem(
    tx: Prisma.TransactionClient,
    userId: string,
    roles: Set<CanalRole>,
    ejecucionId: string,
    itemId: string,
  ) {
    const item = await tx.canalItem.findFirst({ where: { id: itemId, ejecucionId } });
    if (!item || !sees(roles, item, userId)) throw fail("not_found", "La publicación no existe");
    return item;
  }

  private async ownComment(
    tx: Prisma.TransactionClient,
    userId: string,
    roles: Set<CanalRole>,
    ejecucionId: string,
    commentId: string,
  ) {
    const c = await tx.canalComentario.findFirst({
      where: { id: commentId, item: { ejecucionId } },
      include: { item: true },
    });
    if (!c || !sees(roles, c.item, userId)) throw fail("not_found", "El comentario no existe");
    if (c.authorId !== userId) throw fail("not_author", "Solo quien lo escribió puede cambiarlo");
    if (c.deletedAt) throw fail("comment_deleted", "El comentario fue eliminado");
    return c;
  }

  /** Files the author uploaded and nothing else uses yet. */
  private async checkFiles(tx: Prisma.TransactionClient, userId: string, ids: string[]) {
    if (new Set(ids).size !== ids.length || ids.length > MAX_CANAL_ATTACHMENTS) {
      throw fail("archivo_invalid", "Archivos no válidos");
    }
    for (const id of ids) {
      const archivo = await tx.archivo.findUnique({ where: { id } });
      if (!archivo || archivo.uploadedById !== userId || (await this.archivos.isUsed(tx, id))) {
        throw fail("archivo_invalid", "El archivo no es válido");
      }
    }
  }

  private async itemOf(id: string, userId: string) {
    const item = await this.prisma.canalItem.findUniqueOrThrow({
      where: { id },
      include: itemInclude,
    });
    const row = (await this.access.load(item.ejecucionId))!;
    const view = await this.viewOf(row, this.access.rolesOf(row, userId), userId);
    return toItem(item, view);
  }

  /** What the viewer needs to read assignments: roles, whether it is open, the team's names. */
  private async viewOf(
    row: ChannelRow,
    roles: Set<CanalRole>,
    userId: string,
    today?: string,
  ): Promise<ViewContext> {
    const everyone = this.access.participants(row);
    const users = await this.prisma.user.findMany({
      where: { id: { in: [...everyone.keys()] } },
      select: { id: true, ...personSelect },
    });
    const names = new Map(users.map((u) => [u.id, person(u.id, u)]));
    const day = today ?? (await this.clock.today());
    return {
      userId,
      roles,
      row,
      open: isOpen(row, day),
      today: day,
      team: new Map(
        row.intentos.flatMap((i) =>
          names.has(i.alumnoId) ? [[i.alumnoId, names.get(i.alumnoId)!] as const] : [],
        ),
      ),
      people: new Map(
        [...everyone].flatMap(([id, r]) =>
          names.has(id) ? [[id, { roles: r, person: names.get(id)! }] as const] : [],
        ),
      ),
    };
  }

  private async commentOf(id: string, userId: string) {
    return toCommentView(
      await this.prisma.canalComentario.findUniqueOrThrow({
        where: { id },
        include: { author: { select: personSelect } },
      }),
      userId,
    );
  }

  /**
   * The conversation of the alumnos and directores, opened the first time someone asks once the
   * stage runs (nobody could write before). `null` while it does not exist.
   */
  private async ensureChat(row: ChannelRow, userId: string): Promise<string | null> {
    const origin = { type: "ejecucion", id: row.id };
    const existing = (await this.messaging.idsByOrigin(origin.type, [origin.id])).get(origin.id);
    if (existing || row.state !== "IN_PROGRESS") return existing ?? null;
    const members = [...this.access.participants(row)]
      .filter(([, roles]) => roles.has("alumno") || roles.has("director"))
      .map(([id]) => id);
    try {
      const id = await this.prisma.$transaction((tx) =>
        this.messaging.openChannel(tx, origin, members, userId),
      );
      await this.messaging.announce([id], []);
      return id;
    } catch (error) {
      // Two people asked at once: the other one opened it.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        return (await this.messaging.idsByOrigin(origin.type, [origin.id])).get(origin.id) ?? null;
      }
      throw error;
    }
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
      entityType: action.startsWith("canal.comment") ? "canal_comment" : "canal_item",
      entityId,
      metadata,
    });
  }
}

const invitedDb = (roles: CanalRole[]) => [...new Set(roles)].map((r) => ROLE_TO_DB[r]);
/** The audience a meeting needs so that its invitees see it. */
const visibleFor = (roles: CanalRole[]) => invitedDb(roles.filter((r) => r !== "alumno"));

const isTt = (r: CanalRole) => r !== "alumno";

/** Assignments are for those who teach or direct, not for the alumnos. */
const canAssign = (roles: Set<CanalRole>) => PUBLISH_AS.some((r) => r !== "alumno" && roles.has(r));

/** The role someone publishes as, or null when they may not publish. */
function publisherRole(roles: Set<CanalRole>) {
  return PUBLISH_AS.find((r) => roles.has(r)) ?? null;
}

/** Writing is possible while the stage runs and today is inside the group's dates. */
function isOpen(row: ChannelRow, today: string) {
  return (
    row.state === "IN_PROGRESS" &&
    fromDbDate(row.grupo.startsOn) <= today &&
    today <= fromDbDate(row.grupo.endsOn)
  );
}
