import { z } from "zod";
import { archivoSchema } from "./archivos.js";
import { boletaSchema, phoneSchema } from "./identity.js";
import { ejecucionRefSchema, personPhotoSchema, trackSchema } from "./tt.js";

export const PROTOCOLO_TITLE_MAX = 200;
export const PROTOCOLO_DESCRIPTION_MAX = 4000;
export const MAX_DIRECTORES = 2;

export const PROTOCOLO_STATES = [
  "draft",
  "format_check",
  "academy_approved",
  "sinodal_selection",
  "in_evaluation",
  "awaiting_dictamen",
  "restructuring",
  "awaiting_start",
  "group_assigned",
  "tt_i",
  "tt_ii",
  "tt_r",
  "closed",
  "canceled",
] as const;
export type ProtocoloState = (typeof PROTOCOLO_STATES)[number];

/**
 * The normal path of a protocolo as ordered phases; several states share one. `canceled` is
 * outside the path. Every other state belongs to exactly one phase.
 */
export const PROTOCOLO_PHASES = [
  { id: "draft", states: ["draft"] },
  { id: "format", states: ["format_check"] },
  { id: "sinodales", states: ["academy_approved", "sinodal_selection"] },
  { id: "evaluation", states: ["in_evaluation", "awaiting_dictamen", "restructuring"] },
  { id: "start", states: ["awaiting_start", "group_assigned"] },
  { id: "execution", states: ["tt_i", "tt_ii", "tt_r"] },
  { id: "closed", states: ["closed"] },
] as const satisfies readonly { id: string; states: readonly ProtocoloState[] }[];

/** Index of the phase a state belongs to; -1 for a canceled protocolo. */
export const protocoloPhaseIndex = (state: ProtocoloState) =>
  PROTOCOLO_PHASES.findIndex((p) => (p.states as readonly string[]).includes(state));

const title = z.string().trim().min(1).max(PROTOCOLO_TITLE_MAX);
const description = z.string().trim().max(PROTOCOLO_DESCRIPTION_MAX);

/**
 * A draft is created either from scratch (title required) or from a profesor's proposal the
 * student was selected for: then title and description are copied from it unless given.
 */
export const createProtocoloRequestSchema = z
  .object({
    title: title.optional(),
    description: description.optional(),
    propuestaId: z.uuid().optional(),
  })
  .refine((v) => v.title !== undefined || v.propuestaId !== undefined, {
    message: "Falta el título",
    path: ["title"],
  });

export type CreateProtocoloRequest = z.infer<typeof createProtocoloRequestSchema>;

export const updateProtocoloRequestSchema = z
  .object({ title: title.optional(), description: description.optional() })
  .refine((v) => v.title !== undefined || v.description !== undefined, {
    message: "Nada que actualizar",
  });

export const setFormatoRequestSchema = z.object({ archivoId: z.uuid() });

export const DIRECTOR_TYPES = ["profesor", "externo", "solicitud"] as const;
export type DirectorType = (typeof DIRECTOR_TYPES)[number];

/** Professional licence number: 7 to 8 digits. */
export const cedulaSchema = z
  .string()
  .trim()
  .regex(/^\d{7,8}$/);
export const publicIdSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-[A-Z]\d{3}$/);

const accountDirectorSchema = z.object({
  type: z.enum(["profesor", "externo"]),
  userId: z.uuid(),
});
/** A director_externo with no account: data and two PDFs (uploaded through POST /archivos). */
export const solicitudInputSchema = z.object({
  type: z.literal("solicitud"),
  name: z.string().trim().min(1).max(100),
  lastName: z.string().trim().min(1).max(100),
  secondLastName: z.string().trim().max(100).optional(),
  email: z.string().trim().toLowerCase().pipe(z.email()),
  phone: phoneSchema,
  cedula: cedulaSchema,
  cvArchivoId: z.uuid(),
  cedulaArchivoId: z.uuid(),
});
export const directorInputSchema = z.union([accountDirectorSchema, solicitudInputSchema]);
export const setDirectoresRequestSchema = z.object({
  directores: z.array(directorInputSchema).max(MAX_DIRECTORES),
});
export type DirectorInput = z.infer<typeof directorInputSchema>;
export type SolicitudInput = z.infer<typeof solicitudInputSchema>;

export const inviteAlumnoRequestSchema = z.object({ alumnoId: z.uuid() });
export const leaveProtocoloRequestSchema = z.object({ confirm: z.boolean().default(false) });
export const searchAlumnosQuerySchema = z.object({ q: z.string().trim().min(3).max(60) });

