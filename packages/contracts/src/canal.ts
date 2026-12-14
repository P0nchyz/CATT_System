import { z } from "zod";
import { archivoSchema } from "./archivos.js";
import { isoDateSchema } from "./calendar.js";
import { TT_ROLES } from "./roles.js";
import { ejecucionRefSchema, personRefSchema } from "./tt.js";

export const CANAL_TITLE_MAX = 150;
export const CANAL_BODY_MAX = 4000;
export const CANAL_COMMENT_MAX = 2000;
export const MAX_CANAL_ATTACHMENTS = 5;

/** What a person can be in a channel: an alumno of the protocolo, or one of the TT roles. */
export const CANAL_ROLES = ["alumno", ...TT_ROLES] as const;
export type CanalRole = (typeof CANAL_ROLES)[number];

/**
 * Who can publish: everyone but the sinodales. Alumnos publish announcements and meetings; only
 * the directores, seguimiento and titular also publish assignments.
 */
export const CANAL_PUBLISHER_ROLES = [
  "alumno",
  "director",
  "profesor_seguimiento",
  "profesor_titular",
] as const;

/** The roles an author may show or hide a publication from (the alumnos always see it). */
export const audienceSchema = z.array(z.enum(TT_ROLES)).max(TT_ROLES.length);

const title = z.string().trim().min(1).max(CANAL_TITLE_MAX);
const body = z.string().trim().min(1).max(CANAL_BODY_MAX);

export const CANAL_ITEM_KINDS = ["announcement", "assignment", "meeting"] as const;
export const ATTENDANCE_STATUSES = ["present", "absent", "excused"] as const;
export const MEETING_PLACE_MAX = 200;
const timeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Hora HH:MM");
const place = z.string().trim().max(MEETING_PLACE_MAX);
/** Who is invited to a meeting: every person holding one of these roles (any role). */
const invitedSchema = z.array(z.enum(CANAL_ROLES)).min(1).max(CANAL_ROLES.length);
export const MAX_RUBRIC_CRITERIA = 20;
export const MAX_POINTS = 1000;
export const SUBMISSION_TEXT_MAX = 4000;
export const GRADE_COMMENT_MAX = 1000;

const points = z.number().int().min(0).max(MAX_POINTS);

export const rubricCriterionInputSchema = z.object({
  title: z.string().trim().min(1).max(100),
  maxPoints: z.number().int().min(1).max(MAX_POINTS),
});

/**
 * A new publication, visible to every role unless narrowed: an announcement, or an assignment
 * (`dueOn`; `maxPoints` or a `rubric`, whose criteria add up to the maximum).
 */
export const createCanalItemRequestSchema = z
  .object({
    kind: z.enum(CANAL_ITEM_KINDS).default("announcement"),
    title,
    body,
    archivoIds: z.array(z.uuid()).max(MAX_CANAL_ATTACHMENTS).default([]),
    visibleRoles: audienceSchema.default([...TT_ROLES]),
    dueOn: isoDateSchema.optional(),
    maxPoints: z.number().int().min(1).max(MAX_POINTS).optional(),
    rubric: z.array(rubricCriterionInputSchema).min(1).max(MAX_RUBRIC_CRITERIA).optional(),
    heldOn: isoDateSchema.optional(),
    heldAt: timeSchema.optional(),
    place: place.optional(),
    invitedRoles: invitedSchema.optional(),
  })
  .superRefine((v, ctx) => {
    const extras = v.dueOn !== undefined || v.maxPoints !== undefined || v.rubric !== undefined;
    if (v.kind !== "assignment" && extras) {
      ctx.addIssue({ code: "custom", message: "Solo las tareas llevan fecha, puntos o rúbrica" });
    }
    const meeting =
      v.heldOn !== undefined ||
      v.heldAt !== undefined ||
      v.place !== undefined ||
      v.invitedRoles !== undefined;
    if (v.kind !== "meeting" && meeting) {
      ctx.addIssue({ code: "custom", message: "Solo las reuniones llevan día, hora o lugar" });
    }
    if (v.kind === "meeting" && (v.heldOn === undefined || v.heldAt === undefined)) {
      ctx.addIssue({ code: "custom", message: "Una reunión necesita día y hora" });
    }
    if (v.kind === "meeting" && v.invitedRoles === undefined) {
      ctx.addIssue({ code: "custom", message: "Indica quién está invitado" });
    }
    if (v.kind === "assignment" && v.maxPoints === undefined && !v.rubric) {
      ctx.addIssue({ code: "custom", message: "Una tarea necesita puntos máximos o una rúbrica" });
    }
    if (v.rubric && v.maxPoints !== undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["maxPoints"],
        message: "Con rúbrica, el máximo es la suma de sus criterios",
      });
    }
  });
