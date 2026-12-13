import { ApiHttpException } from "../../shared/http/index.js";

export const SEGUIMIENTO_ERROR_CODES = [
  "not_found",
  "periodo_not_found",
  "profesor_not_found",
  "protocolo_not_found",
  "code_taken",
  "dates_invalid",
  "group_not_draft",
  "group_locked",
  "group_in_use",
  "group_not_published",
  "not_awaiting_start",
  "wrong_stage",
  "period_invalid",
  "titular_conflict",
  "seguimiento_conflict",
  "ejecucion_started",
  "finalized",
  "not_allowed",
  "not_in_progress",
  "grades_missing",
  "grade_invalid",
] as const;
export type SeguimientoErrorCode = (typeof SEGUIMIENTO_ERROR_CODES)[number];

type Mapped = [number, "not_found" | "forbidden" | "conflict" | "bad_request"];
const STATUS: Record<SeguimientoErrorCode, Mapped> = {
  not_found: [404, "not_found"],
  periodo_not_found: [404, "not_found"],
  profesor_not_found: [404, "not_found"],
  protocolo_not_found: [404, "not_found"],
  code_taken: [409, "conflict"],
  dates_invalid: [400, "bad_request"],
  group_not_draft: [409, "conflict"],
  group_locked: [409, "conflict"],
  group_in_use: [409, "conflict"],
  group_not_published: [409, "conflict"],
  not_awaiting_start: [409, "conflict"],
  wrong_stage: [409, "conflict"],
  period_invalid: [409, "conflict"],
  titular_conflict: [409, "conflict"],
  seguimiento_conflict: [409, "conflict"],
  ejecucion_started: [409, "conflict"],
  finalized: [409, "conflict"],
  not_allowed: [403, "forbidden"],
  not_in_progress: [409, "conflict"],
  grades_missing: [409, "conflict"],
  grade_invalid: [400, "bad_request"],
};

/** Business-rule violation. `detail` on the HTTP error carries the code for the client. */
export class SeguimientoError extends Error {
  constructor(
    readonly code: SeguimientoErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "SeguimientoError";
  }
}

export const fail = (code: SeguimientoErrorCode, message: string) =>
  new SeguimientoError(code, message);

/** Runs a domain call, turning SeguimientoError into the matching HTTP error. */
export async function asHttp<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    if (!(error instanceof SeguimientoError)) throw error;
    const [status, code] = STATUS[error.code];
    throw new ApiHttpException(status, code, error.message, error.code);
  }
}
