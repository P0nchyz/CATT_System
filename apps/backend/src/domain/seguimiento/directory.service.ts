import { Injectable } from "@nestjs/common";
import {
  periodoLabel,
  type AlumnoPage,
  type AlumnoProgress,
  type AlumnoRow,
  type Responsibilities,
  type Responsibility,
} from "@CATT_System/contracts";
import type { AccountStatus, Prisma, TtStage } from "../../generated/prisma/client.js";
import { PrismaService } from "../../prisma/prisma.service.js";
import { institutionDate } from "../../shared/clock/index.js";
import { tracksOf, type Track } from "../protocolo/index.js";
import { fail } from "./seguimiento.errors.js";

const lower = <T extends string>(v: T) => v.toLowerCase() as Lowercase<T>;
const stageOf = (s: TtStage) => lower(s);

const alumnoInclude = {
  user: { select: { name: true, lastName: true, secondLastName: true } },
  protocolos: {
    where: { endedAt: null },
    include: {
      protocolo: {
        select: {
          id: true,
          title: true,
          publicId: true,
          state: true,
          ejecuciones: { select: { stage: true, state: true } },
        },
      },
    },
  },
} satisfies Prisma.AlumnoInclude;
type AlumnoRowDb = Prisma.AlumnoGetPayload<{ include: typeof alumnoInclude }> & {
  user: { account: { status: AccountStatus } | null };
};

/**
 * What personal looks at: the alumnos (account state, track, protocolo, attempts) and what a
 * profesor is responsible for. Read only; the account state itself changes in the identity domain.
 */
@Injectable()
export class DirectoryService {
  constructor(private readonly prisma: PrismaService) {}

  async alumnos(query: {
    q?: string;
    status?: AlumnoRow["status"];
    track?: "normal" | "recovery";
    limit: number;
    after?: string;
  }): Promise<AlumnoPage> {
    const words = (query.q ?? "").split(/\s+/).filter(Boolean);
    const where: Prisma.AlumnoWhereInput = {
      user: {
        deletedAt: null,
        ...(query.status && { account: { status: query.status.toUpperCase() as AccountStatus } }),
      },
      // Every word must appear in the name, a last name or the boleta.
      AND: words.map((w) => ({
        OR: [
          { numeroBoleta: { contains: w, mode: "insensitive" as const } },
          { user: { name: { contains: w, mode: "insensitive" as const } } },
          { user: { lastName: { contains: w, mode: "insensitive" as const } } },
          { user: { secondLastName: { contains: w, mode: "insensitive" as const } } },
        ],
      })),
    };
    let ids: string[] | null = null;
    if (query.track) {
      // The track is derived, so it is computed for everyone who matches and then filtered.
      const all = await this.prisma.alumno.findMany({ where, select: { userId: true } });
      const tracks = await tracksOf(
        this.prisma,
        all.map((a) => a.userId),
      );
      ids = all.map((a) => a.userId).filter((id) => lower(tracks.get(id)!) === query.track);
    }
    const rows = await this.prisma.alumno.findMany({
      where: {
        ...where,
        ...(ids && { userId: { in: ids } }),
        ...(query.after && { userId: { gt: query.after, ...(ids && { in: ids }) } }),
      },
      orderBy: { userId: "asc" },
      take: query.limit + 1,
      include: { ...alumnoInclude, user: { include: { account: true } } },
    });
    const page = rows.slice(0, query.limit);
    const tracks = await tracksOf(
      this.prisma,
      page.map((a) => a.userId),
    );
    return {
      items: page.map((a) => this.toRow(a as unknown as AlumnoRowDb, tracks)),
      nextCursor: rows.length > query.limit ? page[page.length - 1]!.userId : null,
    };
  }

