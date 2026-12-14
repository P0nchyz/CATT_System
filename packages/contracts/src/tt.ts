import { z } from "zod";
import { isoDateSchema } from "./calendar.js";

/** The stages a protocolo runs after it is approved. */
export const TT_STAGES = ["tt_i", "tt_ii", "tt_r"] as const;
export type TtStage = (typeof TT_STAGES)[number];
export const ttStageSchema = z.enum(TT_STAGES);

/** `recovery` students came from a failed TT-II or TT-R; everyone else is `normal`. Derived. */
export const TRACKS = ["normal", "recovery"] as const;
export type Track = (typeof TRACKS)[number];
export const trackSchema = z.enum(TRACKS);

export const EJECUCION_STATES = ["assigned", "in_progress", "finalized"] as const;
export type EjecucionState = (typeof EJECUCION_STATES)[number];

export const personRefSchema = z.object({
  userId: z.string(),
  name: z.string(),
  lastName: z.string(),
  secondLastName: z.string().nullable(),
});
export type PersonRef = z.infer<typeof personRefSchema>;

/** A person with their photo (`/archivos/:id`); null where the viewer may not see the profile. */
export const personPhotoSchema = personRefSchema.extend({ avatarId: z.string().nullable() });
export type PersonPhoto = z.infer<typeof personPhotoSchema>;

/** A protocolo's run of one stage, as the protocolo's own page shows it. */
export const ejecucionRefSchema = z.object({
  id: z.string(),
  stage: ttStageSchema,
  state: z.enum(EJECUCION_STATES),
  grupo: z.object({
    id: z.string(),
    code: z.string(),
    startsOn: isoDateSchema,
    endsOn: isoDateSchema,
    published: z.boolean(),
  }),
  titular: personRefSchema,
  seguimiento: personRefSchema,
});
export type EjecucionRef = z.infer<typeof ejecucionRefSchema>;
