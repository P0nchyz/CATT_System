import { z } from "zod";

/** Stable machine-readable error codes. The frontend branches on these, never on messages. */
export const API_ERROR_CODES = [
  "bad_request",
  "validation_failed",
  "unauthorized",
  "forbidden",
  "csrf_invalid",
  "invalid_credentials",
  "captcha_required",
  "account_locked",
  "account_disabled",
  "not_found",
  "conflict",
  "rate_limited",
  "unavailable",
  "internal",
] as const;
export type ApiErrorCode = (typeof API_ERROR_CODES)[number];

export const apiFieldErrorSchema = z.object({
  /** Dotted path into the request body/query, e.g. "emails.0.email". */
  path: z.string(),
  message: z.string(),
  code: z.string().optional(),
});
export type ApiFieldError = z.infer<typeof apiFieldErrorSchema>;

/**
 * Every non-2xx API response (served as application/problem+json, RFC 9457 style).
 * `status` mirrors the HTTP status; `code` is the stable discriminator.
 */
export const apiErrorSchema = z.object({
  status: z.number().int(),
  code: z.enum(API_ERROR_CODES),
  title: z.string(),
  detail: z.string().optional(),
  requestId: z.string().optional(),
  /** Present on 429 / account_locked: seconds until the client may try again. */
  retryAfterSeconds: z.number().int().positive().optional(),
  errors: z.array(apiFieldErrorSchema).optional(),
});
export type ApiError = z.infer<typeof apiErrorSchema>;

/** Response of `GET /api/csrf`. Send the token back in the `X-CSRF-Token` header. */
export const CSRF_HEADER = "x-csrf-token";
export const csrfTokenResponseSchema = z.object({ token: z.string() });
export type CsrfTokenResponse = z.infer<typeof csrfTokenResponseSchema>;
