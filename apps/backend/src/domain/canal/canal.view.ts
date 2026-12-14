import type {
  Assignment,
  Attendance,
  CanalComment,
  CanalItem,
  CanalRole,
  Grade,
  Meeting,
  PersonRef,
} from "@CATT_System/contracts";
import { CANAL_ROLES, fullName } from "@CATT_System/contracts";
import type { Prisma, TtRole } from "../../generated/prisma/client.js";
import { fromDbDate } from "../../shared/clock/index.js";
import { isInvited, roleOf, type ChannelRow } from "./canal.access.js";

export const personSelect = { name: true, lastName: true, secondLastName: true } as const;
export const fileSelect = { id: true, filename: true, size: true, contentType: true } as const;

export const itemInclude = {
  author: { select: personSelect },
  archivos: { include: { archivo: { select: fileSelect } } },
  comentarios: { orderBy: { id: "asc" }, include: { author: { select: personSelect } } },
  tarea: { include: { criterios: { orderBy: { position: "asc" } } } },
  entrega: {
    include: {
      archivos: { include: { archivo: { select: fileSelect } } },
      submittedBy: { select: personSelect },
    },
  },
  calificaciones: { include: { criterios: true } },
  reunion: true,
  asistencias: true,
} satisfies Prisma.CanalItemInclude;
export type ItemRow = Prisma.CanalItemGetPayload<{ include: typeof itemInclude }>;

export const person = (
  id: string,
  u: { name: string; lastName: string; secondLastName: string | null },
): PersonRef => ({
  userId: id,
  name: u.name,
  lastName: u.lastName,
  secondLastName: u.secondLastName,
});

/** Who is looking at the channel, and what that allows right now. */
export interface ViewContext {
  userId: string;
  roles: Set<CanalRole>;
  row: ChannelRow;
  /** Posting is possible (running stage, inside the group's dates). */
  open: boolean;
  /** The alumnos of the team, for the names in the grades. */
  team: Map<string, PersonRef>;
  /** Everyone in the channel with their roles and name (for the attendance lists). */
  people: Map<string, { roles: Set<CanalRole>; person: PersonRef }>;
  /** Photos (file ids) of the people whose profile the viewer may see. */
  avatars: ReadonlyMap<string, string>;
  today: string;
}

/** Everyone holding an invited role: who attendance is recorded for. */
export function attendeesOf(invited: TtRole[], v: ViewContext) {
  return [...v.people]
    .filter(([, p]) => isInvited(p.roles, invited))
    .map(([id, p]) => ({
      id,
      person: p.person,
      role: CANAL_ROLES.find((r) => p.roles.has(r) && invited.includes(ROLE_DB[r]))!,
    }));
}

const ROLE_DB: Record<CanalRole, TtRole> = {
  alumno: "ALUMNO",
  director: "DIRECTOR",
  sinodal: "SINODAL",
  profesor_seguimiento: "PROFESOR_SEGUIMIENTO",
  profesor_titular: "PROFESOR_TITULAR",
};

function toMeeting(i: ItemRow, v: ViewContext): Meeting | null {
  if (!i.reunion) return null;
  const heldOn = fromDbDate(i.reunion.heldOn);
  const isAuthor = i.authorId === v.userId;
  const invited = i.reunion.invitedRoles;
  return {
    heldOn,
    heldAt: i.reunion.heldAt,
    place: i.reunion.place,
    invitedRoles: invited.map(roleOf),
    canRsvp: isInvited(v.roles, invited) && v.open && heldOn >= v.today,
    canMark: isAuthor && v.row.state === "IN_PROGRESS" && heldOn <= v.today,
    attendance: attendeesOf(invited, v)
      .filter((a) => isAuthor || a.id === v.userId)
      .map((a) => {
        const r = i.asistencias.find((x) => x.userId === a.id);
        return {
          person: a.person,
          role: a.role,
          willAttend: r?.willAttend ?? null,
          status: (r?.status?.toLowerCase() ?? null) as Attendance["status"],
        };
      }),
  };
}

