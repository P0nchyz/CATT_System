import { fullName } from "@CATT_System/contracts";
import type { UserType } from "../../generated/prisma/client.js";
import { PrismaService } from "../../prisma/prisma.service.js";
import type { DomainEvent } from "../../shared/events/index.js";
import { NotificationRegistry, staffIds, type Recipient } from "../notification/index.js";

type Who = (prisma: PrismaService, protocoloId: string, e: DomainEvent) => Promise<string[]>;

const idOf = (e: DomainEvent) => String(e.data.protocoloId);

// ---- who: everything is read from the database when the event is handled (after commit).
/** Every student who is or was a member (the cancelled ones too: they are told it ended). */
const team: Who = async (prisma, id) =>
  (await prisma.protocoloMiembro.findMany({ where: { protocoloId: id } })).map((m) => m.alumnoId);
const directores: Who = async (prisma, id) =>
  (await prisma.protocoloDirector.findMany({ where: { protocoloId: id } })).flatMap((d) =>
    [d.profesorId, d.externoId].filter((x): x is string => x !== null),
  );
const sinodales: Who = async (prisma, id) =>
  (await prisma.sinodalSlot.findMany({ where: { protocoloId: id } })).flatMap((s) =>
    s.sinodalId ? [s.sinodalId] : [],
  );
const staff: Who = (prisma) => staffIds(prisma);
const jefes: Who = async (prisma, id) =>
  (
    await prisma.sinodalSlot.findMany({
      where: { protocoloId: id },
      select: { academia: { select: { jefeId: true } } },
    })
  ).flatMap((s) => (s.academia?.jefeId ? [s.academia.jefeId] : []));
const only =
  (key: string): Who =>
  async (_prisma, _id, e) => [String(e.data[key])];
const anyOf =
  (...groups: Who[]): Who =>
  async (prisma, id, e) =>
    (await Promise.all(groups.map((g) => g(prisma, id, e)))).flat();

/**
 * Everyone who may see a protocolo and its stages (members, directores, sinodales, jefes, staff, and
 * the seguimiento and titular of its stages): the people whose open pages should reload.
 */
export async function protocoloAudience(prisma: PrismaService, protocoloId: string) {
  const none = { type: "", recipients: [], data: {} } as DomainEvent;
  const groups = await Promise.all(
    [team, directores, sinodales, jefes, staff].map((who) => who(prisma, protocoloId, none)),
  );
  const stages = await prisma.ejecucion.findMany({
    where: { protocoloId },
    select: { seguimientoId: true, grupo: { select: { titularId: true } } },
  });
  return [
    ...new Set([...groups.flat(), ...stages.flatMap((e) => [e.seguimientoId, e.grupo.titularId])]),
  ];
}

/** Students use their own page; everyone else opens the protocolo. */
const protocoloUrl = (type: UserType, id: string) =>
  type === "ALUMNO" ? "/protocolo" : `/protocolos/${id}`;
/** Sinodales and jefes work from the sinodales page. */
const sinodalUrl = (type: UserType, id: string) =>
  type === "PROFESOR" ? "/sinodales" : protocoloUrl(type, id);

interface Say {
  kind: string;
  who: Who;
  title: string | ((e: DomainEvent, actor: string, to: Recipient) => string);
  /** A repeat of the same key for the same person is ignored (scheduled reminders). */
  dedupe?: (e: DomainEvent) => string;
  /** Add the reason given by the actor to the body. */
  withReason?: boolean;
  url?: (type: UserType, id: string) => string;
}

/**
 * What every change of a protocolo tells, and to whom. Events are `protocolo.<kind>` (the kinds of
 * its timeline plus a few more); the text is Spanish and the same for the whole audience, except the
 * link, which depends on who opens it.
 */
