import { Injectable } from "@nestjs/common";
import {
  periodoLabel,
  type GrupoDetail,
  type GrupoInput,
  type GrupoList,
  type GrupoSummary,
  type MyGrupos,
  type ProfesorOptions,
  type UpdateGrupoRequest,
} from "@CATT_System/contracts";
import { Prisma, type TtStage } from "../../generated/prisma/client.js";
import { PrismaService } from "../../prisma/prisma.service.js";
import { AuditService } from "../../shared/audit/index.js";
import { fromDbDate, toDbDate } from "../../shared/clock/index.js";
import {
  ProtocoloService,
  ejecucionInclude,
  lockProtocolo,
  protocoloTrack,
  toEjecucionRef,
  tracksOf,
} from "../protocolo/index.js";
import { fail } from "./seguimiento.errors.js";
import { assertPeople, assertProfesor, STAGE_LABEL, userSelect, ACTIVE_USER } from "./placement.js";

const STAGE = { tt_i: "TT_I", tt_ii: "TT_II", tt_r: "TT_R" } as const;

const grupoInclude = {
  periodo: true,
  titular: { include: { user: { select: userSelect } } },
  _count: { select: { ejecuciones: true } },
} satisfies Prisma.GrupoInclude;
type GrupoRow = Prisma.GrupoGetPayload<{ include: typeof grupoInclude }>;

const person = (p: {
  userId: string;
  user: { name: string; lastName: string; secondLastName: string | null };
}) => ({
  userId: p.userId,
  name: p.user.name,
  lastName: p.user.lastName,
  secondLastName: p.user.secondLastName,
});

export const toSummary = (g: GrupoRow): GrupoSummary => ({
  id: g.id,
  code: g.code,
  stage: g.stage.toLowerCase() as GrupoSummary["stage"],
  state: g.state === "PUBLISHED" ? "published" : "draft",
  periodo: { id: g.periodo.id, label: periodoLabel(g.periodo.year, g.periodo.term) },
  startsOn: fromDbDate(g.startsOn),
  endsOn: fromDbDate(g.endsOn),
  titular: person(g.titular),
  protocolos: g._count.ejecuciones,
});

