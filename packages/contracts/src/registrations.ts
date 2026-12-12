import { z } from "zod";
import { boletaSchema } from "./identity.js";

/** Applications a reviewer can list: waiting ones, or denied ones that may come back. */
export const REVIEW_LIST_STATUSES = ["pending_review", "denied"] as const;

export const listApplicationsQuerySchema = z.object({
  status: z.enum(REVIEW_LIST_STATUSES).default("pending_review"),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  /** `nextCursor` of the previous page. */
  after: z.uuid().optional(),
});
export type ListApplicationsQuery = z.input<typeof listApplicationsQuerySchema>;

export const applicationSchema = z.object({
  userId: z.string(),
  numeroBoleta: boletaSchema,
  name: z.string(),
  lastName: z.string(),
  secondLastName: z.string().nullable(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  status: z.enum(REVIEW_LIST_STATUSES),
  denialReason: z.string().nullable(),
  submittedAt: z.string(),
  reviewedAt: z.string().nullable(),
});
export type Application = z.infer<typeof applicationSchema>;

export const applicationPageSchema = z.object({
  items: z.array(applicationSchema),
  nextCursor: z.string().nullable(),
});
export type ApplicationPage = z.infer<typeof applicationPageSchema>;

export const denyApplicationRequestSchema = z.object({
  /** Shown to the applicant at their next login. */
  reason: z.string().trim().max(500).optional(),
});
