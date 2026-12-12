import { Injectable } from "@nestjs/common";
import type {
  AcademiaDetail,
  AcademiaSummary,
  CreateAcademiaRequest,
  ProfesorRef,
} from "@CATT_System/contracts";
import { Prisma } from "../../generated/prisma/client.js";
import { PrismaService } from "../../prisma/prisma.service.js";
import { AuditService } from "../../shared/audit/index.js";
import { profesorStatus } from "../identity/index.js";
import { AcademiaError } from "./academia.errors.js";

/** A user id: every academia action is performed by someone logged in. */
type Actor = string;

const profesorInclude = {
  user: {
    select: {
      name: true,
      lastName: true,
      secondLastName: true,
      account: { select: { status: true } },
    },
  },
} satisfies Prisma.ProfesorInclude;

type ProfesorRow = Prisma.ProfesorGetPayload<{ include: typeof profesorInclude }>;

const toRef = (p: ProfesorRow): ProfesorRef => ({
  userId: p.userId,
  name: p.user.name,
  lastName: p.user.lastName,
  secondLastName: p.user.secondLastName,
  status: profesorStatus(p.user.account),
});

const byName = (a: ProfesorRef, b: ProfesorRef) =>
  `${a.lastName} ${a.secondLastName ?? ""} ${a.name}`.localeCompare(
    `${b.lastName} ${b.secondLastName ?? ""} ${b.name}`,
    "es",
  );

/**
 * Academias (departments). Rules, enforced here and not by database triggers:
 *  - the jefe is a profesor, heads at most one academia (unique `jefeId`), and is always
 *    also a member: assigning a jefe adds them, and they cannot be removed as member
 *    while they are jefe;
 *  - replacing or clearing the jefe leaves them a member like any other;
 *  - members are managed only by the academia's jefe (never by personal_CATT);
 *  - every change is audited in the same transaction.
 * Writes lock the academia row, so a jefe change cannot interleave with member changes.
 */
