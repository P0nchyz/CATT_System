import type { EjecucionRef } from "@CATT_System/contracts";
import { fromDbDate } from "../../shared/clock/index.js";
import type { Prisma } from "../../generated/prisma/client.js";

const userSelect = { name: true, lastName: true, secondLastName: true } as const;

/** What a protocolo's page needs to know about each of its executions. */
export const ejecucionInclude = {
  grupo: { include: { titular: { include: { user: { select: userSelect } } } } },
  seguimiento: { include: { user: { select: userSelect } } },
} satisfies Prisma.EjecucionInclude;
type EjecucionRow = Prisma.EjecucionGetPayload<{ include: typeof ejecucionInclude }>;

const person = (p: {
  userId: string;
  user: { name: string; lastName: string; secondLastName: string | null };
}) => ({
  userId: p.userId,
  name: p.user.name,
  lastName: p.user.lastName,
  secondLastName: p.user.secondLastName,
});

export const toEjecucionRef = (e: EjecucionRow): EjecucionRef => ({
  id: e.id,
  stage: e.stage.toLowerCase() as EjecucionRef["stage"],
  state: e.state.toLowerCase() as EjecucionRef["state"],
  grupo: {
    id: e.grupo.id,
    code: e.grupo.code,
    startsOn: fromDbDate(e.grupo.startsOn),
    endsOn: fromDbDate(e.grupo.endsOn),
    published: e.grupo.state === "PUBLISHED",
  },
  titular: person(e.grupo.titular),
  seguimiento: person(e.seguimiento),
});
