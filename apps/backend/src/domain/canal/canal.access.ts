import { Injectable } from "@nestjs/common";
import type { CanalRole } from "@CATT_System/contracts";
import type { Prisma, TtRole } from "../../generated/prisma/client.js";
import { PrismaService } from "../../prisma/prisma.service.js";
import { ejecucionInclude } from "../protocolo/index.js";
import { fail } from "./canal.errors.js";

/** An execution with everything needed to say who is who in its channel. */
export const accessInclude = {
  ...ejecucionInclude,
  protocolo: { include: { directores: true, slots: true } },
  intentos: true,
} satisfies Prisma.EjecucionInclude;
export type ChannelRow = Prisma.EjecucionGetPayload<{ include: typeof accessInclude }>;

type Db = Pick<Prisma.TransactionClient, "ejecucion">;

export const roleOf = (r: TtRole) => r.toLowerCase() as CanalRole;

/**
 * Who is who in a channel, derived from the protocolo and the group (nothing is stored):
 * alumno (has an attempt), director (of the protocolo), sinodal (holds a slot), seguimiento (of the
 * execution) and titular (of the group). One person may be several. personal_CATT is none of them:
 * it only reads.
 */
@Injectable()
export class CanalAccess {
  constructor(private readonly prisma: PrismaService) {}

  load(id: string, db: Db = this.prisma) {
    return db.ejecucion.findUnique({ where: { id }, include: accessInclude });
  }

  /** The channel for someone allowed in it (a participant or personal); 404 otherwise. */
  async resolve(userId: string, isStaff: boolean, id: string, db: Db = this.prisma) {
    const row = await this.load(id, db);
    const roles = row ? this.rolesOf(row, userId) : new Set<CanalRole>();
    if (!row || (roles.size === 0 && !isStaff)) throw fail("not_found", "El canal no existe");
    return { row, roles, staff: isStaff && roles.size === 0 };
  }

  rolesOf(row: ChannelRow, userId: string): Set<CanalRole> {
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

  /** Every person of the channel with their roles. */
  participants(row: ChannelRow): Map<string, Set<CanalRole>> {
    const ids = new Set<string>(
      [
        ...row.intentos.map((i) => i.alumnoId),
        ...row.protocolo.directores.flatMap((d) => [d.profesorId, d.externoId]),
        ...row.protocolo.slots.map((s) => s.sinodalId),
        row.seguimientoId,
        row.grupo.titularId,
      ].filter((x): x is string => x !== null),
    );
    return new Map([...ids].map((id) => [id, this.rolesOf(row, id)]));
  }
}

/** Whether someone holding these roles is invited to a meeting. */
export const isInvited = (roles: Set<CanalRole>, invited: TtRole[]) =>
  invited.some((r) => roles.has(roleOf(r)));

/** The alumnos always see a publication; the others when their role is in its audience (or they wrote it). */
export function sees(
  roles: Set<CanalRole>,
  item: { authorId: string; visibleRoles: TtRole[] },
  userId: string,
) {
  return (
    roles.has("alumno") ||
    item.authorId === userId ||
    item.visibleRoles.some((r) => roles.has(roleOf(r)))
  );
}
