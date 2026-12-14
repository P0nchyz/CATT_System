import { Injectable } from "@nestjs/common";
import type {
  GrupoDetail,
  PendingPlacement,
  PlaceProtocoloRequest,
  UpdateEjecucionRequest,
} from "@CATT_System/contracts";
import { Prisma, type TtStage } from "../../generated/prisma/client.js";
import { PrismaService } from "../../prisma/prisma.service.js";
import { AuditService } from "../../shared/audit/index.js";
import {
  ProtocoloError,
  ProtocoloService,
  lockProtocolo,
  protocoloTrack,
  tracksOf,
} from "../protocolo/index.js";
import { GrupoService, lockGrupo } from "./grupo.service.js";
import {
  assertPeople,
  assertPeriod,
  assertProfesor,
  nextStageOf,
  STAGE_LABEL,
  userSelect,
} from "./placement.js";
import { fail } from "./seguimiento.errors.js";

/**
 * Placing protocolos in groups. A protocolo waiting to start (`AWAITING_START`) is placed by
 * personal in a group of the stage it needs, with a profesor de seguimiento: it becomes
 * `GROUP_ASSIGNED`, or starts at once (`TT_I`, `TT_II`, `TT_R`) if the group is already published.
 * Until it starts it can be taken out again; until it is finalized it can be moved to another
 * group of the same stage or get another seguimiento.
 * Locks are always taken group first, then protocolo, so placing and publishing do not deadlock.
 */