const personFields = {
  userId: z.string(),
  name: z.string(),
  lastName: z.string(),
  secondLastName: z.string().nullable(),
};

export const alumnoRefSchema = z.object({
  ...personFields,
  numeroBoleta: boletaSchema,
  avatarId: z.string().nullable(),
});
export type AlumnoRef = z.infer<typeof alumnoRefSchema>;

export const directorSchema = z.object({
  position: z.number().int(),
  type: z.enum(DIRECTOR_TYPES),
  /** Null for a request: that person has no user yet. */
  userId: z.string().nullable(),
  name: z.string(),
  lastName: z.string(),
  secondLastName: z.string().nullable(),
  /** Null for a request and where the viewer may not see the profile. */
  avatarId: z.string().nullable(),
  /** Only for a request. */
  solicitud: z
    .object({
      email: z.string(),
      phone: z.string(),
      cedula: z.string(),
      cv: archivoSchema,
      cedulaFile: archivoSchema,
    })
    .nullable(),
});
export type Director = z.infer<typeof directorSchema>;

export const protocoloEventoSchema = z.object({
  at: z.string(),
  kind: z.string(),
  fromState: z.enum(PROTOCOLO_STATES).nullable(),
  toState: z.enum(PROTOCOLO_STATES).nullable(),
  reason: z.string().nullable(),
});
export type ProtocoloEvento = z.infer<typeof protocoloEventoSchema>;

export const SINODAL_SLOTS = [1, 2, 3] as const;

/** One of the three sinodal places. Shown to personal, the jefes and the slot's own profesores. */
export const sinodalSlotSchema = z.object({
  slot: z.number().int(),
  academia: z.object({ id: z.string(), nombre: z.string() }).nullable(),
  published: z.boolean(),
  sinodal: personPhotoSchema.nullable(),
  /** Only for personal and the academia's jefe. */
  volunteers: z.array(personPhotoSchema),
  /** Last working day to evaluate (`YYYY-MM-DD`); null before the clock starts. */
  dueDate: z.string().nullable(),
  /** The due date has passed and this round's evaluation is not in. Flagged to the academia. */
  overdue: z.boolean(),
  /** This round's evaluation was uploaded. */
  evaluated: z.boolean(),
});
export type SinodalSlot = z.infer<typeof sinodalSlotSchema>;

export const EVALUATION_VERDICTS = ["approve", "reject"] as const;
export const evaluacionSchema = z.object({
  slot: z.number().int(),
  round: z.number().int(),
  verdict: z.enum(EVALUATION_VERDICTS),
  sinodal: personPhotoSchema,
  archivo: archivoSchema,
});
export type Evaluacion = z.infer<typeof evaluacionSchema>;

export const dictamenSchema = z.object({
  round: z.number().int(),
  approved: z.boolean(),
  reason: z.string().nullable(),
  archivo: archivoSchema,
});
export type Dictamen = z.infer<typeof dictamenSchema>;

export const evaluateRequestSchema = z.object({
  archivoId: z.uuid(),
  verdict: z.enum(EVALUATION_VERDICTS),
});
export const dictamenRequestSchema = z.object({
  archivoId: z.uuid(),
  reason: z.string().trim().max(2000).optional(),
});

export const protocoloDetailSchema = z.object({
  id: z.string(),
  title: z.string(),
  description: z.string(),
  state: z.enum(PROTOCOLO_STATES),
  /** `recovery` when its students come from a failed TT-II or TT-R (they all share a track). */
  track: trackSchema,
  /** The stages it has been placed in, oldest first. */
  ejecuciones: z.array(ejecucionRefSchema),
  round: z.number().int(),
  publicId: z.string().nullable(),
  /** The profesor proposal this draft implements. */
  propuesta: z.object({ id: z.string(), title: z.string() }).nullable(),
  periodo: z.object({ id: z.string(), label: z.string() }).nullable(),
  formato: archivoSchema.nullable(),
  miembros: z.array(alumnoRefSchema),
  /** Only visible to members. */
  invitaciones: z.array(alumnoRefSchema),
  directores: z.array(directorSchema),
  timeline: z.array(protocoloEventoSchema),
  /** Empty for students and directores. */
  sinodales: z.array(sinodalSlotSchema),
  /** Sinodales see them once they have uploaded theirs (earlier rounds too); personal always. */
  evaluaciones: z.array(evaluacionSchema),
  /** The results, visible to students, directores, sinodales and personal. */
  dictamenes: z.array(dictamenSchema),
  /** The viewer is a sinodal who can still upload this round's evaluation. */
  canEvaluate: z.boolean(),
  /** Students may change title, description and formato (state restructuring). */
  canRestructure: z.boolean(),
  /** The viewer is one of the students. */
  isMember: z.boolean(),
  /** What personal would pre-fill when approving the format; only for personal, in format_check. */
  suggestedPublicId: z.string().nullable(),
  /** Members may edit while the protocolo is a draft. */
  canEdit: z.boolean(),
});
export type ProtocoloDetail = z.infer<typeof protocoloDetailSchema>;