  async progress(userId: string): Promise<AlumnoProgress> {
    const a = await this.prisma.alumno.findUnique({
      where: { userId },
      include: { ...alumnoInclude, user: { include: { account: true } } },
    });
    if (!a || a.user.deletedAt) throw fail("not_found", "El alumno no existe");
    const tracks = await tracksOf(this.prisma, [userId]);
    const attempts = await this.prisma.intento.findMany({
      where: { alumnoId: userId },
      include: {
        ejecucion: {
          include: {
            grupo: { include: { periodo: true } },
            protocolo: { select: { id: true, title: true } },
          },
        },
      },
    });
    attempts.sort((x, y) => x.ejecucion.assignedAt.getTime() - y.ejecucion.assignedAt.getTime());
    return {
      ...this.toRow(a as unknown as AlumnoRowDb, tracks),
      attempts: attempts.map((i) => ({
        ejecucionId: i.ejecucionId,
        stage: stageOf(i.ejecucion.stage),
        state: lower(i.ejecucion.state),
        grupo: i.ejecucion.grupo.code,
        periodo: periodoLabel(i.ejecucion.grupo.periodo.year, i.ejecucion.grupo.periodo.term),
        seguimiento: i.seguimientoGrade,
        presentation: i.presentationGrade,
        finalGrade: i.finalGrade,
        passed: i.passed,
        finalizedOn: i.ejecucion.finalizedAt ? institutionDate(i.ejecucion.finalizedAt) : null,
        protocolo: i.ejecucion.protocolo,
      })),
    };
  }

  /** Everything unfinished a profesor is titular, seguimiento, director or sinodal of. */
  async responsibilities(userId: string): Promise<Responsibilities> {
    const open = { not: "FINALIZED" as const };
    const [titular, seguimiento, directores, slots] = await Promise.all([
      this.prisma.ejecucion.findMany({
        where: { state: open, grupo: { titularId: userId } },
        include: { grupo: true, protocolo: true },
      }),
      this.prisma.ejecucion.findMany({
        where: { state: open, seguimientoId: userId },
        include: { grupo: true, protocolo: true },
      }),
      this.prisma.protocoloDirector.findMany({
        where: {
          profesorId: userId,
          protocolo: { state: { notIn: ["DRAFT", "CANCELED", "CLOSED"] } },
        },
        include: { protocolo: true },
      }),
      this.prisma.sinodalSlot.findMany({
        where: { sinodalId: userId, protocolo: { state: { notIn: ["CANCELED", "CLOSED"] } } },
        include: { protocolo: true },
      }),
    ]);
    const ref = (p: { id: string; title: string; publicId: string | null }) => ({
      id: p.id,
      title: p.title,
      publicId: p.publicId,
    });
    const items: Responsibility[] = [
      ...titular.map((e) => ({
        kind: "titular" as const,
        protocolo: ref(e.protocolo),
        ejecucionId: e.id,
        grupo: e.grupo.code,
        stage: stageOf(e.stage),
      })),
      ...seguimiento.map((e) => ({
        kind: "seguimiento" as const,
        protocolo: ref(e.protocolo),
        ejecucionId: e.id,
        grupo: e.grupo.code,
        stage: stageOf(e.stage),
      })),
      ...directores.map((d) => ({
        kind: "director" as const,
        protocolo: ref(d.protocolo),
        ejecucionId: null,
        grupo: null,
        stage: null,
      })),
      ...slots.map((s) => ({
        kind: "sinodal" as const,
        protocolo: ref(s.protocolo),
        ejecucionId: null,
        grupo: null,
        stage: null,
      })),
    ];
    return { items };
  }

  private toRow(a: AlumnoRowDb, tracks: Map<string, Track>): AlumnoRow {
    const p = a.protocolos[0]?.protocolo ?? null;
    const running = p?.ejecuciones.find((e) => e.state !== "FINALIZED");
    return {
      userId: a.userId,
      name: a.user.name,
      lastName: a.user.lastName,
      secondLastName: a.user.secondLastName,
      numeroBoleta: a.numeroBoleta,
      status: lower(a.user.account?.status ?? "PENDING_REVIEW"),
      track: lower(tracks.get(a.userId) ?? "NORMAL"),
      protocolo: p
        ? { id: p.id, title: p.title, publicId: p.publicId, state: lower(p.state) }
        : null,
      stage: running ? stageOf(running.stage) : null,
    };
  }
}
