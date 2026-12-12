import { ApiHttpException } from "../../shared/http/index.js";

export const PROFILE_ERROR_CODES = [
  "not_found",
  "name_locked",
  "contact_invalid",
  "email_taken",
  "avatar_invalid",
] as const;
export type ProfileErrorCode = (typeof PROFILE_ERROR_CODES)[number];

const STATUS: Record<
  ProfileErrorCode,
  [number, "not_found" | "conflict" | "bad_request" | "forbidden"]
> = {
  not_found: [404, "not_found"],
  name_locked: [403, "forbidden"],
  contact_invalid: [400, "bad_request"],
  email_taken: [409, "conflict"],
  avatar_invalid: [400, "bad_request"],
};

/** Business-rule violation. `detail` on the HTTP error carries the code for the client. */
export class ProfileError extends Error {
  constructor(
    readonly code: ProfileErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "ProfileError";
  }
}

export async function asHttp<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    if (!(error instanceof ProfileError)) throw error;
    const [status, code] = STATUS[error.code];
    throw new ApiHttpException(status, code, error.message, error.code);
  }
}
