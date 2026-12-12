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

const limitSchema = z.number().int().min(0).max(100);

export const periodoInputSchema = z
  .object({
    year: z.number().int().min(2000).max(2200),
    term: z.union([z.literal(1), z.literal(2)]),
    startsOn: isoDateSchema,
    endsOn: isoDateSchema,
    /** Max protocolos one profesor can direct / evaluate. A new period copies the previous one's; the very first must set them. */
    maxDirectoresPorProfesor: limitSchema.optional(),
    maxSinodalesPorProfesor: limitSchema.optional(),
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
  maxDirectoresPorProfesor: z.number().int(),
  maxSinodalesPorProfesor: z.number().int(),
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

/**
 * `registration`: the window in which protocolos can be submitted (at most one per period).
 * `holiday`: a day that does not count as a working day.
 */
export const CALENDAR_EVENT_KINDS = ["informational", "registration", "holiday"] as const;
export type CalendarEventKind = (typeof CALENDAR_EVENT_KINDS)[number];

export const calendarEventInputSchema = z
  .object({
    title: z.string().trim().min(1).max(150),
    description: z.string().trim().max(1000).optional(),
    kind: z.enum(CALENDAR_EVENT_KINDS).default("informational"),
    startsOn: isoDateSchema,
    endsOn: isoDateSchema,
  })
  .refine(dateRange, RANGE_MESSAGE);
export type CalendarEventInput = z.input<typeof calendarEventInputSchema>;

export const calendarEventSchema = z.object({
  id: z.string(),
  periodoId: z.string(),
  title: z.string(),
  description: z.string().nullable(),
  kind: z.enum(CALENDAR_EVENT_KINDS),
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
