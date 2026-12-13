import { Injectable } from "@nestjs/common";
import {
  PASSING_GRADE,
  type CanalRole,
  type PersonRef,
  type Resultados,
  type SetResultadosRequest,
} from "@CATT_System/contracts";
import type { Prisma } from "../../generated/prisma/client.js";
import { PrismaService } from "../../prisma/prisma.service.js";
import { DomainEvents } from "../../shared/events/index.js";
import { MessagingService } from "../messaging/index.js";
import { NotificationRegistry, staffIds } from "../notification/index.js";
import { ProtocoloService, lockProtocolo } from "../protocolo/index.js";
import { STAGE_LABEL, userSelect } from "./placement.js";
import { fail } from "./seguimiento.errors.js";
import { lockGrupo } from "./grupo.service.js";

export interface Viewer {
  userId: string;
  type: "ALUMNO" | "PROFESOR" | "PERSONAL_CATT" | "DIRECTOR_EXTERNO";
}

const include = {
  grupo: true,
  intentos: { include: { alumno: { include: { user: { select: userSelect } } } } },
  protocolo: { include: { directores: true, slots: true } },
} satisfies Prisma.EjecucionInclude;
type Row = Prisma.EjecucionGetPayload<{ include: typeof include }>;

const person = (id: string, u: { name: string; lastName: string; secondLastName: string | null }) =>
  ({
    userId: id,
    name: u.name,
    lastName: u.lastName,
    secondLastName: u.secondLastName,
  }) as PersonRef;

/** Roles in the stage, derived like the channel does. */
function rolesOf(row: Row, userId: string): Set<CanalRole> {
  const roles = new Set<CanalRole>();
  if (row.intentos.some((i) => i.alumnoId === userId)) roles.add("alumno");
  if (row.protocolo.directores.some((d) => d.profesorId === userId || d.externoId === userId)) {
    roles.add("director");
  }
  if (row.protocolo.slots.some((s) => s.sinodalId === userId)) roles.add("sinodal");
  if (row.seguimientoId === userId) roles.add("profesor_seguimiento");
  if (row.grupo.titularId === userId) roles.add("profesor_titular");
  return roles;
}

/**
 * The results of a stage per alumno: seguimiento grade (0 to 2, by the profesor de seguimiento) plus
 * presentation grade (0 to 8, by a director) is the final grade (0 to 10); 6 or more passes. Both can
 * be edited until the titular finalizes, which locks them, moves the protocolo and ends the
 * membership of those who leave.
 */
