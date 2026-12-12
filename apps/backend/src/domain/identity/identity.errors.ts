export const IDENTITY_ERROR_CODES = [
  "not_found",
  "username_taken",
  "boleta_taken",
  "email_taken",
  "invalid_transition",
  "invalid_input",
  "wrong_user_type",
] as const;
export type IdentityErrorCode = (typeof IDENTITY_ERROR_CODES)[number];

/**
 * Business-rule violation. Transport-agnostic: the CLI prints it, the HTTP layer maps it
 * to a status code.
 */
export class IdentityError extends Error {
  constructor(
    readonly code: IdentityErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "IdentityError";
  }
}
