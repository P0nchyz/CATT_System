import { z } from "zod";
import { isoDateSchema } from "./calendar.js";
import { alumnoRefSchema } from "./protocolos.js";
import { ejecucionRefSchema, personRefSchema, trackSchema, ttStageSchema } from "./tt.js";

export const GRUPO_CODE_MAX = 20;
export const GRUPO_STATES = ["draft", "published"] as const;
export type GrupoState = (typeof GRUPO_STATES)[number];

const code = z.string().trim().min(1).max(GRUPO_CODE_MAX);

export const grupoInputSchema = z
  .object({
    /** Free text for now (e.g. "4CM11", "7AM1"), unique among all groups. */
    code,
    stage: ttStageSchema,
    periodoId: z.uuid(),
    startsOn: isoDateSchema,
    endsOn: isoDateSchema,
    titularId: z.uuid(),
  })
  .refine((v) => v.endsOn >= v.startsOn, {
    message: "La fecha final no puede ser anterior a la inicial",
    path: ["endsOn"],
  });
export type GrupoInput = z.infer<typeof grupoInputSchema>;

/** Edits: any subset. Stage, period and titular are locked once a protocolo is placed. */
export const updateGrupoRequestSchema = z
  .object({
    code,
    stage: ttStageSchema,
    periodoId: z.uuid(),
    startsOn: isoDateSchema,
    endsOn: isoDateSchema,
    titularId: z.uuid(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: "Nada que cambiar" });
export type UpdateGrupoRequest = z.infer<typeof updateGrupoRequestSchema>;

export const grupoSummarySchema = z.object({
  id: z.string(),
  code: z.string(),
  stage: ttStageSchema,
  state: z.enum(GRUPO_STATES),
  periodo: z.object({ id: z.string(), label: z.string() }),
  startsOn: isoDateSchema,
  endsOn: isoDateSchema,
  titular: personRefSchema,
  protocolos: z.number().int(),
});
export type GrupoSummary = z.infer<typeof grupoSummarySchema>;

export const grupoListQuerySchema = z.object({ periodoId: z.uuid().optional() });
export const grupoListSchema = z.object({ items: z.array(grupoSummarySchema) });
export type GrupoList = z.infer<typeof grupoListSchema>;

/** A protocolo in a group, with who follows it. */
export const grupoEjecucionSchema = z.object({
  id: z.string(),
  state: z.enum(["assigned", "in_progress", "finalized"]),
  seguimiento: personRefSchema,
  protocolo: z.object({
    id: z.string(),
    title: z.string(),
    publicId: z.string().nullable(),
    track: trackSchema,
    miembros: z.array(alumnoRefSchema),
  }),
});
export type GrupoEjecucion = z.infer<typeof grupoEjecucionSchema>;

export const grupoDetailSchema = grupoSummarySchema.extend({
  ejecuciones: z.array(grupoEjecucionSchema),
});
export type GrupoDetail = z.infer<typeof grupoDetailSchema>;

/** Place a protocolo (waiting to start its next stage) in a group. */
export const placeProtocoloRequestSchema = z.object({
  protocoloId: z.uuid(),
  seguimientoId: z.uuid(),
});
export type PlaceProtocoloRequest = z.infer<typeof placeProtocoloRequestSchema>;

/** Move a protocolo to another group of the same stage and/or change its seguimiento. */
export const updateEjecucionRequestSchema = z
  .object({ grupoId: z.uuid(), seguimientoId: z.uuid() })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: "Nada que cambiar" });
export type UpdateEjecucionRequest = z.infer<typeof updateEjecucionRequestSchema>;

/** Protocolos waiting for a group, and the stage each one needs. */
export const pendingPlacementSchema = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      publicId: z.string().nullable(),
      track: trackSchema,
      nextStage: ttStageSchema,
      miembros: z.array(alumnoRefSchema),
    }),
  ),
});
export type PendingPlacement = z.infer<typeof pendingPlacementSchema>;

export const profesorOptionsSchema = z.object({ items: z.array(personRefSchema) });
export type ProfesorOptions = z.infer<typeof profesorOptionsSchema>;

/** What a profesor follows: the groups they head and the protocolos they follow. */
export const myGruposSchema = z.object({
  titular: z.array(grupoSummarySchema),
  seguimiento: z.array(
    ejecucionRefSchema.extend({
      protocolo: z.object({ id: z.string(), title: z.string(), publicId: z.string().nullable() }),
    }),
  ),
});
export type MyGrupos = z.infer<typeof myGruposSchema>;