@Injectable()
export class ResultadoService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly protocolos: ProtocoloService,
    private readonly messaging: MessagingService,
    private readonly events: DomainEvents,
    registry: NotificationRegistry,
  ) {
    registry.register({
      event: "seguimiento.finalize_due",
      category: "protocolo",
      recipients: (e) => [String(e.data.titularId)],
      dedupe: (e) => `seguimiento.finalize_due:${String(e.data.ejecucionId)}`,
      render: async (e) => ({
        title: `El grupo ${String(e.data.code)} terminó y hay un protocolo sin finalizar`,
        body: String(e.data.title),
        url: `/canal/${String(e.data.ejecucionId)}`,
        data: { ejecucionId: e.data.ejecucionId },
      }),
    });
  }

  private async load(id: string, db: Pick<Prisma.TransactionClient, "ejecucion"> = this.prisma) {
    const row = await db.ejecucion.findUnique({ where: { id }, include });
    if (!row) throw fail("not_found", "La etapa no existe");
    return row;
  }

  async get(viewer: Viewer, id: string): Promise<Resultados> {
    const row = await this.load(id);
    const roles = rolesOf(row, viewer.userId);
    const staff = viewer.type === "PERSONAL_CATT";
    if (roles.size === 0 && !staff) throw fail("not_found", "La etapa no existe");
    const running = row.state === "IN_PROGRESS";
    const finalized = row.state === "FINALIZED";
    const sees =
      staff ||
      roles.has("director") ||
      roles.has("profesor_seguimiento") ||
      roles.has("profesor_titular");
    const mine = roles.has("alumno") && !sees;
    const lines = row.intentos
      // An alumno sees only themself, and only once it is final.
      .filter((i) => sees || (mine && finalized && i.alumnoId === viewer.userId))
      .map((i) => ({
        alumno: person(i.alumnoId, i.alumno.user),
        seguimiento: i.seguimientoGrade,
        presentation: i.presentationGrade,
        finalGrade: i.finalGrade,
        passed: i.passed,
      }));
    return {
      state: row.state.toLowerCase() as Resultados["state"],
      canGradeSeguimiento: running && roles.has("profesor_seguimiento"),
      canGradePresentation: running && roles.has("director"),
      canFinalize:
        running &&
        roles.has("profesor_titular") &&
        row.intentos.every((i) => i.seguimientoGrade !== null && i.presentationGrade !== null),
      isTitular: roles.has("profesor_titular"),
      lines,
    };
  }

  /** Each person enters the part they own, while the stage runs. */
  async set(viewer: Viewer, id: string, input: SetResultadosRequest) {
    await this.protocolos.transact(async (tx) => {
      const row = await this.lockedRunning(tx, id);
      const roles = rolesOf(row, viewer.userId);
      if (roles.size === 0) throw fail("not_found", "La etapa no existe");
      const team = new Set(row.intentos.map((i) => i.alumnoId));
      const seen = new Set<string>();
      for (const g of input.grades) {
        if (!team.has(g.alumnoId) || seen.has(g.alumnoId)) {
          throw fail("grade_invalid", "El alumno no está en la etapa");
        }
        seen.add(g.alumnoId);
        if (g.seguimiento !== undefined && !roles.has("profesor_seguimiento")) {
          throw fail("not_allowed", "Solo el profesor de seguimiento califica el seguimiento");
        }
        if (g.presentation !== undefined && !roles.has("director")) {
          throw fail("not_allowed", "Solo un director califica la presentación");
        }
        await tx.intento.update({
          where: { ejecucionId_alumnoId: { ejecucionId: id, alumnoId: g.alumnoId } },
          data: {
            ...(g.seguimiento !== undefined && { seguimientoGrade: g.seguimiento }),
            ...(g.presentation !== undefined && { presentationGrade: g.presentation }),
          },
        });
      }
      await this.protocolos.record(tx, viewer.userId, "ejecucion.graded", row.protocoloId, {
        ejecucionId: id,
        grades: input.grades,
      });
    });
    await this.changed(id);
    return this.get(viewer, id);
  }

  /**
   * The titular closes the stage once every alumno has both grades: results are computed, the
   * protocolo moves on (TT-I with a passer waits for TT-II, everything else closes), the members who
   * leave are released, and the chat closes.
   */
  async finalize(viewer: Viewer, id: string) {
    const closed = await this.protocolos.transact(async (tx) => {
      const row = await this.lockedRunning(tx, id);
      if (rolesOf(row, viewer.userId).size === 0) throw fail("not_found", "La etapa no existe");
      if (row.grupo.titularId !== viewer.userId) {
        throw fail("not_allowed", "Solo el titular del grupo finaliza la etapa");
      }
      if (row.intentos.some((i) => i.seguimientoGrade === null || i.presentationGrade === null)) {
        throw fail("grades_missing", "Faltan calificaciones de algún alumno");
      }
      const now = new Date();
      const results = row.intentos.map((i) => {
        const finalGrade = i.seguimientoGrade! + i.presentationGrade!;
        return { alumnoId: i.alumnoId, finalGrade, passed: finalGrade >= PASSING_GRADE };
      });
      for (const r of results) {
        await tx.intento.update({
          where: { ejecucionId_alumnoId: { ejecucionId: id, alumnoId: r.alumnoId } },
          data: { finalGrade: r.finalGrade, passed: r.passed },
        });
      }
      await tx.ejecucion.update({ where: { id }, data: { state: "FINALIZED", finalizedAt: now } });

      const anyPassed = results.some((r) => r.passed);
      const next = row.stage === "TT_I" && anyPassed ? "AWAITING_START" : "CLOSED";
      await tx.protocolo.update({ where: { id: row.protocoloId }, data: { state: next } });
      // Whoever did not pass leaves; when the protocolo closes everyone does.
      const leaving =
        next === "CLOSED" ? null : results.filter((r) => !r.passed).map((r) => r.alumnoId);
      await tx.protocoloMiembro.updateMany({
        where: {
          protocoloId: row.protocoloId,
          endedAt: null,
          ...(leaving && { alumnoId: { in: leaving } }),
        },
        data: { endedAt: now },
      });
      await this.protocolos.event(
        tx,
        row.protocoloId,
        viewer.userId,
        "stage_finalized",
        row.stage,
        next,
        null,
        {
          ejecucionId: id,
          code: row.grupo.code,
          stage: STAGE_LABEL[row.stage],
          seguimientoId: row.seguimientoId,
          titularId: row.grupo.titularId,
        },
      );
      await this.protocolos.record(tx, viewer.userId, "ejecucion.finalized", row.protocoloId, {
        ejecucionId: id,
        results,
      });
      return this.messaging.closeByOrigin(tx, "ejecucion", [id], viewer.userId);
    });
    await this.messaging.announce([], closed);
    await this.changed(id);
    return this.get(viewer, id);
  }

  /** The open pages of everyone in the stage (and personal) reload. */
  private async changed(id: string) {
    try {
      const row = await this.load(id);
      this.events.emit({
        type: "data.changed",
        recipients: [
          ...row.intentos.map((i) => i.alumnoId),
          ...row.protocolo.directores.flatMap((d) => [d.profesorId, d.externoId]),
          ...row.protocolo.slots.map((s) => s.sinodalId),
          row.seguimientoId,
          row.grupo.titularId,
          ...(await staffIds(this.prisma)),
        ].filter((x): x is string => x !== null),
        data: { topics: [`canal:${id}`, `protocolo:${row.protocoloId}`, "grupos", "canales"] },
      });
    } catch {
      // A page that does not refresh is not worth failing the request.
    }
  }

  /** The stage, locked (group first, then protocolo), and still running. */
  private async lockedRunning(tx: Prisma.TransactionClient, id: string) {
    const first = await this.load(id, tx);
    await lockGrupo(tx, first.grupoId);
    await lockProtocolo(tx, first.protocoloId);
    const row = await this.load(id, tx);
    if (row.state === "FINALIZED") throw fail("finalized", "La etapa ya fue finalizada");
    if (row.state !== "IN_PROGRESS") throw fail("not_in_progress", "La etapa no está en curso");
    return row;
  }
}
