import { ApiHttpException } from "../../shared/http/index.js";

export const CALENDAR_ERROR_CODES = [
  "not_found",
  "event_not_found",
  "period_taken",
  "overlap",
  "events_outside_period",
  "event_outside_period",
  "registration_exists",
  "limits_required",
] as const;
export type CalendarErrorCode = (typeof CALENDAR_ERROR_CODES)[number];

const STATUS: Record<CalendarErrorCode, [number, "not_found" | "conflict" | "bad_request"]> = {
  not_found: [404, "not_found"],
  event_not_found: [404, "not_found"],
  period_taken: [409, "conflict"],
  overlap: [409, "conflict"],
  events_outside_period: [409, "conflict"],
  event_outside_period: [400, "bad_request"],
  registration_exists: [409, "conflict"],
  limits_required: [400, "bad_request"],
};

/** Business-rule violation. `detail` on the HTTP error carries the code for the client. */
export class CalendarError extends Error {
  constructor(
    readonly code: CalendarErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "CalendarError";
  }
}

/** Runs a domain call, turning CalendarError into the matching HTTP error. */
export async function asHttp<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    if (!(error instanceof CalendarError)) throw error;
    const [status, code] = STATUS[error.code];
    throw new ApiHttpException(status, code, error.message, error.code);
  }
}
