import { z } from "zod";
import { passwordSchema, personNameFieldsSchema, usernameSchema } from "./identity.js";

export const INVITATION_PURPOSES = ["invite", "password_reset"] as const;
export type InvitationPurposeName = (typeof INVITATION_PURPOSES)[number];

/** Where the invitee opens the link. The token travels in the fragment, never in the path. */
export const INVITATION_PAGE_PATH = "/invitation";

/** Academia membership is managed by each academia's jefe, never at creation. */
export const createProfesorRequestSchema = personNameFieldsSchema;

/**
 * Shown once to the personal_CATT, who hands the link over by their own means (there is no
 * email). Only a hash of the token is stored: a lost link is replaced, not recovered.
 */
export const invitationIssuedSchema = z.object({
  userId: z.string(),
  invitationId: z.string(),
  token: z.string(),
  /** Relative link: prepend the site origin. `/invitation#<token>` */
  link: z.string(),
  expiresAt: z.string(),
});
export type InvitationIssued = z.infer<typeof invitationIssuedSchema>;

export const inspectInvitationRequestSchema = z.object({ token: z.string().min(20).max(200) });

export const invitationInfoSchema = z.object({
  purpose: z.enum(INVITATION_PURPOSES),
  name: z.string(),
  lastName: z.string(),
  /** Reset links: the account the new password is for. Invites: null (the invitee picks one). */
  username: z.string().nullable(),
  expiresAt: z.string(),
});
export type InvitationInfo = z.infer<typeof invitationInfoSchema>;

/** `username` is required for invites and ignored for password resets. */
export const acceptInvitationRequestSchema = z.object({
  token: z.string().min(20).max(200),
  username: usernameSchema.optional(),
  password: passwordSchema,
});

export const profesorListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  after: z.uuid().optional(),
});

export const profesorSummarySchema = z.object({
  userId: z.string(),
  name: z.string(),
  lastName: z.string(),
  secondLastName: z.string().nullable(),
  academias: z.array(z.string()),
  /** `invited`: no account yet. */
  status: z.enum(["invited", "active", "disabled"]),
  username: z.string().nullable(),
});
export const profesorPageSchema = z.object({
  items: z.array(profesorSummarySchema),
  nextCursor: z.string().nullable(),
});
export type ProfesorPage = z.infer<typeof profesorPageSchema>;