export type CreateCanalItemRequest = z.infer<typeof createCanalItemRequestSchema>;

/** `dueOn` only applies to assignments (null removes it); points and rubric cannot change. */
export const updateCanalItemRequestSchema = z
  .object({
    title,
    body,
    dueOn: isoDateSchema.nullable(),
    heldOn: isoDateSchema,
    heldAt: timeSchema,
    place,
    invitedRoles: invitedSchema,
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: "Nada que cambiar" });
export type UpdateCanalItemRequest = z.infer<typeof updateCanalItemRequestSchema>;

export const setVisibilityRequestSchema = z.object({ roles: audienceSchema });
export type SetVisibilityRequest = z.infer<typeof setVisibilityRequestSchema>;

export const canalCommentRequestSchema = z.object({
  body: z.string().trim().min(1).max(CANAL_COMMENT_MAX),
});

/** A person in a channel: the photo (`/archivos/:id`) only where the viewer may see the profile. */
export const canalPersonSchema = personRefSchema.extend({ avatarId: z.string().nullable() });

export const canalCommentSchema = z.object({
  id: z.string(),
  author: canalPersonSchema,
  /** Empty when deleted. */
  body: z.string(),
  createdAt: z.string(),
  edited: z.boolean(),
  deleted: z.boolean(),
  mine: z.boolean(),
});
export type CanalComment = z.infer<typeof canalCommentSchema>;

export const submissionSchema = z.object({
  text: z.string(),
  attachments: z.array(archivoSchema),
  submittedBy: personRefSchema,
  submittedAt: z.string(),
  /** The business day it was handed in. */
  submittedOn: isoDateSchema,
  late: z.boolean(),
});
export type Submission = z.infer<typeof submissionSchema>;

export const gradeSchema = z.object({
  alumno: personRefSchema,
  /** Null until graded. */
  points: z.number().int().nullable(),
  scores: z.array(z.object({ criterionId: z.string(), points: z.number().int() })),
  comment: z.string(),
  gradedAt: z.string().nullable(),
});
export type Grade = z.infer<typeof gradeSchema>;

/**
 * The assignment part of a publication. The team and the author see the submission; the author
 * sees everyone's grade, each alumno only their own, the others none.
 */
export const assignmentSchema = z.object({
  dueOn: isoDateSchema.nullable(),
  maxPoints: z.number().int().nullable(),
  rubric: z.array(z.object({ id: z.string(), title: z.string(), maxPoints: z.number().int() })),
  /** The viewer may hand in (or replace) the work now. */
  canSubmit: z.boolean(),
  /** The viewer may grade it now. */
  canGrade: z.boolean(),
  submission: submissionSchema.nullable(),
  grades: z.array(gradeSchema),
});
export type Assignment = z.infer<typeof assignmentSchema>;

/** The team's hand-in: text and/or files. */
export const submitRequestSchema = z
  .object({
    text: z.string().trim().max(SUBMISSION_TEXT_MAX).default(""),
    archivoIds: z.array(z.uuid()).max(MAX_CANAL_ATTACHMENTS).default([]),
  })
  .refine((v) => v.text !== "" || v.archivoIds.length > 0, { message: "Falta el trabajo" });
export type SubmitRequest = z.infer<typeof submitRequestSchema>;

/**
 * Grades, one entry per alumno (the page fills the whole team with the same values and the author
 * edits the exceptions). With a rubric: one score per criterion, no `points`; without: `points`.
 */
export const gradeRequestSchema = z.object({
  grades: z
    .array(
      z.object({
        alumnoId: z.uuid(),
        points: points.optional(),
        scores: z
          .array(z.object({ criterionId: z.uuid(), points }))
          .max(MAX_RUBRIC_CRITERIA)
          .optional(),
        comment: z.string().trim().max(GRADE_COMMENT_MAX).default(""),
      }),
    )
    .min(1)
    .max(10),
});
export type GradeRequest = z.infer<typeof gradeRequestSchema>;

