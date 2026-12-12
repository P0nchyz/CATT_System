import { Injectable } from "@nestjs/common";
import { usernameSchema, type AuthUser, type LoginRequest } from "@CATT_System/contracts";
import type { AccountStatus, UserType } from "../../generated/prisma/client.js";
import { PrismaService } from "../../prisma/prisma.service.js";
import { AuditService } from "../../shared/audit/index.js";
import { ApiHttpException } from "../../shared/http/index.js";
import { IdentityError, PasswordService } from "../identity/index.js";
import { AltchaService } from "./altcha.service.js";
import { NO_REMEMBER_TYPES } from "./auth.constants.js";
import { LoginThrottleService } from "./login-throttle.service.js";
import { SessionService } from "./session.service.js";

export interface Authenticated {
  user: AuthUser;
  /** Effective value: remember-me is ignored for the types that cannot use it. */
  remember: boolean;
}

/** Prisma enums are upper case, contracts lower case: same words. */
const lower = <T extends string>(v: T) => v.toLowerCase() as Lowercase<T>;

@Injectable()
export class AuthService {
  private dummyHash?: Promise<string>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly passwords: PasswordService,
    private readonly throttle: LoginThrottleService,
    private readonly altcha: AltchaService,
    private readonly sessions: SessionService,
  ) {}

  /**
   * Checks the credentials. Order matters, and nothing here may reveal whether a username
   * exists: lock -> captcha -> password (a dummy hash is verified for unknown usernames so the
   * timing is alike) -> account status (only after a correct password).
   */
  async authenticate(input: LoginRequest, ip: string): Promise<Authenticated> {
    const { username, password, altcha } = input;
    const state = await this.throttle.check(username, ip);
    if (state.lockedForSeconds > 0) {
      throw new ApiHttpException(
        429,
        "account_locked",
        "Too many attempts, try again later",
        undefined,
        state.lockedForSeconds,
      );
    }
    if (state.captchaRequired && !(await this.altcha.verify(altcha))) {
      throw new ApiHttpException(400, "captcha_required", "Captcha required");
    }

    const account = await this.prisma.account.findFirst({
      where: { username, deletedAt: null, user: { deletedAt: null } },
      include: { credential: true, user: true },
    });
    const hash = account?.credential?.passwordHash ?? (await this.getDummyHash());
    const valid = await this.passwords.verify(hash, password);
    if (!account?.credential || !valid) {
      await this.throttle.recordFailure(username, ip);
      throw new ApiHttpException(401, "invalid_credentials", "Invalid username or password");
    }

    await this.throttle.recordSuccess(username);
    if (account.status === "DISABLED") {
      throw new ApiHttpException(403, "account_disabled", "Account disabled");
    }

    if (this.passwords.needsRehash(hash)) {
      await this.prisma.credential.update({
        where: { accountId: account.id },
        data: { passwordHash: await this.passwords.hash(password) },
      });
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.credential.update({
        where: { accountId: account.id },
        data: { lastUsedAt: new Date() },
      });
      await this.audit.record(tx, {
        actorId: account.userId,
        action: "auth.login",
        entityType: "user",
        entityId: account.userId,
        metadata: { ip: ip || null },
      });
    });

    const canRemember = !(NO_REMEMBER_TYPES as readonly UserType[]).includes(account.user.type);
    return {
      remember: input.remember === true && canRemember,
      user: toAuthUser(account, account.user, account.credential.mustChangePassword),
    };
  }

  async profile(userId: string): Promise<AuthUser> {
    const account = await this.prisma.account.findFirstOrThrow({
      where: { userId, deletedAt: null },
      include: { credential: true, user: true },
    });
    return toAuthUser(account, account.user, account.credential?.mustChangePassword ?? false);
  }

  /** Verifies the current password, applies the change and ends every other session. */
  async changePassword(userId: string, keepSid: string, current: string, next: string) {
    const account = await this.requireCredential(userId, current);
    this.assertPassword(next, account);
    const passwordHash = await this.passwords.hash(next);
    await this.prisma.$transaction(async (tx) => {
      await tx.credential.update({
        where: { accountId: account.id },
        data: { passwordHash, passwordChangedAt: new Date(), mustChangePassword: false },
      });
      await this.audit.record(tx, {
        actorId: userId,
        action: "password.changed",
        entityType: "user",
        entityId: userId,
      });
    });
    await this.sessions.revokeOthers(userId, keepSid);
  }

  /** Alumno usernames are their boleta and never change. Everyone else may rename. */
  async changeUsername(userId: string, keepSid: string, current: string, username: string) {
    const account = await this.requireCredential(userId, current);
    if (account.user.type === "ALUMNO") {
      throw new ApiHttpException(403, "forbidden", "Alumno usernames cannot be changed");
    }
    const parsed = usernameSchema.safeParse(username);
    if (!parsed.success) {
      throw new ApiHttpException(400, "validation_failed", "Invalid username");
    }
    if (parsed.data === account.username) return account.username;
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.account.update({ where: { id: account.id }, data: { username: parsed.data } });
        await this.audit.record(tx, {
          actorId: userId,
          action: "username.changed",
          entityType: "user",
          entityId: userId,
          metadata: { from: account.username, to: parsed.data },
        });
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ApiHttpException(409, "conflict", "Username already in use");
      }
      throw error;
    }
    await this.sessions.revokeOthers(userId, keepSid);
    return parsed.data;
  }

  private async requireCredential(userId: string, password: string) {
    const account = await this.prisma.account.findFirstOrThrow({
      where: { userId, deletedAt: null },
      include: { credential: true, user: true },
    });
    const valid =
      account.credential &&
      (await this.passwords.verify(account.credential.passwordHash, password));
    if (!valid) throw new ApiHttpException(403, "invalid_credentials", "Invalid password");
    return account;
  }

  private assertPassword(
    password: string,
    account: {
      username: string;
      user: { name: string; lastName: string; secondLastName: string | null };
    },
  ) {
    try {
      this.passwords.assertAllowed(password, {
        username: account.username,
        names: [account.user.name, account.user.lastName, account.user.secondLastName ?? ""],
      });
    } catch (error) {
      if (error instanceof IdentityError) {
        throw new ApiHttpException(400, "validation_failed", error.message);
      }
      throw error;
    }
  }

  private getDummyHash() {
    return (this.dummyHash ??= this.passwords.hash("dummy-password-for-constant-time"));
  }
}

function toAuthUser(
  account: { username: string; status: AccountStatus; denialReason: string | null },
  user: { id: string; type: UserType; name: string; lastName: string },
  mustChangePassword: boolean,
): AuthUser {
  return {
    id: user.id,
    username: account.username,
    type: lower(user.type),
    name: user.name,
    lastName: user.lastName,
    status: lower(account.status),
    denialReason: account.status === "DENIED" ? account.denialReason : null,
    mustChangePassword,
  };
}

const isUniqueViolation = (e: unknown) => (e as { code?: string })?.code === "P2002";
