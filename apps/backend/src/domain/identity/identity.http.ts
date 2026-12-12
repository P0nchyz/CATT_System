import { ApiHttpException } from "../../shared/http/index.js";
import { IdentityError, type IdentityErrorCode } from "./identity.errors.js";

const STATUS: Record<
  IdentityErrorCode,
  [number, "not_found" | "conflict" | "validation_failed" | "forbidden"]
> = {
  not_found: [404, "not_found"],
  username_taken: [409, "conflict"],
  boleta_taken: [409, "conflict"],
  email_taken: [409, "conflict"],
  invalid_transition: [409, "conflict"],
  invalid_input: [400, "validation_failed"],
  wrong_user_type: [403, "forbidden"],
};

/**
 * Domain error -> API error. `detail` carries the identity code (e.g. `boleta_taken`) so the
 * client can branch on it; the title is the human message.
 */
export function toHttpException(error: IdentityError) {
  const [status, code] = STATUS[error.code];
  return new ApiHttpException(status, code, error.message, error.code);
}

/** Runs a domain call, turning IdentityError into the matching HTTP error. */
export async function asHttp<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    throw error instanceof IdentityError ? toHttpException(error) : error;
  }
}