@Injectable()
export class AcademiaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(): Promise<AcademiaSummary[]> {
    const rows = await this.prisma.academia.findMany({
      include: { jefe: { include: profesorInclude }, _count: { select: { miembros: true } } },
    });
    return rows
      .map((a) => ({
        id: a.id,
        nombre: a.nombre,
        jefe: a.jefe ? toRef(a.jefe) : null,
        miembrosCount: a._count.miembros,
      }))
      .sort((a, b) => a.nombre.localeCompare(b.nombre, "es") || a.id.localeCompare(b.id));
  }

  async get(id: string, viewer: Actor): Promise<AcademiaDetail> {
    const a = await this.prisma.academia.findUnique({
      where: { id },
      include: {
        jefe: { include: profesorInclude },
        miembros: { include: { profesor: { include: profesorInclude } } },
      },
    });
    if (!a) throw notFound();
    const miembros = a.miembros.map((m) => toRef(m.profesor)).sort(byName);
    return {
      id: a.id,
      nombre: a.nombre,
      jefe: a.jefe ? toRef(a.jefe) : null,
      miembrosCount: miembros.length,
      miembros,
      canManageMembers: a.jefeId === viewer,
    };
  }

  async create(actor: Actor, input: CreateAcademiaRequest) {
    return this.prisma.$transaction(async (tx) => {
      const academia = await tx.academia.create({ data: { nombre: input.nombre } });
      await this.audit.record(tx, {
        actorId: actor,
        action: "academia.created",
        entityType: "academia",
        entityId: academia.id,
        metadata: { nombre: academia.nombre },
      });
      if (input.jefeId) await this.assignJefe(tx, actor, academia.id, input.jefeId);
      return academia;
    });
  }

  async rename(actor: Actor, id: string, nombre: string) {
    return this.prisma.$transaction(async (tx) => {
      const before = await lock(tx, id);
      if (before.nombre === nombre) return before;
      const academia = await tx.academia.update({ where: { id }, data: { nombre } });
      await this.audit.record(tx, {
        actorId: actor,
        action: "academia.renamed",
        entityType: "academia",
        entityId: id,
        metadata: { from: before.nombre, to: nombre },
      });
      return academia;
    });
  }

  /** Hard delete; memberships go with it. */
  async remove(actor: Actor, id: string) {
    await this.prisma.$transaction(async (tx) => {
      const academia = await lock(tx, id);
      const miembros = await tx.academiaMiembro.count({ where: { academiaId: id } });
      if ((await tx.sinodalSlot.count({ where: { academiaId: id } })) > 0) {
        throw new AcademiaError("in_use", "La academia tiene sinodales de protocolos asignados");
      }
      await tx.academia.delete({ where: { id } });
      await this.audit.record(tx, {
        actorId: actor,
        action: "academia.deleted",
        entityType: "academia",
        entityId: id,
        metadata: { nombre: academia.nombre, jefeId: academia.jefeId, miembros },
      });
    });
  }

  async setJefe(actor: Actor, id: string, profesorId: string) {
    await this.prisma.$transaction(async (tx) => {
      await lock(tx, id);
      await this.assignJefe(tx, actor, id, profesorId);
    });
  }

  /** The former jefe stays a member. */
  async clearJefe(actor: Actor, id: string) {
    await this.prisma.$transaction(async (tx) => {
      const academia = await lock(tx, id);
      if (!academia.jefeId) return;
      await tx.academia.update({ where: { id }, data: { jefeId: null } });
      await this.audit.record(tx, {
        actorId: actor,
        action: "academia.jefe_cleared",
        entityType: "academia",
        entityId: id,
        metadata: { previousJefeId: academia.jefeId },
      });
    });
  }

  async addMiembro(actor: Actor, id: string, profesorId: string) {
    await this.prisma.$transaction(async (tx) => {
      const academia = await lock(tx, id);
      if (academia.jefeId !== actor) throw notJefe();
      await requireProfesor(tx, profesorId);
      const exists = await tx.academiaMiembro.findUnique({
        where: { academiaId_profesorId: { academiaId: id, profesorId } },
      });
      if (exists) throw new AcademiaError("already_member", "Ya es miembro de la academia");
      await tx.academiaMiembro.create({ data: { academiaId: id, profesorId } });
      await this.audit.record(tx, {
        actorId: actor,
        action: "academia.member_added",
        entityType: "academia",
        entityId: id,
        metadata: { profesorId },
      });
    });
  }

  async removeMiembro(actor: Actor, id: string, profesorId: string) {
    await this.prisma.$transaction(async (tx) => {
      const academia = await lock(tx, id);
      if (academia.jefeId !== actor) throw notJefe();
      if (academia.jefeId === profesorId) {
        throw new AcademiaError(
          "is_jefe",
          "El jefe de academia no puede salir de la academia; primero debe dejar de ser jefe",
        );
      }
      const { count } = await tx.academiaMiembro.deleteMany({
        where: { academiaId: id, profesorId },
      });
      if (count === 0) throw new AcademiaError("not_member", "No es miembro de la academia");
      await this.audit.record(tx, {
        actorId: actor,
        action: "academia.member_removed",
        entityType: "academia",
        entityId: id,
        metadata: { profesorId },
      });
    });
  }

  /** Sets the jefe (caller holds the lock) and makes sure they are a member. */
  private async assignJefe(
    tx: Prisma.TransactionClient,
    actor: Actor,
    id: string,
    profesorId: string,
  ) {
    const academia = await tx.academia.findUniqueOrThrow({ where: { id } });
    await requireProfesor(tx, profesorId);
    if (academia.jefeId === profesorId) return;

    const elsewhere = await tx.academia.findFirst({ where: { jefeId: profesorId } });
    if (elsewhere) {
      throw new AcademiaError("already_jefe_elsewhere", "Ya es jefe de otra academia");
    }
    try {
      await tx.academia.update({ where: { id }, data: { jefeId: profesorId } });
    } catch (error) {
      // Lost a race for the same profesor against another academia.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new AcademiaError("already_jefe_elsewhere", "Ya es jefe de otra academia");
      }
      throw error;
    }
    await this.audit.record(tx, {
      actorId: actor,
      action: "academia.jefe_assigned",
      entityType: "academia",
      entityId: id,
      metadata: { previousJefeId: academia.jefeId, jefeId: profesorId },
    });

    const { count } = await tx.academiaMiembro.createMany({
      data: [{ academiaId: id, profesorId }],
      skipDuplicates: true,
    });
    if (count > 0) {
      await this.audit.record(tx, {
        actorId: actor,
        action: "academia.member_added",
        entityType: "academia",
        entityId: id,
        metadata: { profesorId, reason: "jefe" },
      });
    }
  }
}

/** Locks the academia row for the rest of the transaction. */
async function lock(tx: Prisma.TransactionClient, id: string) {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM academias WHERE id = ${id}::uuid FOR UPDATE`;
  if (rows.length === 0) throw notFound();
  return tx.academia.findUniqueOrThrow({ where: { id } });
}

async function requireProfesor(tx: Prisma.TransactionClient, profesorId: string) {
  const found = await tx.profesor.findFirst({
    where: { userId: profesorId, user: { deletedAt: null } },
    select: { userId: true },
  });
  if (!found) throw new AcademiaError("profesor_not_found", "El profesor no existe");
}

const notFound = () => new AcademiaError("not_found", "La academia no existe");
const notJefe = () =>
  new AcademiaError("not_jefe", "Solo el jefe de la academia puede administrar sus miembros");
