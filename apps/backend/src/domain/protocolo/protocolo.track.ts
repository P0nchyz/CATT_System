import type { Prisma } from "../../generated/prisma/client.js";

export type Track = "NORMAL" | "RECOVERY";

/** Anything that can read attempts: a transaction or the Prisma service. */
type Db = { intento: Prisma.TransactionClient["intento"] };

/**
 * The track of each alumno, derived from their finalized attempts: `RECOVERY` when the latest one
 * is a failed TT-II or TT-R, `NORMAL` otherwise (also with no attempts). Never stored.
 */
export async function tracksOf(db: Db, alumnoIds: string[]): Promise<Map<string, Track>> {
  const tracks = new Map<string, Track>(alumnoIds.map((id) => [id, "NORMAL"]));
  if (alumnoIds.length === 0) return tracks;
  const rows = await db.intento.findMany({
    where: {
      alumnoId: { in: alumnoIds },
      passed: { not: null },
      ejecucion: { state: "FINALIZED" },
    },
    select: {
      alumnoId: true,
      passed: true,
      ejecucion: { select: { stage: true, finalizedAt: true } },
    },
  });
  const latest = new Map<string, (typeof rows)[number]>();
  for (const r of rows) {
    const seen = latest.get(r.alumnoId);
    if (!seen || r.ejecucion.finalizedAt! > seen.ejecucion.finalizedAt!) latest.set(r.alumnoId, r);
  }
  for (const [id, r] of latest) {
    if (r.passed === false && r.ejecucion.stage !== "TT_I") tracks.set(id, "RECOVERY");
  }
  return tracks;
}

/**
 * The track of a protocolo: that of its students (they all share it). Once it has run a stage the
 * stage tells: a TT-R protocolo is a recovery one for good.
 */
export function protocoloTrack(
  p: {
    miembros: { alumnoId: string; endedAt: Date | null }[];
    ejecuciones: { stage: string }[];
  },
  tracks: Map<string, Track>,
): Track {
  if (p.ejecuciones.length > 0) {
    return p.ejecuciones.some((e) => e.stage === "TT_R") ? "RECOVERY" : "NORMAL";
  }
  return p.miembros.some((m) => m.endedAt === null && tracks.get(m.alumnoId) === "RECOVERY")
    ? "RECOVERY"
    : "NORMAL";
}
