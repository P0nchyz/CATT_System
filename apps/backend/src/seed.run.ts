import { MessagingService } from "./domain/messaging/index.js";
import { PropuestaService } from "./domain/propuesta/index.js";
import { ProtocoloError, ProtocoloService } from "./domain/protocolo/index.js";
import {
  IdentityError,
  type IdentityService,
  type InvitationService,
} from "./domain/identity/index.js";
import type { AcademiaService } from "./domain/academia/index.js";
import type { CalendarService } from "./domain/calendar/index.js";

/** Same password for every sample account: this data is for development and demos only. */
export const SEED_PASSWORD = "seed-password-2026";
export const SEED_ACTOR = "seed";
export const SEED_ADMIN = "catt.staff";

export interface SeedDeps {
  identity: IdentityService;
  invitations: InvitationService;
  academias: AcademiaService;
  calendar: CalendarService;
  protocolos: ProtocoloService;
  propuestas: PropuestaService;
  messaging: MessagingService;
  /** Defaults to the current year; periods are laid out around it. */
  year?: number;
  out: (line: string) => void;
}

export class AlreadySeededError extends Error {
  constructor() {
    super(
      `Ya existen datos de ejemplo (la cuenta ${SEED_ADMIN}). Reinicia la base con ` +
        "`pnpm --filter @CATT_System/backend exec prisma migrate reset` antes de volver a ejecutar el seed.",
    );
  }
}

const PROFESORES = [
  { username: "prof.ruiz", name: "Laura", lastName: "Ruiz", secondLastName: "Mena" },
  { username: "prof.torres", name: "Miguel", lastName: "Torres", secondLastName: "Luna" },
  { username: "prof.vargas", name: "Elena", lastName: "Vargas", secondLastName: "Soto" },
  { username: "prof.ortega", name: "Raúl", lastName: "Ortega", secondLastName: "Díaz" },
  { username: "prof.paredes", name: "Sofía", lastName: "Paredes", secondLastName: "Ríos" },
  { username: "prof.bravo", name: "Tomás", lastName: "Bravo", secondLastName: "Gil" },
] as const;
type ProfUsername = (typeof PROFESORES)[number]["username"];

const ACTIVE_ALUMNOS = [
  { boleta: "2021630101", name: "Ana", lastName: "Beltrán", secondLastName: "Cruz" },
  { boleta: "2021630102", name: "Diego", lastName: "Herrera", secondLastName: "Pino" },
  { boleta: "2021630103", name: "Valeria", lastName: "Núñez", secondLastName: "Ortiz" },
];
const PENDING_ALUMNOS = [
  { boleta: "2021630201", name: "Jorge", lastName: "Salinas", secondLastName: "Roa" },
  { boleta: "2021630202", name: "Camila", lastName: "Rojas", secondLastName: "Vidal" },
];
const DENIED_ALUMNO = {
  boleta: "2021630301",
  name: "Pablo",
  lastName: "Medina",
  secondLastName: "Lara",
};

/** Month-day layout of a school year; the same shape is reused for every period. */
const TERMS = {
  1: {
    startsOn: "01-19",
    endsOn: "06-12",
    events: [
      ["Inicio de clases", "01-19", "01-19", "informational"],
      ["Registro de protocolos", "02-16", "02-27", "registration"],
      ["Suspensión de labores", "03-16", "03-16", "holiday"],
      ["Semana Santa", "03-30", "04-03", "holiday"],
      ["Entrega final", "06-01", "06-05", "informational"],
    ],
  },
  2: {
    startsOn: "08-10",
    endsOn: "12-04",
    events: [
      ["Inicio de clases", "08-10", "08-10", "informational"],
      ["Registro de protocolos", "09-07", "09-18", "registration"],
      ["Día de muertos", "11-02", "11-02", "holiday"],
      ["Entrega final", "11-23", "11-27", "informational"],
    ],
  },
} as const;

