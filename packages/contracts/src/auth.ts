import { z } from "zod";
import { ACCOUNT_STATUSES, USER_TYPES } from "./roles.js";
import { passwordSchema, usernameSchema } from "./identity.js";

/**
 * Login. `username` is deliberately loose (alumnos log in with their 10-digit boleta, which
 * usernameSchema would reject). `altcha` is the widget payload; it is required after a failed
 * attempt (the API answers `captcha_required`).
 */
export const loginRequestSchema = z.object({
  username: z.string().trim().toLowerCase().min(1).max(64),
  password: z.string().min(1).max(128),
  remember: z.boolean().default(false),
  altcha: z.string().max(8192).optional(),
});
export type LoginRequest = z.input<typeof loginRequestSchema>;

export const authUserSchema = z.object({
  id: z.string(),
  username: z.string(),
  type: z.enum(USER_TYPES),
  name: z.string(),
  lastName: z.string(),
  status: z.enum(ACCOUNT_STATUSES),
  /** Why an application was denied; shown to the applicant. */
  denialReason: z.string().nullable(),
  /** When true the only thing the user can do is change their password. */
  mustChangePassword: z.boolean(),
});
export type AuthUser = z.infer<typeof authUserSchema>;

/** Login and logout answer with a fresh CSRF token: the old one was bound to the old session. */
export const loginResponseSchema = z.object({ user: authUserSchema, csrfToken: z.string() });
export type LoginResponse = z.infer<typeof loginResponseSchema>;

export const logoutResponseSchema = z.object({ csrfToken: z.string() });
export type LogoutResponse = z.infer<typeof logoutResponseSchema>;

export const changePasswordRequestSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: passwordSchema,
});

export const changeUsernameRequestSchema = z.object({
  username: usernameSchema,
  currentPassword: z.string().min(1).max(128),
});

export const sessionInfoSchema = z.object({
  /** Opaque id for revoking; not the cookie value. */
  id: z.string(),
  current: z.boolean(),
  createdAt: z.string(),
  userAgent: z.string().nullable(),
  ip: z.string().nullable(),
  remember: z.boolean(),
});
export type SessionInfo = z.infer<typeof sessionInfoSchema>;
