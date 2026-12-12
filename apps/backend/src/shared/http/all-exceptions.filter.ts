import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from "@nestjs/common";
import type { Request, Response } from "express";
import { ZodError } from "zod";
import type { ApiError, ApiErrorCode } from "@CATT_System/contracts";
import { Prisma } from "../../generated/prisma/client.js";
import { ApiHttpException } from "./api-http.exception.js";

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

const TITLE_BY_CODE: Record<ApiErrorCode, string> = {
  bad_request: "Bad request",
  validation_failed: "Validation failed",
  unauthorized: "Authentication required",
  forbidden: "Forbidden",
  csrf_invalid: "Invalid CSRF token",
  invalid_credentials: "Invalid username or password",
  captcha_required: "Captcha required",
  account_locked: "Too many attempts, try again later",
  account_disabled: "Account disabled",
  not_found: "Not found",
  conflict: "Conflict",
  rate_limited: "Too many requests",
  unavailable: "Service unavailable",
  internal: "Internal server error",
};

/** Turns every thrown error into one `ApiError` body (application/problem+json). */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const http = host.switchToHttp();
    const req = http.getRequest<Request>();
    const res = http.getResponse<Response>();
    const requestId = res.getHeader("x-request-id")?.toString();

    const error = this.toApiError(exception);
    if (requestId) error.requestId = requestId;

    if (error.status >= 500) {
      const err = exception instanceof Error ? exception : new Error(String(exception));
      this.logger.error(
        `${req.method} ${req.originalUrl} -> ${error.status} [${requestId}]`,
        err.stack,
      );
    }

    if (res.headersSent) return;
    if (error.retryAfterSeconds) res.setHeader("retry-after", String(error.retryAfterSeconds));
    res.status(error.status).type("application/problem+json").json(error);
  }

  private toApiError(exception: unknown): ApiError {
    if (exception instanceof ApiHttpException) {
      return {
        status: exception.getStatus(),
        code: exception.code,
        title: exception.title,
        ...(exception.detail && { detail: exception.detail }),
        ...(exception.retryAfterSeconds && { retryAfterSeconds: exception.retryAfterSeconds }),
      };
    }

    if (exception instanceof ZodError) {
      return {
        status: 400,
        code: "validation_failed",
        title: TITLE_BY_CODE.validation_failed,
        errors: exception.issues.map((i) => ({
          path: i.path.join("."),
          message: i.message,
          code: i.code,
        })),
      };
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const code = CODE_BY_STATUS[status] ?? (status >= 500 ? "internal" : "bad_request");
      return { status, code, title: TITLE_BY_CODE[code], ...this.detailOf(exception) };
    }

    if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      // Never forward Prisma's message: it can include column values and SQL.
      if (exception.code === "P2002") {
        return {
          status: 409,
          code: "conflict",
          title: TITLE_BY_CODE.conflict,
          detail: "A record with these values already exists.",
        };
      }
      if (exception.code === "P2025") {
        return { status: 404, code: "not_found", title: TITLE_BY_CODE.not_found };
      }
    }

    return { status: 500, code: "internal", title: TITLE_BY_CODE.internal };
  }

  /** Client-safe `detail` for 4xx; for health checks, which components are down. */
  private detailOf(exception: HttpException): { detail?: string } {
    const status = exception.getStatus();
    const body = exception.getResponse();
    if (status >= 500) {
      const details =
        typeof body === "object"
          ? (body as { details?: Record<string, { status?: string }> }).details
          : undefined;
      const down = details ? Object.keys(details).filter((k) => details[k]?.status === "down") : [];
      return down.length > 0 ? { detail: `down: ${down.join(", ")}` } : {};
    }
    const message = typeof body === "string" ? body : (body as { message?: unknown }).message;
    if (typeof message === "string" && message !== exception.name) return { detail: message };
    if (Array.isArray(message)) return { detail: message.join("; ") };
    return {};
  }
}
