import { CanActivate, ExecutionContext, Inject, Injectable } from "@nestjs/common";
import type { Request } from "express";
import { ApiHttpException } from "../http/index.js";
import { CSRF, type Csrf } from "./csrf.provider.js";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Global guard (not Express middleware) so a rejection flows through the exception filter
 * and comes back in the standard error shape.
 */
@Injectable()
export class CsrfGuard implements CanActivate {
  constructor(@Inject(CSRF) private readonly csrf: Csrf) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    if (SAFE_METHODS.has(req.method)) return true;
    if (!this.csrf.validateRequest(req)) {
      throw new ApiHttpException(403, "csrf_invalid", "Invalid CSRF token");
    }
    return true;
  }
}