export async function lockGrupo(tx: Prisma.TransactionClient, id: string) {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM grupos WHERE id = ${id}::uuid FOR UPDATE`;
  if (rows.length === 0) throw fail("not_found", "El grupo no existe");
  return tx.grupo.findUniqueOrThrow({ where: { id } });
}

/**
 * Groups: what personal creates in a period (code, stage, titular, dates). Draft groups are freely
 * edited; once a protocolo is placed, stage, period and titular are fixed; a published group cannot
 * be deleted. Publishing starts the stage of every protocolo placed in it.
 */
@Injectable()
export class GrupoService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly protocolos: ProtocoloService,
  ) {}

  async list(periodoId?: string): Promise<GrupoList> {
    const rows = await this.prisma.grupo.findMany({
      where: periodoId ? { periodoId } : {},
      orderBy: [{ startsOn: "desc" }, { code: "asc" }],
      include: grupoInclude,
    });
    return { items: rows.map(toSummary) };
  }

  async get(id: string): Promise<GrupoDetail> {
    const g = await this.prisma.grupo.findUnique({ where: { id }, include: grupoInclude });
    if (!g) throw fail("not_found", "El grupo no existe");
    const ejecuciones = await this.prisma.ejecucion.findMany({
      where: { grupoId: id },
      orderBy: { assignedAt: "asc" },
      include: {
        seguimiento: { include: { user: { select: userSelect } } },
        protocolo: {
          include: {
            miembros: { include: { alumno: { include: { user: { select: userSelect } } } } },
            ejecuciones: true,
          },
        },
      },
    });
    const tracks = await tracksOf(
      this.prisma,
      ejecuciones.flatMap((e) => e.protocolo.miembros.map((m) => m.alumnoId)),
    );
    return {
      ...toSummary(g),
      ejecuciones: ejecuciones.map((e) => ({
        id: e.id,
        state: e.state.toLowerCase() as "assigned" | "in_progress" | "finalized",
        seguimiento: person(e.seguimiento),
        protocolo: {
          id: e.protocolo.id,
          title: e.protocolo.title,
          publicId: e.protocolo.publicId,
          track: protocoloTrack(e.protocolo, tracks).toLowerCase() as "normal" | "recovery",
          miembros: e.protocolo.miembros.map((m) => ({
            userId: m.alumnoId,
            numeroBoleta: m.alumno.numeroBoleta,
            name: m.alumno.user.name,
            lastName: m.alumno.user.lastName,
            secondLastName: m.alumno.user.secondLastName,
            avatarId: null,
          })),
        },
      })),
    };
  }

  /** A group, for the profesor who heads it (anyone else gets a 404). */
  async getAsTitular(userId: string, id: string): Promise<GrupoDetail> {
    const g = await this.prisma.grupo.findUnique({ where: { id } });
    if (!g || g.titularId !== userId) throw fail("not_found", "El grupo no existe");
    return this.get(id);
  }

  /** Active profesores, to pick a titular or a seguimiento from. */
  async profesores(): Promise<ProfesorOptions> {
    const rows = await this.prisma.profesor.findMany({
      where: { user: ACTIVE_USER },
      include: { user: { select: userSelect } },
      orderBy: [{ user: { lastName: "asc" } }, { user: { name: "asc" } }],
    });
    return { items: rows.map(person) };
  }

  /** What a profesor heads and follows. */
  async mine(userId: string): Promise<MyGrupos> {
    const [heads, follows] = await Promise.all([
      this.prisma.grupo.findMany({
        where: { titularId: userId },
        orderBy: [{ startsOn: "desc" }, { code: "asc" }],
        include: grupoInclude,
      }),
      this.prisma.ejecucion.findMany({
        where: { seguimientoId: userId },
        orderBy: { assignedAt: "desc" },
        include: {
          ...ejecucionInclude,
          protocolo: { select: { id: true, title: true, publicId: true } },
        },
      }),
    ]);
    return {
      titular: heads.map(toSummary),
      seguimiento: follows.map((e) => ({ ...toEjecucionRef(e), protocolo: e.protocolo })),
    };
  }

  // ---------------------------------------------------------------- writes

  async create(actorId: string, input: GrupoInput): Promise<string> {
    return this.guarded(() =>
      this.protocolos.transact(async (tx) => {
        const data = { ...input, stage: STAGE[input.stage], code: input.code.trim() };
        await this.check(tx, data);
        const g = await tx.grupo.create({
          data: {
            code: data.code,
            stage: data.stage,
            periodoId: data.periodoId,
            startsOn: toDbDate(data.startsOn),
            endsOn: toDbDate(data.endsOn),
            titularId: data.titularId,
          },
        });
        await this.record(tx, actorId, "grupo.created", g.id, { code: g.code, stage: g.stage });
        return g.id;
      }),
    );
  }

  async update(actorId: string, id: string, patch: UpdateGrupoRequest) {
    await this.guarded(() =>
      this.protocolos.transact(async (tx) => {
        const g = await lockGrupo(tx, id);
        const placed = await tx.ejecucion.count({ where: { grupoId: id } });
        const next = {
          code: patch.code?.trim() ?? g.code,
          stage: patch.stage ? STAGE[patch.stage] : g.stage,
          periodoId: patch.periodoId ?? g.periodoId,
          startsOn: patch.startsOn ?? fromDbDate(g.startsOn),
          endsOn: patch.endsOn ?? fromDbDate(g.endsOn),
          titularId: patch.titularId ?? g.titularId,
        };
        const fixed =
          next.stage !== g.stage ||
          next.periodoId !== g.periodoId ||
          next.titularId !== g.titularId;
        if (fixed && (placed > 0 || g.state === "PUBLISHED")) {
          throw fail(
            "group_locked",
            "Con protocolos asignados o publicado, no se puede cambiar el tipo, el periodo ni el titular",
          );
        }
        await this.check(tx, next, id);
        await tx.grupo.update({
          where: { id },
          data: {
            code: next.code,
            stage: next.stage,
            periodoId: next.periodoId,
            startsOn: toDbDate(next.startsOn),
            endsOn: toDbDate(next.endsOn),
            titularId: next.titularId,
          },
        });
        await this.record(tx, actorId, "grupo.updated", id, { fields: Object.keys(patch) });
      }),
    );
  }

  /**
   * Personal puts another profesor at the head of a group, up to when its stages finish. The one
   * leaving and the one arriving are told; the stages in the group keep their data.
   */
  async replaceTitular(actorId: string, id: string, titularId: string) {
    await this.guarded(() =>
      this.protocolos.transact(async (tx) => {
        const g = await lockGrupo(tx, id);
        if (g.titularId === titularId) return;
        const stages = await tx.ejecucion.findMany({ where: { grupoId: id } });
        if (stages.length > 0 && stages.every((e) => e.state === "FINALIZED")) {
          throw fail("finalized", "La etapa ya terminó");
        }
        await assertProfesor(tx, titularId);
        for (const e of stages.filter((x) => x.state !== "FINALIZED")) {
          await lockProtocolo(tx, e.protocoloId);
          await assertPeople(tx, e.protocoloId, titularId, e.seguimientoId);
        }
        await tx.grupo.update({ where: { id }, data: { titularId } });
        for (const e of stages.filter((x) => x.state !== "FINALIZED")) {
          this.protocolos.notify(tx, e.protocoloId, actorId, "titular_named", {
            profesorId: titularId,
            code: g.code,
          });
          this.protocolos.notify(tx, e.protocoloId, actorId, "titular_removed", {
            profesorId: g.titularId,
            code: g.code,
          });
        }
        await this.record(tx, actorId, "grupo.titular_replaced", id, {
          from: g.titularId,
          to: titularId,
        });
      }),
    );
  }

  async remove(actorId: string, id: string) {
    await this.protocolos.transact(async (tx) => {
      const g = await lockGrupo(tx, id);
      if (g.state !== "DRAFT") throw fail("group_not_draft", "Un grupo publicado no se elimina");
      if ((await tx.ejecucion.count({ where: { grupoId: id } })) > 0) {
        throw fail("group_in_use", "Quita primero los protocolos asignados al grupo");
      }
      await tx.grupo.delete({ where: { id } });
      await this.record(tx, actorId, "grupo.deleted", id, { code: g.code });
    });
  }

  /** Publishing starts the stage of every protocolo already placed in the group. */
  async publish(actorId: string, id: string) {
    await this.protocolos.transact(async (tx) => {
      const g = await lockGrupo(tx, id);
      if (g.state !== "DRAFT") throw fail("group_not_draft", "El grupo ya está publicado");
      const placed = await tx.ejecucion.findMany({
        where: { grupoId: id, state: "ASSIGNED" },
        orderBy: { protocoloId: "asc" },
      });
      for (const e of placed) {
        await lockProtocolo(tx, e.protocoloId);
        await tx.ejecucion.update({
          where: { id: e.id },
          data: { state: "IN_PROGRESS", startedAt: new Date() },
        });
        await tx.protocolo.update({ where: { id: e.protocoloId }, data: { state: e.stage } });
        await this.protocolos.event(
          tx,
          e.protocoloId,
          actorId,
          "stage_started",
          "GROUP_ASSIGNED",
          e.stage,
          null,
          {
            ejecucionId: e.id,
            code: g.code,
            stage: STAGE_LABEL[e.stage as TtStage],
            seguimientoId: e.seguimientoId,
          },
        );
      }
      await tx.grupo.update({ where: { id }, data: { state: "PUBLISHED" } });
      await this.record(tx, actorId, "grupo.published", id, { protocolos: placed.length });
    });
  }

  // ---------------------------------------------------------------- internals

  /** Period exists and contains the dates, the titular is an active profesor, the code is free. */
  private async check(
    tx: Prisma.TransactionClient,
    v: { code: string; periodoId: string; startsOn: string; endsOn: string; titularId: string },
    ignoreId?: string,
  ) {
    const periodo = await tx.periodo.findUnique({ where: { id: v.periodoId } });
    if (!periodo) throw fail("periodo_not_found", "El periodo no existe");
    const [from, to] = [fromDbDate(periodo.startsOn), fromDbDate(periodo.endsOn)];
    if (v.endsOn < v.startsOn || v.startsOn < from || v.endsOn > to) {
      throw fail("dates_invalid", `Las fechas deben estar dentro del periodo (${from} a ${to})`);
    }
    await assertProfesor(tx, v.titularId);
    const taken = await tx.grupo.findFirst({
      where: {
        periodoId: v.periodoId,
        code: { equals: v.code, mode: "insensitive" },
        ...(ignoreId && { id: { not: ignoreId } }),
      },
    });
    if (taken) throw fail("code_taken", "Ya existe un grupo con ese código en el periodo");
  }

  private record(
    tx: Prisma.TransactionClient,
    actorId: string,
    action: string,
    entityId: string,
    metadata: Record<string, string | number | boolean | string[]>,
  ) {
    return this.audit.record(tx, { actorId, action, entityType: "grupo", entityId, metadata });
  }

  /** The unique index on the lower-cased code, for two creations racing. */
  private async guarded<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (error) {
      const e = error as { message?: string; meta?: unknown; cause?: unknown };
      const text = [e?.message, JSON.stringify(e?.meta ?? ""), String(e?.cause ?? "")].join(" ");
      if (text.includes("grupos_periodo_code_lower_key")) {
        throw fail("code_taken", "Ya existe un grupo con ese código en el periodo");
      }
      throw error;
    }
  }
}
