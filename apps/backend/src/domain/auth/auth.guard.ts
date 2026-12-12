import { promisify } from "node:util";
import { CanActivate, ExecutionContext, Injectable } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { Request } from "express";
import type { UserType } from "../../generated/prisma/client.js";
import { PrismaService } from "../../prisma/prisma.service.js";
import { ApiHttpException } from "../../shared/http/index.js";
import {
  ALLOW_RESTRICTED,
  IS_PUBLIC,
  ROLES,
  sessionLifetimes,
} from "../../shared/security/index.js";

/**
 * Global default-deny: every route needs a valid session unless marked @Public. The account
 * is re-read on each request, so disabling or approving someone takes effect immediately.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;

    const req = context.switchToHttp().getRequest<Request>();
    const session = req.session;
    const unauthorized = () => new ApiHttpException(401, "unauthorized", "Authentication required");
    if (!session?.userId) throw unauthorized();

    const { absoluteMs } = sessionLifetimes(session.remember ?? false);
    if (Date.now() - (session.authenticatedAt ?? 0) > absoluteMs) {
      await this.destroy(req);
      throw unauthorized();
    }

    const account = await this.prisma.account.findFirst({
      where: { userId: session.userId, deletedAt: null, user: { deletedAt: null } },
      select: {
        username: true,
        status: true,
        user: { select: { type: true } },
        credential: { select: { mustChangePassword: true } },
      },
    });
    if (!account || account.status === "DISABLED") {
      await this.destroy(req);
      throw unauthorized();
    }

    const mustChangePassword = account.credential?.mustChangePassword ?? false;
    req.auth = {
      userId: session.userId,
      username: account.username,
      type: account.user.type,
      status: account.status,
      mustChangePassword,
      sessionId: req.sessionID,
    };

    const restricted = account.status !== "ACTIVE" || mustChangePassword;
    if (restricted && !this.reflector.getAllAndOverride<boolean>(ALLOW_RESTRICTED, targets)) {
      // The detail tells the client which screen to show.
      const reason = mustChangePassword ? "must_change_password" : account.status.toLowerCase();
      throw new ApiHttpException(403, "forbidden", "Account not fully active", reason);
    }

    const roles = this.reflector.getAllAndOverride<UserType[] | undefined>(ROLES, targets);
    if (roles && !roles.includes(account.user.type)) {
      throw new ApiHttpException(403, "forbidden", "Forbidden");
    }
    return true;
  }

  private destroy(req: Request) {
    return promisify(req.session.destroy.bind(req.session))();
  }
}
