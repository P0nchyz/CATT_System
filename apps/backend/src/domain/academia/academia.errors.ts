import { ApiHttpException } from "../../shared/http/index.js";

export const ACADEMIA_ERROR_CODES = [
  "not_found",
  "profesor_not_found",
  "not_jefe",
  "already_jefe_elsewhere",
  "already_member",
  "not_member",
  "is_jefe",
  "in_use",
] as const;
export type AcademiaErrorCode = (typeof ACADEMIA_ERROR_CODES)[number];

const STATUS: Record<AcademiaErrorCode, [number, "not_found" | "conflict" | "forbidden"]> = {
  not_found: [404, "not_found"],
  profesor_not_found: [404, "not_found"],
  not_jefe: [403, "forbidden"],
  already_jefe_elsewhere: [409, "conflict"],
  already_member: [409, "conflict"],
  not_member: [404, "not_found"],
  is_jefe: [409, "conflict"],
  in_use: [409, "conflict"],
};

/** Business-rule violation. `detail` on the HTTP error carries the code for the client. */
export class AcademiaError extends Error {
  constructor(
    readonly code: AcademiaErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "AcademiaError";
  }
}

/** Runs a domain call, turning AcademiaError into the matching HTTP error. */
export async function asHttp<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    if (!(error instanceof AcademiaError)) throw error;
    const [status, code] = STATUS[error.code];
    throw new ApiHttpException(status, code, error.message, error.code);
  }
}