export const myProtocoloSchema = z.object({ protocolo: protocoloDetailSchema.nullable() });

export const protocoloSummarySchema = z.object({
  id: z.string(),
  title: z.string(),
  state: z.enum(PROTOCOLO_STATES),
  track: trackSchema,
  publicId: z.string().nullable(),
  miembros: z.array(alumnoRefSchema),
});
export const protocoloSummaryListSchema = z.object({ items: z.array(protocoloSummarySchema) });
export type ProtocoloSummaryList = z.infer<typeof protocoloSummaryListSchema>;

export const protocoloInvitationSchema = z.object({
  protocoloId: z.string(),
  title: z.string(),
  invitedBy: z.object(personFields),
  createdAt: z.string(),
});
export const protocoloInvitationListSchema = z.object({
  items: z.array(protocoloInvitationSchema),
});
export type ProtocoloInvitationList = z.infer<typeof protocoloInvitationListSchema>;

export const alumnoSearchSchema = z.object({ items: z.array(alumnoRefSchema) });
export type AlumnoSearch = z.infer<typeof alumnoSearchSchema>;

/** A profesor a student may pick as director; `atLimit` ones are shown greyed out. */
export const profesorChoiceSchema = z.object({ ...personFields, atLimit: z.boolean() });
export const profesorChoiceListSchema = z.object({
  /** Null when no period is current: nobody can be chosen then. */
  periodoLabel: z.string().nullable(),
  items: z.array(profesorChoiceSchema),
});
export type ProfesorChoiceList = z.infer<typeof profesorChoiceListSchema>;

/** An approved externo that students can pick. */
export const externoChoiceSchema = z.object({
  userId: z.string(),
  name: z.string(),
  lastName: z.string(),
  secondLastName: z.string().nullable(),
  email: z.string().nullable(),
});
export const externoChoiceListSchema = z.object({ items: z.array(externoChoiceSchema) });
export type ExternoChoiceList = z.infer<typeof externoChoiceListSchema>;
export const externoLookupQuerySchema = z.object({ cedula: cedulaSchema });
export const externoLookupSchema = z.object({ externo: externoChoiceSchema.nullable() });
export type ExternoLookup = z.infer<typeof externoLookupSchema>;

export const approveFormatRequestSchema = z.object({ publicId: publicIdSchema });
export const rejectFormatRequestSchema = z.object({ reason: z.string().trim().min(1).max(2000) });
export const protocoloListQuerySchema = z.object({ state: z.enum(PROTOCOLO_STATES).optional() });

export const setSlotAcademiaRequestSchema = z.object({ academiaId: z.uuid() });
export const assignSinodalRequestSchema = z.object({ profesorId: z.uuid() });

/** A slot as a profesor sees it in their sinodal queue. */
export const sinodalQueueItemSchema = z.object({
  protocoloId: z.string(),
  title: z.string(),
  publicId: z.string().nullable(),
  slot: z.number().int(),
  academia: z.object({ id: z.string(), nombre: z.string() }),
  published: z.boolean(),
  sinodal: personPhotoSchema.nullable(),
  volunteers: z.array(personPhotoSchema),
  /** The viewer heads this slot's academia. */
  isJefe: z.boolean(),
  /** The viewer is this slot's sinodal. */
  isSinodal: z.boolean(),
  /** The viewer is the sinodal and may still upload this round's evaluation. */
  canEvaluate: z.boolean(),
  /** The viewer has offered to take this slot. */
  volunteered: z.boolean(),
  /** The viewer may offer: published, empty, in the academia, not a director, under the limit. */
  canVolunteer: z.boolean(),
  /** The viewer is already at the period's limit. */
  atLimit: z.boolean(),
  state: z.enum(PROTOCOLO_STATES),
  dueDate: z.string().nullable(),
  /** Past due without an evaluation: the jefe may remove the sinodal. */
  overdue: z.boolean(),
  evaluated: z.boolean(),
});
export const sinodalQueueSchema = z.object({ items: z.array(sinodalQueueItemSchema) });
export type SinodalQueue = z.infer<typeof sinodalQueueSchema>;
