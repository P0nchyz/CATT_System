import { promisify } from "node:util";
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Req,
  Res,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { ApiOkResponse, ApiOperation, ApiTags } from "@nestjs/swagger";
import type { Request, Response } from "express";
import {
  changePasswordRequestSchema,
  changeUsernameRequestSchema,
  loginRequestSchema,
  loginResponseSchema,
  logoutResponseSchema,
  sessionInfoSchema,
  authUserSchema,
  type AuthUser,
  type LoginResponse,
  type LogoutResponse,
  type SessionInfo,
} from "@CATT_System/contracts";
import { z } from "zod";
import type { EnvConfig } from "../../config/env.schema.js";
import { zodSchema } from "../../shared/docs/index.js";
import { ApiHttpException } from "../../shared/http/index.js";
import {
  AllowRestricted,
  CSRF,
  CurrentUser,
  Public,
  SessionRuntime,
  sessionCookieName,
  sessionCookieOptions,
  sessionLifetimes,
  type AuthContext,
  type Csrf,
} from "../../shared/security/index.js";
import { AltchaService } from "./altcha.service.js";
import { AuthService } from "./auth.service.js";
import { SessionService } from "./session.service.js";

@ApiTags("auth")
@Controller("auth")
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly altcha: AltchaService,
    private readonly sessions: SessionService,
    private readonly runtime: SessionRuntime,
    @Inject(CSRF) private readonly csrf: Csrf,
    private readonly config: ConfigService<EnvConfig, true>,
  ) {}

  @ApiOperation({ summary: "Captcha challenge (required after a failed login)" })
  @Public()
  @Get("altcha")
  challenge(@Res({ passthrough: true }) res: Response) {
    res.setHeader("cache-control", "no-store");
    return this.altcha.createChallenge();
  }

  @ApiOperation({ summary: "Log in. Rotates the session and returns a fresh CSRF token" })
  @ApiOkResponse({ schema: zodSchema(loginResponseSchema) })
  @Public()
  @HttpCode(200)
  @Post("login")
  async login(
    @Body() body: unknown,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<LoginResponse> {
    const input = loginRequestSchema.parse(body);
    const result = await this.auth.authenticate(input, req.ip ?? "");

    // New session id on every login (fixation defence). Nothing from the old one is kept.
    await promisify(req.session.regenerate.bind(req.session))();
    const life = sessionLifetimes(result.remember);
    req.session.cookie.maxAge = life.idleMs;
    req.session.userId = result.user.id;
    req.session.authenticatedAt = Date.now();
    req.session.remember = result.remember;
    req.session.ip = req.ip ?? null;
    req.session.userAgent = req.get("user-agent")?.slice(0, 200) ?? null;
    await promisify(req.session.save.bind(req.session))();

    res.setHeader("cache-control", "no-store");
    return { user: result.user, csrfToken: this.freshCsrfToken(req, res) };
  }

  @ApiOperation({ summary: "Log out and return an anonymous CSRF token" })
  @ApiOkResponse({ schema: zodSchema(logoutResponseSchema) })
  @Public()
  @HttpCode(200)
  @Post("logout")
  async logout(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<LogoutResponse> {
    await promisify(req.session.destroy.bind(req.session))();
    res.clearCookie(
      sessionCookieName(this.runtime.secure),
      sessionCookieOptions(this.runtime.secure),
    );
    res.setHeader("cache-control", "no-store");
    return { csrfToken: this.freshCsrfToken(req, res) };
  }

  @ApiOperation({
    summary: "The logged-in user (also for pending, denied or must-change accounts)",
  })
  @ApiOkResponse({ schema: zodSchema(authUserSchema) })
  @AllowRestricted()
  @Get("me")
  me(@CurrentUser() user: AuthContext): Promise<AuthUser> {
    return this.auth.profile(user.userId);
  }

  @ApiOperation({ summary: "Change own password; ends every other session" })
  @AllowRestricted()
  @HttpCode(204)
  @Post("change-password")
  async changePassword(@Body() body: unknown, @CurrentUser() user: AuthContext) {
    const input = changePasswordRequestSchema.parse(body);
    await this.auth.changePassword(
      user.userId,
      user.sessionId,
      input.currentPassword,
      input.newPassword,
    );
  }

  @ApiOperation({ summary: "Change own username (not for alumnos); ends every other session" })
  @HttpCode(204)
  @Post("change-username")
  async changeUsername(@Body() body: unknown, @CurrentUser() user: AuthContext) {
    const input = changeUsernameRequestSchema.parse(body);
    await this.auth.changeUsername(
      user.userId,
      user.sessionId,
      input.currentPassword,
      input.username,
    );
  }

  @ApiOperation({ summary: "Own active sessions" })
  @ApiOkResponse({ schema: zodSchema(z.array(sessionInfoSchema)) })
  @Get("sessions")
  list(@CurrentUser() user: AuthContext): Promise<SessionInfo[]> {
    return this.sessions.list(user.userId, user.sessionId);
  }

  @ApiOperation({ summary: "Revoke one of own sessions" })
  @HttpCode(204)
  @Delete("sessions/:id")
  async revoke(@Param("id") id: string, @CurrentUser() user: AuthContext) {
    if (!(await this.sessions.revoke(user.userId, id))) {
      throw new ApiHttpException(404, "not_found", "Session not found");
    }
  }

  private freshCsrfToken(req: Request, res: Response) {
    return this.csrf.generateCsrfToken(req, res, { overwrite: true });
  }
}