@Injectable()
export class EjecucionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly protocolos: ProtocoloService,
    private readonly grupos: GrupoService,
  ) {}

  /** Protocolos waiting for a group, with the stage each one needs. */
  async pending(): Promise<PendingPlacement> {
    const rows = await this.prisma.protocolo.findMany({
      where: { state: "AWAITING_START" },
      orderBy: { updatedAt: "asc" },
      include: {
        miembros: { include: { alumno: { include: { user: { select: userSelect } } } } },
        ejecuciones: true,
      },
    });
    const tracks = await tracksOf(
      this.prisma,
      rows.flatMap((p) => p.miembros.map((m) => m.alumnoId)),
    );
    return {
      items: rows.flatMap((p) => {
        const track = protocoloTrack(p, tracks);
        const next = nextStageOf(p.ejecuciones, track);
        if (!next) return [];
        return [
          {
            id: p.id,
            title: p.title,
            publicId: p.publicId,
            track: track.toLowerCase() as "normal" | "recovery",
            nextStage: next.toLowerCase() as "tt_i" | "tt_ii" | "tt_r",
            miembros: p.miembros
              .filter((m) => m.endedAt === null)
              .map((m) => ({
                userId: m.alumnoId,
                numeroBoleta: m.alumno.numeroBoleta,
                name: m.alumno.user.name,
                lastName: m.alumno.user.lastName,
                secondLastName: m.alumno.user.secondLastName,
                avatarId: null,
              })),
          },
        ];
      }),
    };
  }

  /** Places a protocolo in a group. */
  async place(
    actorId: string,
    grupoId: string,
    input: PlaceProtocoloRequest,
  ): Promise<GrupoDetail> {
    await this.protocolos.transact(async (tx) => {
      const g = await lockGrupo(tx, grupoId);
      const stub = await lockProtocolo(tx, input.protocoloId).catch((error: unknown) => {
        if (error instanceof ProtocoloError) {
          throw fail("protocolo_not_found", "El protocolo no existe");
        }
        throw error;
      });
      if (stub.state !== "AWAITING_START") {
        throw fail("not_awaiting_start", "El protocolo no está esperando un grupo");
      }
      const p = await tx.protocolo.findUniqueOrThrow({
        where: { id: stub.id },
        include: {
          periodo: true,
          miembros: true,
          ejecuciones: { include: { grupo: { include: { periodo: true } } } },
        },
      });
      const active = p.miembros.filter((m) => m.endedAt === null);
      const tracks = await tracksOf(
        tx,
        active.map((m) => m.alumnoId),
      );
      if (new Set(active.map((m) => tracks.get(m.alumnoId))).size > 1) {
        throw new ProtocoloError("track_mismatch", "Los integrantes no están en la misma vía");
      }
      const next = nextStageOf(p.ejecuciones, protocoloTrack(p, tracks));
      if (next !== g.stage) {
        throw fail(
          "wrong_stage",
          next
            ? `Este protocolo necesita un grupo de ${STAGE_LABEL[next]}`
            : "Este protocolo ya no necesita otro grupo",
        );
      }
      const gp = await tx.periodo.findUniqueOrThrow({ where: { id: g.periodoId } });
      assertPeriod(gp.startsOn, p, p.ejecuciones);
      await assertProfesor(tx, input.seguimientoId);
      await assertPeople(tx, p.id, g.titularId, input.seguimientoId);

      const started = g.state === "PUBLISHED";
      const to: TtStage | "GROUP_ASSIGNED" = started ? g.stage : "GROUP_ASSIGNED";
      const e = await tx.ejecucion.create({
        data: {
          grupoId,
          protocoloId: p.id,
          stage: g.stage,
          seguimientoId: input.seguimientoId,
          state: started ? "IN_PROGRESS" : "ASSIGNED",
          startedAt: started ? new Date() : null,
          intentos: { create: active.map((m) => ({ alumnoId: m.alumnoId })) },
        },
      });
      await tx.protocolo.update({ where: { id: p.id }, data: { state: to } });
      await this.protocolos.event(
        tx,
        p.id,
        actorId,
        started ? "stage_started" : "group_assigned",
        "AWAITING_START",
        to,
        null,
        this.eventData(e.id, g, input.seguimientoId),
      );
      await this.record(tx, actorId, "ejecucion.placed", e.id, {
        protocoloId: p.id,
        grupoId,
        seguimientoId: input.seguimientoId,
      });
    });
    return this.grupos.get(grupoId);
  }

  /** Moves the protocolo to another group of the same stage and/or changes its seguimiento. */
  async update(actorId: string, id: string, patch: UpdateEjecucionRequest): Promise<GrupoDetail> {
    const groupId = await this.protocolos.transact(async (tx) => {
      const found = await tx.ejecucion.findUnique({ where: { id } });
      if (!found) throw fail("not_found", "El protocolo no está asignado");
      const oldId = found.grupoId;
      const newId = patch.grupoId ?? oldId;
      for (const gid of [...new Set([oldId, newId])].sort()) await lockGrupo(tx, gid);
      await lockProtocolo(tx, found.protocoloId);
      const e = await tx.ejecucion.findUniqueOrThrow({
        where: { id },
        include: { grupo: true },
      });
      if (e.state === "FINALIZED") throw fail("finalized", "La etapa ya terminó");
      const g =
        newId === oldId ? e.grupo : await tx.grupo.findUniqueOrThrow({ where: { id: newId } });
      const seguimientoId = patch.seguimientoId ?? e.seguimientoId;

      if (g.id !== e.grupoId) {
        if (g.stage !== e.stage) {
          throw fail("wrong_stage", `El grupo debe ser de ${STAGE_LABEL[e.stage]}`);
        }
        if (e.state === "IN_PROGRESS" && g.state !== "PUBLISHED") {
          throw fail("group_not_published", "Una etapa en curso solo pasa a un grupo publicado");
        }
        const p = await tx.protocolo.findUniqueOrThrow({
          where: { id: e.protocoloId },
          include: {
            periodo: true,
            ejecuciones: { include: { grupo: { include: { periodo: true } } } },
          },
        });
        const gp = await tx.periodo.findUniqueOrThrow({ where: { id: g.periodoId } });
        assertPeriod(
          gp.startsOn,
          p,
          p.ejecuciones.filter((x) => x.id !== e.id),
        );
      }
      if (patch.seguimientoId && patch.seguimientoId !== e.seguimientoId) {
        await assertProfesor(tx, patch.seguimientoId);
      }
      if (g.id !== e.grupoId || seguimientoId !== e.seguimientoId) {
        await assertPeople(tx, e.protocoloId, g.titularId, seguimientoId);
      }

      const starts = e.state === "ASSIGNED" && g.state === "PUBLISHED";
      await tx.ejecucion.update({
        where: { id },
        data: {
          grupoId: g.id,
          seguimientoId,
          ...(starts && { state: "IN_PROGRESS" as const, startedAt: new Date() }),
        },
      });
      const data = this.eventData(id, g, seguimientoId);
      if (starts) {
        await tx.protocolo.update({ where: { id: e.protocoloId }, data: { state: e.stage } });
        await this.protocolos.event(
          tx,
          e.protocoloId,
          actorId,
          "stage_started",
          "GROUP_ASSIGNED",
          e.stage,
          null,
          data,
        );
      } else if (g.id !== e.grupoId) {
        await this.protocolos.event(
          tx,
          e.protocoloId,
          actorId,
          "group_changed",
          null,
          null,
          null,
          data,
        );
      }
      if (seguimientoId !== e.seguimientoId) {
        // The new one is told by the group events when the group changed too.
        if (g.id === e.grupoId) {
          this.protocolos.notify(tx, e.protocoloId, actorId, "seguimiento_named", {
            profesorId: seguimientoId,
            code: g.code,
          });
        }
        this.protocolos.notify(tx, e.protocoloId, actorId, "seguimiento_removed", {
          profesorId: e.seguimientoId,
          code: e.grupo.code,
        });
      }
      await this.record(tx, actorId, "ejecucion.updated", id, {
        fields: Object.keys(patch),
        grupoId: g.id,
        seguimientoId,
      });
      return g.id;
    });
    return this.grupos.get(groupId);
  }

  /** Takes a protocolo out of a group that has not started it yet. */
  async remove(actorId: string, id: string): Promise<GrupoDetail> {
    const groupId = await this.protocolos.transact(async (tx) => {
      const found = await tx.ejecucion.findUnique({ where: { id } });
      if (!found) throw fail("not_found", "El protocolo no está asignado");
      await lockGrupo(tx, found.grupoId);
      await lockProtocolo(tx, found.protocoloId);
      const e = await tx.ejecucion.findUniqueOrThrow({ where: { id }, include: { grupo: true } });
      if (e.state !== "ASSIGNED") {
        throw fail("ejecucion_started", "La etapa ya comenzó: no se puede quitar el protocolo");
      }
      await tx.ejecucion.delete({ where: { id } });
      await tx.protocolo.update({
        where: { id: e.protocoloId },
        data: { state: "AWAITING_START" },
      });
      await this.protocolos.event(
        tx,
        e.protocoloId,
        actorId,
        "group_removed",
        "GROUP_ASSIGNED",
        "AWAITING_START",
        null,
        this.eventData(id, e.grupo, e.seguimientoId),
      );
      await this.record(tx, actorId, "ejecucion.removed", id, {
        protocoloId: e.protocoloId,
        grupoId: e.grupoId,
      });
      return e.grupoId;
    });
    return this.grupos.get(groupId);
  }

  /** What the notifications of an execution event need (ids and labels, nothing private). */
  private eventData(
    ejecucionId: string,
    g: { code: string; stage: TtStage; titularId: string },
    seguimientoId: string,
  ) {
    return {
      ejecucionId,
      code: g.code,
      stage: STAGE_LABEL[g.stage],
      seguimientoId,
      titularId: g.titularId,
    };
  }

  private record(
    tx: Prisma.TransactionClient,
    actorId: string,
    action: string,
    entityId: string,
    metadata: Record<string, string | string[]>,
  ) {
    return this.audit.record(tx, { actorId, action, entityType: "ejecucion", entityId, metadata });
  }
}
