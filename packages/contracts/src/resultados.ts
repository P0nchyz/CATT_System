import { z } from "zod";
import { personRefSchema } from "./tt.js";

export const SEGUIMIENTO_GRADE_MAX = 2;
export const PRESENTATION_GRADE_MAX = 8;
export const PASSING_GRADE = 6;

/**
 * One alumno's result in a stage: the seguimiento grade (0 to 2) and the presentation grade
 * (0 to 8); the final grade is their sum (0 to 10) and passing is 6 or more. The final grade and the
 * result appear when the titular finalizes.
 */
export const resultadoLineSchema = z.object({
  alumno: personRefSchema,
  seguimiento: z.number().int().nullable(),
  presentation: z.number().int().nullable(),
  finalGrade: z.number().int().nullable(),
  passed: z.boolean().nullable(),
});
export type ResultadoLine = z.infer<typeof resultadoLineSchema>;

export const resultadosSchema = z.object({
  state: z.enum(["assigned", "in_progress", "finalized"]),
  /** The viewer enters the seguimiento grades (profesor de seguimiento, while the stage runs). */
  canGradeSeguimiento: z.boolean(),
  /** The viewer enters the presentation grades (a director, while the stage runs). */
  canGradePresentation: z.boolean(),
  /** The viewer is the titular and every alumno has both grades. */
  canFinalize: z.boolean(),
  /** The viewer is the titular (they see the lines even if some are missing). */
  isTitular: z.boolean(),
  /**
   * Seguimiento, directores, titular and personal see every alumno; an alumno only themself and only
   * after finalization; sinodales none.
   */
  lines: z.array(resultadoLineSchema),
});
export type Resultados = z.infer<typeof resultadosSchema>;

/** Either grade may be sent alone; each person enters the one they own. */
export const setResultadosRequestSchema = z.object({
  grades: z
    .array(
      z
        .object({
          alumnoId: z.uuid(),
          seguimiento: z.number().int().min(0).max(SEGUIMIENTO_GRADE_MAX).optional(),
          presentation: z.number().int().min(0).max(PRESENTATION_GRADE_MAX).optional(),
        })
        .refine((g) => g.seguimiento !== undefined || g.presentation !== undefined, {
          message: "Falta la calificación",
        }),
    )
    .min(1)
    .max(10),
});
export type SetResultadosRequest = z.infer<typeof setResultadosRequestSchema>;