export function registerProtocoloNotifications(
  registry: NotificationRegistry,
  prisma: PrismaService,
) {
  const nameOf = async (userId: string | undefined) => {
    const u = userId
      ? await prisma.user.findUnique({
          where: { id: userId },
          select: { name: true, lastName: true, secondLastName: true },
        })
      : null;
    return u ? fullName(u) : "Alguien";
  };

  const say = (s: Say) =>
    registry.register({
      event: `protocolo.${s.kind}`,
      category: "protocolo",
      recipients: (e) => s.who(prisma, idOf(e), e),
      ...(s.dedupe && { dedupe: s.dedupe }),
      render: async (e, to) => {
        const p = await prisma.protocolo.findUnique({
          where: { id: idOf(e) },
          select: { title: true },
        });
        const title = p?.title ?? "Protocolo";
        const reason = s.withReason && e.data.reason ? String(e.data.reason) : null;
        return {
          title: typeof s.title === "string" ? s.title : s.title(e, await nameOf(e.actorId), to),
          body: reason ? `${title}. Motivo: ${reason}` : title,
          url: (s.url ?? protocoloUrl)(to.type, idOf(e)),
          data: { protocoloId: idOf(e) },
        };
      },
    });

  // Draft: invitations and members.
  say({
    kind: "member_invited",
    who: only("alumnoId"),
    title: "Te invitaron a un protocolo",
  });
  say({
    kind: "invitation_cancelled",
    who: only("alumnoId"),
    title: "Cancelaron tu invitación a un protocolo",
  });
  say({
    kind: "member_joined",
    who: team,
    title: (_e, actor) => `${actor} se unió al protocolo`,
  });
  say({
    kind: "invitation_rejected",
    who: team,
    title: (_e, actor) => `${actor} rechazó la invitación al protocolo`,
  });
  say({
    kind: "member_left",
    who: team,
    title: (_e, actor) => `${actor} salió del protocolo`,
  });
  say({
    kind: "director_named",
    who: only("userId"),
    title: "Te eligieron como director de un protocolo",
  });

  say({
    kind: "director_removed",
    who: only("userId"),
    title: "Ya no eres director de un protocolo",
  });
  say({
    kind: "titular_named",
    who: only("profesorId"),
    title: (e) => `Eres titular del grupo ${String(e.data.code)}`,
  });
  say({
    kind: "titular_removed",
    who: only("profesorId"),
    title: (e) => `Ya no eres titular del grupo ${String(e.data.code)}`,
  });

  // Format check.
  say({ kind: "submitted", who: staff, title: "Hay un protocolo por revisar" });
  say({
    kind: "externo_approved",
    who: team,
    title: "Se aprobó al director externo que solicitaron",
  });
  say({
    kind: "format_approved",
    who: anyOf(team, directores),
    title: "Se aprobó el formato del protocolo",
  });
  say({
    kind: "format_rejected",
    who: anyOf(team, directores),
    title: "Se rechazó el formato del protocolo",
    withReason: true,
  });

  // Sinodales.
  say({
    kind: "academias_confirmed",
    who: jefes,
    title: "Hay un protocolo en el que tu academia debe elegir sinodal",
    url: sinodalUrl,
  });
  say({
    kind: "sinodal_assigned",
    who: only("profesorId"),
    title: "Te asignaron como sinodal de un protocolo",
    url: sinodalUrl,
  });
  for (const kind of ["sinodal_unassigned", "sinodal_removed"]) {
    say({
      kind,
      who: only("profesorId"),
      title: "Ya no eres sinodal de un protocolo",
      url: sinodalUrl,
    });
  }

  // Review and dictamen.
  say({
    kind: "review_started",
    who: anyOf(sinodales, team, directores, staff),
    title: "Comenzó la evaluación del protocolo",
    url: sinodalUrl,
  });
  say({
    kind: "review_resumed",
    who: anyOf(sinodales, staff),
    title: "Se reanudó la evaluación del protocolo",
    url: sinodalUrl,
  });
  say({ kind: "evaluation_uploaded", who: staff, title: "Un sinodal subió su evaluación" });
  say({
    kind: "evaluations_complete",
    who: staff,
    title: "Ya están las tres evaluaciones: falta el dictamen",
  });
  const everyone = anyOf(team, directores, sinodales);
  say({
    kind: "dictamen_approved",
    who: everyone,
    title: "Dictamen: el protocolo fue aprobado",
    url: sinodalUrl,
  });
  say({
    kind: "dictamen_rejected",
    who: everyone,
    title: (e) =>
      e.data.to === "CANCELED"
        ? "Dictamen: el protocolo fue cancelado"
        : "Dictamen: el protocolo debe reestructurarse",
    withReason: true,
    url: sinodalUrl,
  });
  say({
    kind: "restructured",
    who: anyOf(everyone, staff),
    title: "El protocolo reestructurado pasó a la segunda evaluación",
    url: sinodalUrl,
  });

  // Groups: placement and the start of a stage. The event carries the group's code and the stage.
  const where = (e: DomainEvent) => `${String(e.data.stage)} (grupo ${String(e.data.code)})`;
  const placed = anyOf(team, directores, only("seguimientoId"), only("titularId"));
  const placedTitle = (verb: string) => (e: DomainEvent, _actor: string, to: Recipient) =>
    to.userId === e.data.seguimientoId
      ? `Eres profesor de seguimiento de un protocolo en ${where(e)}`
      : to.userId === e.data.titularId
        ? `Un protocolo ${verb} a tu grupo ${String(e.data.code)}`
        : `Tu protocolo ${verb} a ${where(e)}`;
  say({ kind: "group_assigned", who: placed, title: placedTitle("fue asignado") });
  say({ kind: "group_changed", who: placed, title: placedTitle("pasó") });
  say({
    kind: "group_removed",
    who: placed,
    title: (e, _actor, to) =>
      to.userId === e.data.seguimientoId || to.userId === e.data.titularId
        ? `Un protocolo ya no está en el grupo ${String(e.data.code)}`
        : `Tu protocolo ya no está asignado a un grupo`,
  });
  say({
    kind: "stage_started",
    who: anyOf(team, directores, sinodales, only("seguimientoId")),
    title: (e) => `Comenzó ${where(e)} del protocolo`,
  });
  say({
    kind: "stage_finalized",
    who: anyOf(team, directores, sinodales, only("seguimientoId"), only("titularId")),
    title: (e) => `Terminó ${where(e)} del protocolo`,
  });
  say({
    kind: "seguimiento_named",
    who: only("profesorId"),
    title: (e) => `Eres profesor de seguimiento de un protocolo en el grupo ${String(e.data.code)}`,
  });
  say({
    kind: "seguimiento_removed",
    who: only("profesorId"),
    title: (e) =>
      `Ya no eres profesor de seguimiento de un protocolo del grupo ${String(e.data.code)}`,
  });

  // Scheduled reminders (see `ProtocoloScanners`): once per slot, round and due date.
  const reminderKey = (e: DomainEvent) =>
    `${e.type}:${idOf(e)}:${String(e.data.slot)}:${String(e.data.round)}:${String(e.data.dueDate)}`;
  say({
    kind: "review_due",
    who: only("profesorId"),
    title: "Mañana vence tu evaluación de un protocolo",
    dedupe: reminderKey,
    url: sinodalUrl,
  });
  say({
    kind: "review_overdue",
    who: anyOf(only("profesorId"), staff),
    title: (e, _actor, to) =>
      to.userId === e.data.profesorId
        ? "Tu evaluación de un protocolo está vencida"
        : "Una evaluación de sinodal está vencida",
    dedupe: reminderKey,
    url: sinodalUrl,
  });
}
