import { ApiHttpException } from "../../shared/http/index.js";

export const PROPUESTA_ERROR_CODES = [
  "not_found",
  "not_owner",
  "not_open",
  "already_inquired",
  "alumno_busy",
  "too_many_pending",
  "consulta_not_found",
  "invalid_transition",
  "archivo_invalid",
  "too_many_files",
  "no_selection",
  "draft_started",
] as const;
export type PropuestaErrorCode = (typeof PROPUESTA_ERROR_CODES)[number];

const STATUS: Record<
  PropuestaErrorCode,
  [number, "not_found" | "conflict" | "bad_request" | "forbidden"]
> = {
  not_found: [404, "not_found"],
  not_owner: [403, "forbidden"],
  not_open: [409, "conflict"],
  already_inquired: [409, "conflict"],
  alumno_busy: [409, "conflict"],
  too_many_pending: [409, "conflict"],
  consulta_not_found: [404, "not_found"],
  invalid_transition: [409, "conflict"],
  archivo_invalid: [400, "bad_request"],
  too_many_files: [409, "conflict"],
  no_selection: [409, "conflict"],
  draft_started: [409, "conflict"],
};

/** Business-rule violation. `detail` on the HTTP error carries the code for the client. */
export class PropuestaError extends Error {
  constructor(
    readonly code: PropuestaErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "PropuestaError";
  }
}

export async function asHttp<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    if (!(error instanceof PropuestaError)) throw error;
    const [status, code] = STATUS[error.code];
    throw new ApiHttpException(status, code, error.message, error.code);
  }
}
