import { ApiHttpException } from "../../shared/http/index.js";

export const CANAL_ERROR_CODES = [
  "not_found",
  "not_allowed",
  "channel_closed",
  "archivo_invalid",
  "not_author",
  "comment_deleted",
  "not_assignment",
  "already_graded",
  "grade_invalid",
  "not_meeting",
  "meeting_not_held",
  "attendance_invalid",
  "date_outside_group",
  "use_invitation",
  "meeting_held",
] as const;
export type CanalErrorCode = (typeof CANAL_ERROR_CODES)[number];

type Mapped = [number, "not_found" | "forbidden" | "conflict" | "bad_request"];
const STATUS: Record<CanalErrorCode, Mapped> = {
  not_found: [404, "not_found"],
  not_allowed: [403, "forbidden"],
  channel_closed: [409, "conflict"],
  archivo_invalid: [400, "bad_request"],
  not_author: [403, "forbidden"],
  comment_deleted: [409, "conflict"],
  not_assignment: [409, "conflict"],
  already_graded: [409, "conflict"],
  grade_invalid: [400, "bad_request"],
  not_meeting: [409, "conflict"],
  meeting_not_held: [409, "conflict"],
  attendance_invalid: [400, "bad_request"],
  date_outside_group: [400, "bad_request"],
  use_invitation: [409, "conflict"],
  meeting_held: [409, "conflict"],
};

/** Business-rule violation. `detail` on the HTTP error carries the code for the client. */
export class CanalError extends Error {
  constructor(
    readonly code: CanalErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "CanalError";
  }
}

export const fail = (code: CanalErrorCode, message: string) => new CanalError(code, message);

/** Runs a domain call, turning CanalError into the matching HTTP error. */
export async function asHttp<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    if (!(error instanceof CanalError)) throw error;
    const [status, code] = STATUS[error.code];
    throw new ApiHttpException(status, code, error.message, error.code);
  }
}
