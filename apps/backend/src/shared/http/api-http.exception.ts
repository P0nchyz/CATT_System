import { HttpException } from "@nestjs/common";
import type { ApiErrorCode } from "@CATT_System/contracts";

/** Throw this when the HTTP status alone doesn't say enough: it carries a stable `code`. */
export class ApiHttpException extends HttpException {
  constructor(
    status: number,
    readonly code: ApiErrorCode,
    readonly title: string,
    readonly detail?: string,
    readonly retryAfterSeconds?: number,
  ) {
    super({ code, title, detail }, status);
  }
}
