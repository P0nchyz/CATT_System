import { z } from "zod";
import { isoDateSchema } from "./calendar.js";
import { ttStageSchema, TRACKS } from "./tt.js";

/** What personal can set on a profesor's or alumno's account. */
export const ACCOUNT_STATES = ["active", "disabled"] as const;
export const setAccountStateRequestSchema = z.object({ status: z.enum(ACCOUNT_STATES) });
export type SetAccountStateRequest = z.infer<typeof setAccountStateRequestSchema>;

/** What a profesor is still responsible for: shown before disabling or replacing them. */
export const RESPONSIBILITY_KINDS = ["titular", "seguimiento", "director", "sinodal"] as const;
export const responsibilitySchema = z.object({
  kind: z.enum(RESPONSIBILITY_KINDS),
  protocolo: z.object({ id: z.string(), title: z.string(), publicId: z.string().nullable() }),
  /** The stage they act in, for titular and seguimiento. */
  ejecucionId: z.string().nullable(),
  grupo: z.string().nullable(),
  stage: ttStageSchema.nullable(),
});
export type Responsibility = z.infer<typeof responsibilitySchema>;
export const responsibilitiesSchema = z.object({ items: z.array(responsibilitySchema) });
export type Responsibilities = z.infer<typeof responsibilitiesSchema>;

export const alumnoListQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  status: z.enum(["pending_review", "active", "disabled", "denied"]).optional(),
  track: z.enum(TRACKS).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  after: z.uuid().optional(),
});

const alumnoBase = {
  userId: z.string(),
  name: z.string(),
  lastName: z.string(),
  secondLastName: z.string().nullable(),
  numeroBoleta: z.string(),
  status: z.enum(["pending_review", "active", "disabled", "denied"]),
  /** Recovery when their latest finalized attempt is a failed TT-II or TT-R. */
  track: z.enum(TRACKS),
  /** The protocolo they are a member of now. */
  protocolo: z
    .object({
      id: z.string(),
      title: z.string(),
      publicId: z.string().nullable(),
      state: z.string(),
    })
    .nullable(),
  /** The stage that is running or about to start. */
  stage: ttStageSchema.nullable(),
};
export const alumnoRowSchema = z.object(alumnoBase);
export type AlumnoRow = z.infer<typeof alumnoRowSchema>;
export const alumnoPageSchema = z.object({
  items: z.array(alumnoRowSchema),
  nextCursor: z.string().nullable(),
});
export type AlumnoPage = z.infer<typeof alumnoPageSchema>;

export const attemptSchema = z.object({
  ejecucionId: z.string(),
  stage: ttStageSchema,
  state: z.enum(["assigned", "in_progress", "finalized"]),
  grupo: z.string(),
  periodo: z.string(),
  seguimiento: z.number().int().nullable(),
  presentation: z.number().int().nullable(),
  finalGrade: z.number().int().nullable(),
  passed: z.boolean().nullable(),
  finalizedOn: isoDateSchema.nullable(),
  protocolo: z.object({ id: z.string(), title: z.string() }),
});
export const alumnoProgressSchema = z.object({
  ...alumnoBase,
  /** Oldest first. */
  attempts: z.array(attemptSchema),
});
export type AlumnoProgress = z.infer<typeof alumnoProgressSchema>;

/** Personal puts someone else in the place of a director or of a group's titular. */
export const replaceDirectorRequestSchema = z.object({
  type: z.enum(["profesor", "externo"]),
  userId: z.uuid(),
});
export type ReplaceDirectorRequest = z.infer<typeof replaceDirectorRequestSchema>;
export const replaceTitularRequestSchema = z.object({ titularId: z.uuid() });
export type ReplaceTitularRequest = z.infer<typeof replaceTitularRequestSchema>;