export const attendanceSchema = z.object({
  person: personRefSchema,
  role: z.enum(CANAL_ROLES),
  /** The invitee's own answer; null until given. */
  willAttend: z.boolean().nullable(),
  /** Recorded by the author; null until then. */
  status: z.enum(ATTENDANCE_STATUSES).nullable(),
});
export type Attendance = z.infer<typeof attendanceSchema>;

/**
 * The meeting part of a publication. Attendance is recorded by the author for the alumnos and
 * directores who can see it; the author sees all of it, each of them only their own line.
 */
export const meetingSchema = z.object({
  heldOn: isoDateSchema,
  heldAt: z.string(),
  place: z.string(),
  /** Everyone holding one of these roles is invited. */
  invitedRoles: z.array(z.enum(CANAL_ROLES)),
  /** The viewer is invited and may say whether they will attend (until the day has passed). */
  canRsvp: z.boolean(),
  /** The viewer (the author) may record attendance now. */
  canMark: z.boolean(),
  attendance: z.array(attendanceSchema),
});
export type Meeting = z.infer<typeof meetingSchema>;

export const rsvpRequestSchema = z.object({ willAttend: z.boolean() });
export type RsvpRequest = z.infer<typeof rsvpRequestSchema>;

export const markAttendanceRequestSchema = z.object({
  marks: z
    .array(z.object({ userId: z.uuid(), status: z.enum(ATTENDANCE_STATUSES) }))
    .min(1)
    .max(30),
});
export type MarkAttendanceRequest = z.infer<typeof markAttendanceRequestSchema>;

export const agendaSchema = z.object({
  items: z.array(
    z.object({
      ejecucionId: z.string(),
      itemId: z.string(),
      title: z.string(),
      heldOn: isoDateSchema,
      heldAt: z.string(),
      place: z.string(),
      protocolo: z.object({ id: z.string(), title: z.string(), publicId: z.string().nullable() }),
      group: z.string(),
    }),
  ),
});
export type Agenda = z.infer<typeof agendaSchema>;

export const canalItemSchema = z.object({
  id: z.string(),
  kind: z.enum(CANAL_ITEM_KINDS),
  author: canalPersonSchema,
  authorRole: z.enum(CANAL_ROLES),
  title: z.string(),
  body: z.string(),
  visibleRoles: z.array(z.enum(TT_ROLES)),
  attachments: z.array(archivoSchema),
  createdAt: z.string(),
  editedAt: z.string().nullable(),
  mine: z.boolean(),
  /** Only for assignments. */
  assignment: assignmentSchema.nullable(),
  /** Only for meetings. */
  meeting: meetingSchema.nullable(),
  comments: z.array(canalCommentSchema),
});
export type CanalItem = z.infer<typeof canalItemSchema>;

/** The channel of one protocolo's stage, as the viewer sees it. */
export const canalSchema = z.object({
  ejecucion: ejecucionRefSchema,
  protocolo: z.object({ id: z.string(), title: z.string(), publicId: z.string().nullable() }),
  /** What the viewer is here (empty for personal_CATT, who only reads). */
  roles: z.array(z.enum(CANAL_ROLES)),
  /** The viewer may publish (when the channel is open). */
  canPublish: z.boolean(),
  /** The viewer may also publish assignments (not the alumnos). */
  canAssign: z.boolean(),
  /** Posting is possible now: the stage is running and today is inside the group's dates. */
  open: z.boolean(),
  /** The conversation of the alumnos and directores (null until the stage starts, and for others). */
  chatId: z.string().nullable(),
  /** Everyone in the channel, one entry per role (a person with two roles appears twice). */
  participants: z.array(
    z.object({
      person: personRefSchema,
      role: z.enum(CANAL_ROLES),
      avatarId: z.string().nullable(),
    }),
  ),
  items: z.array(canalItemSchema),
});
export type Canal = z.infer<typeof canalSchema>;

/** The channels a person is part of, whatever their role there. */
export const myCanalesSchema = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      stage: ejecucionRefSchema.shape.stage,
      state: ejecucionRefSchema.shape.state,
      grupo: z.object({ code: z.string(), startsOn: isoDateSchema, endsOn: isoDateSchema }),
      protocolo: z.object({ id: z.string(), title: z.string(), publicId: z.string().nullable() }),
      roles: z.array(z.enum(CANAL_ROLES)),
    }),
  ),
});
export type MyCanales = z.infer<typeof myCanalesSchema>;
