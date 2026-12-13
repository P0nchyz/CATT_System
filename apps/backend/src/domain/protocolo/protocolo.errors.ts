import { ApiHttpException } from "../../shared/http/index.js";

export const PROTOCOLO_ERROR_CODES = [
  "not_found",
  "not_draft",
  "already_in_protocolo",
  "target_in_protocolo",
  "target_not_found",
  "already_invited",
  "no_invitation",
  "last_member",
  "archivo_invalid",
  "director_not_found",
  "directores_invalid",
  "no_period",
  "profesor_at_limit",
  "outside_window",
  "pending_invites",
  "incomplete",
  "cedula_registered",
  "email_taken",
  "not_format_check",
  "requests_pending",
  "public_id_taken",
  "request_not_found",
  "not_sinodal_stage",
  "academia_not_found",
  "slot_filled",
  "slots_incomplete",
  "not_jefe",
  "already_sinodal",
  "already_volunteer",
  "not_volunteer",
  "sinodal_invalid",
  "slot_not_open",
  "already_evaluated",
  "not_evaluating",
  "not_awaiting_dictamen",
  "reason_required",
  "not_restructuring",
  "no_changes",
  "propuesta_invalid",
  "track_mismatch",
  "not_replaceable",
  "director_pending",
  "director_duplicate",
  "director_conflict",
] as const;
export type ProtocoloErrorCode = (typeof PROTOCOLO_ERROR_CODES)[number];

type Mapped = [number, "not_found" | "conflict" | "bad_request" | "forbidden"];
const STATUS: Record<ProtocoloErrorCode, Mapped> = {
  not_found: [404, "not_found"],
  not_draft: [409, "conflict"],
  already_in_protocolo: [409, "conflict"],
  target_in_protocolo: [409, "conflict"],
  target_not_found: [404, "not_found"],
  already_invited: [409, "conflict"],
  no_invitation: [404, "not_found"],
  last_member: [409, "conflict"],
  archivo_invalid: [400, "bad_request"],
  director_not_found: [404, "not_found"],
  directores_invalid: [400, "bad_request"],
  no_period: [409, "conflict"],
  profesor_at_limit: [409, "conflict"],
  outside_window: [409, "conflict"],
  pending_invites: [409, "conflict"],
  incomplete: [400, "bad_request"],
  cedula_registered: [409, "conflict"],
  email_taken: [409, "conflict"],
  not_format_check: [409, "conflict"],
  requests_pending: [409, "conflict"],
  public_id_taken: [409, "conflict"],
  request_not_found: [404, "not_found"],
  not_sinodal_stage: [409, "conflict"],
  academia_not_found: [404, "not_found"],
  slot_filled: [409, "conflict"],
  slots_incomplete: [409, "conflict"],
  not_jefe: [403, "forbidden"],
  already_sinodal: [409, "conflict"],
  already_volunteer: [409, "conflict"],
  not_volunteer: [404, "not_found"],
  sinodal_invalid: [400, "bad_request"],
  slot_not_open: [409, "conflict"],
  already_evaluated: [409, "conflict"],
  not_evaluating: [409, "conflict"],
  not_awaiting_dictamen: [409, "conflict"],
  reason_required: [400, "bad_request"],
  not_restructuring: [409, "conflict"],
  no_changes: [409, "conflict"],
  propuesta_invalid: [409, "conflict"],
  track_mismatch: [409, "conflict"],
  not_replaceable: [409, "conflict"],
  director_pending: [409, "conflict"],
  director_duplicate: [409, "conflict"],
  director_conflict: [409, "conflict"],
};

/** Business-rule violation. `detail` on the HTTP error carries the code for the client. */
export class ProtocoloError extends Error {
  constructor(
    readonly code: ProtocoloErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "ProtocoloError";
  }
}

/** Runs a domain call, turning ProtocoloError into the matching HTTP error. */
export async function asHttp<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    if (!(error instanceof ProtocoloError)) throw error;
    const [status, code] = STATUS[error.code];
    throw new ApiHttpException(status, code, error.message, error.code);
  }
}
