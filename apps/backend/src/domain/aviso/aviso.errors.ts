import { ApiHttpException } from "../../shared/http/index.js";

export const AVISO_ERROR_CODES = [
  "not_found",
  "not_staff",
  "archivo_invalid",
  "too_many_files",
] as const;
export type AvisoErrorCode = (typeof AVISO_ERROR_CODES)[number];

const STATUS: Record<
  AvisoErrorCode,
  [number, "not_found" | "bad_request" | "forbidden" | "conflict"]
> = {
  not_found: [404, "not_found"],
  not_staff: [403, "forbidden"],
  archivo_invalid: [400, "bad_request"],
  too_many_files: [409, "conflict"],
};

/** Business-rule violation. `detail` on the HTTP error carries the code for the client. */
export class AvisoError extends Error {
  constructor(
    readonly code: AvisoErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "AvisoError";
  }
}

export async function asHttp<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    if (!(error instanceof AvisoError)) throw error;
    const [status, code] = STATUS[error.code];
    throw new ApiHttpException(status, code, error.message, error.code);
  }
}
