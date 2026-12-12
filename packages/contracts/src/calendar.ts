import { z } from "zod";

/** Every calendar date in the system ("today", period bounds, events) is in this zone. */
export const INSTITUTION_TIME_ZONE = "America/Mexico_City";

/** Calendar day, `YYYY-MM-DD`. */
export const isoDateSchema = z.iso.date();

const dateRange = <T extends { startsOn: string; endsOn: string }>(v: T) => v.endsOn >= v.startsOn;
const RANGE_MESSAGE = {
  message: "La fecha final no puede ser anterior a la inicial",
  path: ["endsOn"],
};

export const PERIODO_TERMS = [1, 2] as const;

/** Label of a period, e.g. `2026/1`. */
export const periodoLabel = (year: number, term: number) => `${year}/${term}`;

export const periodoInputSchema = z
  .object({
    year: z.number().int().min(2000).max(2200),
    term: z.union([z.literal(1), z.literal(2)]),
    startsOn: isoDateSchema,
    endsOn: isoDateSchema,
  })
  .refine(dateRange, RANGE_MESSAGE);
export type PeriodoInput = z.infer<typeof periodoInputSchema>;

export const PERIODO_STATES = ["past", "current", "future"] as const;

export const periodoSchema = z.object({
  id: z.string(),
  label: z.string(),
  year: z.number().int(),
  term: z.number().int(),
  startsOn: isoDateSchema,
  endsOn: isoDateSchema,
  /** Relative to the system's "today" (which may be simulated). */
  state: z.enum(PERIODO_STATES),
});
export type Periodo = z.infer<typeof periodoSchema>;

export const periodoListSchema = z.object({ items: z.array(periodoSchema) });
export type PeriodoList = z.infer<typeof periodoListSchema>;

/** `GET /periodos/current`: `current` is null in a gap, and `next` is the one that follows. */
export const currentPeriodoSchema = z.object({
  today: isoDateSchema,
  current: periodoSchema.nullable(),
  next: periodoSchema.nullable(),
});
export type CurrentPeriodo = z.infer<typeof currentPeriodoSchema>;

export const calendarEventInputSchema = z
  .object({
    title: z.string().trim().min(1).max(150),
    description: z.string().trim().max(1000).optional(),
    startsOn: isoDateSchema,
    endsOn: isoDateSchema,
  })
  .refine(dateRange, RANGE_MESSAGE);
export type CalendarEventInput = z.infer<typeof calendarEventInputSchema>;

export const calendarEventSchema = z.object({
  id: z.string(),
  periodoId: z.string(),
  title: z.string(),
  description: z.string().nullable(),
  startsOn: isoDateSchema,
  endsOn: isoDateSchema,
});
export type CalendarEvent = z.infer<typeof calendarEventSchema>;

export const periodoDetailSchema = periodoSchema.extend({
  events: z.array(calendarEventSchema),
});
export type PeriodoDetail = z.infer<typeof periodoDetailSchema>;

/** `GET /clock`. `simulated`: an admin moved "today" for a demo. */
export const clockSchema = z.object({
  today: isoDateSchema,
  simulated: z.boolean(),
  /** Whether this deployment lets personal_CATT simulate the date (`DEMO_CLOCK`). */
  demoEnabled: z.boolean(),
});
export type Clock = z.infer<typeof clockSchema>;

export const setClockRequestSchema = z.object({ date: isoDateSchema });
