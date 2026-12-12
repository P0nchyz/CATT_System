import { createParamDecorator, ExecutionContext, SetMetadata } from "@nestjs/common";
import type { UserType } from "../../generated/prisma/client.js";
import type { Request } from "express";

export const IS_PUBLIC = "auth:public";
export const ALLOW_RESTRICTED = "auth:allow-restricted";
export const ROLES = "auth:roles";

/** No session required. Everything is private unless marked with this. */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/**
 * Reachable by accounts that are logged in but not fully usable: pending review, denied, or
 * obliged to change their password. Use for "who am I", logout and change-password only.
 */
export const AllowRestricted = () => SetMetadata(ALLOW_RESTRICTED, true);

/** Only these user types (and only ACTIVE accounts, unless also AllowRestricted). */
export const Roles = (...types: UserType[]) => SetMetadata(ROLES, types);

/** The authenticated user. Only valid on routes that are not @Public. */
export const CurrentUser = createParamDecorator((_data: unknown, ctx: ExecutionContext) => {
  const auth = ctx.switchToHttp().getRequest<Request>().auth;
  if (!auth) throw new Error("CurrentUser used on a route without authentication");
  return auth;
});
