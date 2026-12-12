import { z } from "zod";

export const academiaNombreSchema = z.string().trim().min(1).max(150);

/** `invited`: the profesor has no account yet. `disabled`: the account was disabled. */
export const PROFESOR_STATUSES = ["invited", "active", "disabled"] as const;

/** A profesor as shown inside academias and in the member/jefe pickers. */
export const profesorRefSchema = z.object({
  userId: z.string(),
  name: z.string(),
  lastName: z.string(),
  secondLastName: z.string().nullable(),
  status: z.enum(PROFESOR_STATUSES),
});
export type ProfesorRef = z.infer<typeof profesorRefSchema>;

/** `GET /profesores`: every profesor, for the pickers. Any logged-in user. */
export const profesorDirectorySchema = z.object({ items: z.array(profesorRefSchema) });
export type ProfesorDirectory = z.infer<typeof profesorDirectorySchema>;

export const createAcademiaRequestSchema = z.object({
  nombre: academiaNombreSchema,
  /** Optional first jefe; they are added as a member too. */
  jefeId: z.uuid().optional(),
});
export type CreateAcademiaRequest = z.infer<typeof createAcademiaRequestSchema>;

export const renameAcademiaRequestSchema = z.object({ nombre: academiaNombreSchema });

export const setJefeRequestSchema = z.object({ profesorId: z.uuid() });
export const addMiembroRequestSchema = z.object({ profesorId: z.uuid() });

export const academiaSummarySchema = z.object({
  id: z.string(),
  nombre: z.string(),
  /** null: no jefe. A jefe with status `disabled` is the cue for personal_CATT to replace them. */
  jefe: profesorRefSchema.nullable(),
  miembrosCount: z.number().int(),
});
export type AcademiaSummary = z.infer<typeof academiaSummarySchema>;

export const academiaListSchema = z.object({ items: z.array(academiaSummarySchema) });
export type AcademiaList = z.infer<typeof academiaListSchema>;

export const academiaDetailSchema = academiaSummarySchema.extend({
  miembros: z.array(profesorRefSchema),
  /** True when the caller is the jefe of this academia (may manage members). */
  canManageMembers: z.boolean(),
});
export type AcademiaDetail = z.infer<typeof academiaDetailSchema>;