const author = (
  id: string,
  u: { name: string; lastName: string; secondLastName: string | null },
  v: Pick<ViewContext, "avatars">,
) => ({ ...person(id, u), avatarId: v.avatars.get(id) ?? null });

const toComment = (
  c: ItemRow["comentarios"][number],
  v: Pick<ViewContext, "userId" | "avatars">,
): CanalComment => ({
  id: c.id,
  author: author(c.authorId, c.author, v),
  body: c.body,
  createdAt: c.createdAt.toISOString(),
  edited: c.editedAt !== null && c.deletedAt === null,
  deleted: c.deletedAt !== null,
  mine: c.authorId === v.userId,
});

function toAssignment(i: ItemRow, v: ViewContext): Assignment | null {
  if (!i.tarea) return null;
  const isAuthor = i.authorId === v.userId;
  const isAlumno = v.roles.has("alumno");
  const dueOn = i.tarea.dueOn ? fromDbDate(i.tarea.dueOn) : null;
  const e = i.entrega;
  const grade = (alumnoId: string): Grade | null => {
    const alumno = v.team.get(alumnoId);
    if (!alumno) return null;
    const g = i.calificaciones.find((c) => c.alumnoId === alumnoId);
    return {
      alumno,
      points: g?.points ?? null,
      scores: (g?.criterios ?? []).map((c) => ({ criterionId: c.criterioId, points: c.points })),
      comment: g?.comment ?? "",
      gradedAt: g?.gradedAt.toISOString() ?? null,
    };
  };
  const wanted = isAuthor ? [...v.team.keys()] : isAlumno ? [v.userId] : [];
  return {
    dueOn,
    maxPoints: i.tarea.maxPoints,
    rubric: i.tarea.criterios.map((c) => ({ id: c.id, title: c.title, maxPoints: c.maxPoints })),
    // Handing in is for the team, while the channel is open and until the work is graded.
    canSubmit: isAlumno && v.open && i.calificaciones.length === 0,
    canGrade: isAuthor && v.open,
    submission:
      e && (isAlumno || isAuthor)
        ? {
            text: e.text,
            attachments: e.archivos.map((a) => a.archivo),
            submittedBy: person(e.submittedById, e.submittedBy),
            submittedAt: e.submittedAt.toISOString(),
            submittedOn: fromDbDate(e.submittedOn),
            late: dueOn !== null && fromDbDate(e.submittedOn) > dueOn,
          }
        : null,
    grades: wanted.flatMap((id) => grade(id) ?? []),
  };
}

export const toItem = (i: ItemRow, v: ViewContext): CanalItem => ({
  id: i.id,
  kind: i.kind === "ASSIGNMENT" ? "assignment" : i.kind === "MEETING" ? "meeting" : "announcement",
  author: author(i.authorId, i.author, v),
  authorRole: roleOf(i.authorRole),
  title: i.title,
  body: i.body,
  visibleRoles: i.visibleRoles.filter((r) => r !== "ALUMNO").map(roleOf) as Exclude<
    CanalRole,
    "alumno"
  >[],
  attachments: i.archivos.map((a) => a.archivo),
  createdAt: i.createdAt.toISOString(),
  editedAt: i.editedAt?.toISOString() ?? null,
  mine: i.authorId === v.userId,
  assignment: toAssignment(i, v),
  meeting: toMeeting(i, v),
  comments: i.comentarios.map((c) => toComment(c, v)),
});

export const toCommentView = toComment;

/** Everyone in the channel, one entry per role, in the order of `CANAL_ROLES` then by name. */
export function participantsOf(v: ViewContext) {
  return CANAL_ROLES.flatMap((role) =>
    [...v.people.entries()]
      .filter(([, p]) => p.roles.has(role))
      .sort(([, a], [, b]) => fullName(a.person).localeCompare(fullName(b.person), "es"))
      .map(([id, p]) => ({ person: p.person, role, avatarId: v.avatars.get(id) ?? null })),
  );
}