/**
 * Sample data for development and demos, created through the domain services so every rule
 * and audit entry applies exactly as in real use. Not idempotent: it refuses to run twice.
 */
export async function runSeed(deps: SeedDeps) {
  const { identity, invitations, academias, calendar, protocolos, propuestas, messaging, out } =
    deps;
  const year = deps.year ?? new Date().getFullYear();

  const seeded = await identity.findPersonalCattByUsername(SEED_ADMIN).then(
    () => true,
    (e: unknown) => {
      if (e instanceof IdentityError && e.code === "not_found") return false;
      throw e;
    },
  );
  if (seeded) throw new AlreadySeededError();

  const accounts: [type: string, username: string, who: string][] = [];

  // Personal CATT
  await identity.createPersonalCatt(SEED_ACTOR, {
    username: SEED_ADMIN,
    name: "Carmen",
    lastName: "Salas",
    password: SEED_PASSWORD,
  });
  accounts.push(["personal_catt", SEED_ADMIN, "Carmen Salas"]);

  // Profesores with an account (invitation issued and accepted), plus one still invited.
  const profId = {} as Record<ProfUsername, string>;
  for (const p of PROFESORES) {
    const user = await identity.createProfesor(SEED_ACTOR, p);
    const invite = await invitations.issue(SEED_ACTOR, user.id, "INVITE");
    await invitations.accept({
      token: invite.token,
      username: p.username,
      password: SEED_PASSWORD,
    });
    profId[p.username] = user.id;
    accounts.push(["profesor", p.username, `${p.name} ${p.lastName}`]);
  }
  const pending = await identity.createProfesor(SEED_ACTOR, {
    name: "Hugo",
    lastName: "Cano",
    secondLastName: "Vela",
  });
  const link = await invitations.issue(SEED_ACTOR, pending.id, "INVITE");

  // Academias: each jefe also becomes a member; only a jefe adds the other members.
  const software = await academias.create(SEED_ACTOR, {
    nombre: "Ingeniería de Software",
    jefeId: profId["prof.ruiz"],
  });
  const redes = await academias.create(SEED_ACTOR, {
    nombre: "Redes y Seguridad",
    jefeId: profId["prof.torres"],
  });
  const datos = await academias.create(SEED_ACTOR, {
    nombre: "Ciencia de Datos",
    jefeId: profId["prof.paredes"],
  });
  await academias.addMiembro(profId["prof.ruiz"], software.id, profId["prof.vargas"]);
  await academias.addMiembro(profId["prof.ruiz"], software.id, profId["prof.ortega"]);
  await academias.addMiembro(profId["prof.torres"], redes.id, profId["prof.ortega"]);
  await academias.addMiembro(profId["prof.torres"], redes.id, profId["prof.bravo"]);
  await academias.addMiembro(profId["prof.paredes"], datos.id, profId["prof.vargas"]);
  // A disabled profesor stays a member (and is flagged in the UI).
  await identity.disable(SEED_ACTOR, profId["prof.bravo"]);

  // Alumnos: active, pending review and denied.
  const alumno = (a: (typeof ACTIVE_ALUMNOS)[number]) =>
    identity.registerAlumno({
      numeroBoleta: a.boleta,
      name: a.name,
      lastName: a.lastName,
      secondLastName: a.secondLastName,
      email: `${a.boleta}@alumno.example`,
      phone: `55${a.boleta.slice(2)}`,
      password: SEED_PASSWORD,
    });
  const alumnoIds: Record<string, string> = {};
  for (const a of ACTIVE_ALUMNOS) {
    const { id } = await alumno(a);
    await identity.approveAlumno(SEED_ACTOR, id);
    alumnoIds[a.boleta] = id;
    accounts.push(["alumno", a.boleta, `${a.name} ${a.lastName}`]);
  }
  for (const a of PENDING_ALUMNOS) {
    await alumno(a);
    accounts.push(["alumno (pendiente)", a.boleta, `${a.name} ${a.lastName}`]);
  }
  await identity.denyAlumno(
    SEED_ACTOR,
    (await alumno(DENIED_ALUMNO)).id,
    "No se encontró la boleta en el padrón",
  );
  accounts.push(["alumno (rechazado)", DENIED_ALUMNO.boleta, "Pablo Medina"]);

  // Calendar: last year's second term, both of this year, and next year's first, so there is
  // always a past, a current-or-gap and a future period around today.
  const periods: [number, 1 | 2][] = [
    [year - 1, 2],
    [year, 1],
    [year, 2],
    [year + 1, 1],
  ];
  let first = true;
  for (const [y, term] of periods) {
    const t = TERMS[term];
    const id = await calendar.create(SEED_ACTOR, {
      year: y,
      term,
      startsOn: `${y}-${t.startsOn}`,
      endsOn: `${y}-${t.endsOn}`,
      // First period sets them; the next ones copy (see CalendarService).
      ...(first && { maxDirectoresPorProfesor: 5, maxSinodalesPorProfesor: 5 }),
    });
    first = false;
    for (const [title, from, to, kind] of t.events) {
      await calendar.addEvent(SEED_ACTOR, id, {
        title,
        kind,
        startsOn: `${y}-${from}`,
        endsOn: `${y}-${to}`,
      });
    }
  }

  // A draft with two members, one invitation pending and a director when a period is current
  // (no formato: the seed does not touch file storage).
  const [ana, diego, valeria] = ACTIVE_ALUMNOS.map((a) => alumnoIds[a.boleta]!);
  const draftId = await protocolos.create(ana!, {
    title: "Sistema de riego automatizado",
    description: "Riego con sensores de humedad y control remoto.",
  });
  await protocolos.invite(ana!, draftId, diego!);
  await protocolos.acceptInvitation(diego!, draftId);
  await protocolos.invite(ana!, draftId, valeria!);
  try {
    await protocolos.setDirectores(ana!, draftId, [
      { type: "profesor", userId: profId["prof.torres"]! },
    ]);
  } catch (error) {
    if (!(error instanceof ProtocoloError)) throw error; // no period today: left without director
  }

  // Two proposals of a profesor; a student has an inquiry waiting on the first.
  const robot = await propuestas.create(profId["prof.torres"]!, {
    title: "Robot recolector de residuos",
    description: "Robot móvil que clasifica residuos en el campus.",
  });
  await propuestas.create(profId["prof.torres"]!, { title: "Monitor de calidad del aire" });
  await propuestas.inquire(
    valeria!,
    robot,
    "Me interesa la robótica móvil y ya tengo experiencia con ROS.",
  );

  // The profesor accepts it: a conversation opens and they exchange a couple of messages.
  const [consulta] = await propuestas.myConsultas(valeria!);
  await propuestas.accept(profId["prof.torres"]!, robot, consulta!.id);
  const [conversation] = (await messaging.mine({ userId: valeria!, type: "ALUMNO" })).items;
  await messaging.send(profId["prof.torres"]!, conversation!.id, {
    body: "Hola Valeria, cuéntame qué experiencia tienes.",
    archivoIds: [],
  });
  await messaging.send(valeria!, conversation!.id, {
    body: "Trabajé con ROS en un curso y tengo un prototipo con Arduino.",
    archivoIds: [],
  });

  out("Datos de ejemplo creados.");
  out("");
  out(`Contraseña de todas las cuentas: ${SEED_PASSWORD}`);
  out("");
  for (const [type, username, who] of accounts) {
    out(`  ${type.padEnd(20)} ${username.padEnd(14)} ${who}`);
  }
  out("");
  out(`Invitación pendiente (Hugo Cano, sin cuenta): /invitacion#${link.token}`);
  out(`Periodos: ${periods.map(([y, t]) => `${y}/${t}`).join(", ")}`);
  return { accounts: accounts.length, link: `/invitacion#${link.token}` };
}
