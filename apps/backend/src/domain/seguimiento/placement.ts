import type { Prisma, TtStage } from "../../generated/prisma/client.js";
import type { Track } from "../protocolo/index.js";
import { fail } from "./seguimiento.errors.js";

export const userSelect = { name: true, lastName: true, secondLastName: true } as const;
export const ACTIVE_USER = {
  deletedAt: null,
  account: { status: "ACTIVE", deletedAt: null },
} as const;

export const STAGE_LABEL: Record<TtStage, string> = {
  TT_I: "TT-I",
  TT_II: "TT-II",
  TT_R: "TT-R",
};

/**
 * The stage a protocolo waits for: TT-R for a recovery one, TT-I for a normal one, and TT-II once
 * its TT-I is finalized. `null` when there is nothing left (or a stage is still running).
 */
export function nextStageOf(
  executions: { stage: TtStage; state: string; assignedAt: Date }[],
  track: Track,
): TtStage | null {
  const last = [...executions].sort((a, b) => b.assignedAt.getTime() - a.assignedAt.getTime())[0];
  if (!last) return track === "RECOVERY" ? "TT_R" : "TT_I";
  return last.state === "FINALIZED" && last.stage === "TT_I" ? "TT_II" : null;
}

/** An active profesor (one who can head a group or follow a protocolo). */
export async function assertProfesor(tx: Prisma.TransactionClient, userId: string) {
  const found = await tx.user.findFirst({
    where: { id: userId, type: "PROFESOR", ...ACTIVE_USER },
  });
  if (!found) throw fail("profesor_not_found", "El profesor no existe o no tiene cuenta activa");
}

/**
 * The titular must be neither director nor sinodal of the protocolo, and the seguimiento must not
 * be its director or one of its sinodales.
 */
export async function assertPeople(
  tx: Prisma.TransactionClient,
  protocoloId: string,
  titularId: string,
  seguimientoId: string,
) {
  const [directores, slots] = await Promise.all([
    tx.protocoloDirector.findMany({ where: { protocoloId } }),
    tx.sinodalSlot.findMany({ where: { protocoloId } }),
  ]);
  const directorIds = directores.flatMap((d) => (d.profesorId ? [d.profesorId] : []));
  const sinodalIds = slots.flatMap((s) => (s.sinodalId ? [s.sinodalId] : []));
  if (directorIds.includes(titularId) || sinodalIds.includes(titularId)) {
    throw fail("titular_conflict", "El titular del grupo es director o sinodal de este protocolo");
  }
  if (directorIds.includes(seguimientoId)) {
    throw fail(
      "seguimiento_conflict",
      "El profesor de seguimiento no puede ser director del protocolo",
    );
  }
  if (sinodalIds.includes(seguimientoId)) {
    throw fail(
      "seguimiento_conflict",
      "El profesor de seguimiento no puede ser sinodal del protocolo",
    );
  }
}

/**
 * A group's period is not before the one the protocolo was submitted in, and strictly after the
 * period of an earlier stage it already ran.
 */
export function assertPeriod(
  groupPeriodStart: Date,
  protocolo: { periodo: { startsOn: Date } | null },
  earlier: { grupo: { periodo: { startsOn: Date } } }[],
) {
  if (protocolo.periodo && groupPeriodStart < protocolo.periodo.startsOn) {
    throw fail("period_invalid", "El periodo del grupo es anterior al del registro del protocolo");
  }
  if (earlier.some((e) => groupPeriodStart <= e.grupo.periodo.startsOn)) {
    throw fail("period_invalid", "El periodo del grupo debe ser posterior al de la etapa anterior");
  }
}
