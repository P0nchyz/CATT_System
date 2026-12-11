import { apiErrorSchema, type ApiError, type ApiErrorCode } from "@CATT_System/contracts";

const CODE_BY_STATUS: Record<number, ApiErrorCode> = {
  400: "bad_request",
  401: "unauthorized",
  403: "forbidden",
  404: "not_found",
  409: "conflict",
  422: "validation_failed",
  429: "rate_limited",
  503: "unavailable",
};

/** What every failed `useApi()` call throws, whatever the cause (API error, proxy page, offline). */
export class ApiRequestError extends Error {
  constructor(readonly problem: ApiError) {
    super(problem.detail ?? problem.title);
    this.name = "ApiRequestError";
  }

  get status() {
    return this.problem.status;
  }

  /** Branch on this, never on `message`. */
  get code() {
    return this.problem.code;
  }

  get requestId() {
    return this.problem.requestId;
  }

  /** Field errors grouped by path, ready for a form: `{ "emails.0.email": ["…"] }`. */
  get fieldErrors(): Record<string, string[]> {
    const out: Record<string, string[]> = {};
    for (const e of this.problem.errors ?? []) (out[e.path] ??= []).push(e.message);
    return out;
  }
}

export function isApiRequestError(e: unknown): e is ApiRequestError {
  return e instanceof ApiRequestError;
}

/** Converts anything thrown by `$fetch` into an `ApiRequestError`. */
export function toApiRequestError(e: unknown): ApiRequestError {
  if (e instanceof ApiRequestError) return e;

  const err = e as { status?: number; statusCode?: number; statusMessage?: string; data?: unknown };
  const parsed = apiErrorSchema.safeParse(err?.data);
  if (parsed.success) return new ApiRequestError(parsed.data);

  const status = err?.status ?? err?.statusCode;
  if (typeof status === "number" && status > 0) {
    // Reached something, but not our API (reverse proxy error page, etc.).
    const code = CODE_BY_STATUS[status] ?? (status >= 500 ? "internal" : "bad_request");
    return new ApiRequestError({ status, code, title: err.statusMessage || "Request failed" });
  }
  // No response at all: offline, DNS, connection refused, aborted.
  return new ApiRequestError({ status: 0, code: "unavailable", title: "Network error" });
}
