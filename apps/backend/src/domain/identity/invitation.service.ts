import { createHash, randomBytes } from "node:crypto";
import { Injectable } from "@nestjs/common";
import { passwordSchema, usernameSchema } from "@CATT_System/contracts";
import { Prisma, type InvitationPurpose, type UserType } from "../../generated/prisma/client.js";
import { PrismaService } from "../../prisma/prisma.service.js";
import { AuditService } from "../../shared/audit/index.js";
import { IdentityError } from "./identity.errors.js";
import { PasswordService } from "./password.service.js";
import type { Actor } from "./identity.service.js";

export const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/** Types that get links: new profesores and externos (invite) and, for resets, everyone with an account. */
const RESETTABLE: readonly UserType[] = ["ALUMNO", "PROFESOR", "DIRECTOR_EXTERNO"];
const INVITABLE: readonly UserType[] = ["PROFESOR", "DIRECTOR_EXTERNO"];

export interface IssuedInvitation {
  id: string;
  token: string;
  userId: string;
  expiresAt: Date;
}

/** Unknown, expired, used and revoked links all look the same to the caller. */
const invalidLink = () => new IdentityError("not_found", "Enlace no válido o vencido");

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

/**
 * One-time links that let someone set credentials without any email: an invitation (a new
 * profesor picks username and password) or a password reset (someone with an account picks a
 * new password). Only the SHA-256 of the 32-byte token is stored; it is shown once.
 */
@Injectable()
export class InvitationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly passwords: PasswordService,
  ) {}

  /** Issues a link, revoking any open one for the same user and purpose. */
  async issue(actor: Actor, userId: string, purpose: InvitationPurpose): Promise<IssuedInvitation> {
    const token = randomBytes(32).toString("base64url");
    const expiresAt = new Date(Date.now() + INVITATION_TTL_MS);

    return this.prisma.$transaction(async (tx) => {
      const user = await tx.user.findUnique({ where: { id: userId }, include: { account: true } });
      if (!user || user.deletedAt) throw new IdentityError("not_found", "Usuario no encontrado");

      if (purpose === "INVITE") {
        if (!INVITABLE.includes(user.type)) {
          throw new IdentityError(
            "wrong_user_type",
            "Solo los profesores y directores externos se invitan",
          );
        }
        if (user.account) {
          throw new IdentityError("invalid_transition", "El usuario ya tiene una cuenta");
        }
      } else {
        if (!RESETTABLE.includes(user.type)) {
          throw new IdentityError("wrong_user_type", "Este tipo de usuario no usa enlaces");
        }
        if (!user.account || user.account.deletedAt) {
          throw new IdentityError("invalid_transition", "El usuario aún no tiene cuenta");
        }
      }

      await tx.invitation.updateMany({
        where: { userId, purpose, usedAt: null, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      const created = await tx.invitation.create({
        data: {
          userId,
          purpose,
          tokenHash: hashToken(token),
          createdById: isUuid(actor) ? actor : null,
          expiresAt,
        },
      });
      await this.audit.record(tx, {
        actorId: actor,
        action: "invitation.created",
        entityType: "user",
        entityId: userId,
        metadata: { purpose, invitationId: created.id, expiresAt: expiresAt.toISOString() },
      });
      return { id: created.id, token, userId, expiresAt };
    });
  }

  /** Withdraws every open link of a user. Returns how many there were. */
  async revokeOpen(actor: Actor, userId: string): Promise<number> {
    return this.prisma.$transaction(async (tx) => {
      const { count } = await tx.invitation.updateMany({
        where: { userId, usedAt: null, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      if (count > 0) {
        await this.audit.record(tx, {
          actorId: actor,
          action: "invitation.revoked",
          entityType: "user",
          entityId: userId,
          metadata: { count },
        });
      }
      return count;
    });
  }

  /** What the page needs to greet the invitee. Does not consume the link. */
  async inspect(token: string) {
    const invitation = await this.findOpen(this.prisma, token);
    const account = await this.prisma.account.findUnique({ where: { userId: invitation.userId } });
    return {
      purpose: invitation.purpose,
      name: invitation.user.name,
      lastName: invitation.user.lastName,
      username: invitation.purpose === "PASSWORD_RESET" ? (account?.username ?? null) : null,
      expiresAt: invitation.expiresAt,
    };
  }

  /**
   * Consumes the link. Invites create the account (ACTIVE: a personal_CATT vouched for the
   * person); resets replace the password, end every session and clear the lockout.
   * A failure after the token was checked (taken username, weak password) leaves it usable.
   */
  async accept(input: { token: string; password: string; username?: string }) {
    const invitation = await this.findOpen(this.prisma, input.token);
    const { user } = invitation;
    if (!passwordSchema.safeParse(input.password).success) {
      throw new IdentityError(
        "invalid_input",
        "La contraseña debe tener entre 10 y 128 caracteres",
      );
    }

    let username: string;
    if (invitation.purpose === "INVITE") {
      const parsed = usernameSchema.safeParse(input.username);
      if (!parsed.success)
        throw new IdentityError("invalid_input", "Elige un nombre de usuario válido");
      username = parsed.data;
    } else {
      const account = await this.prisma.account.findUnique({ where: { userId: user.id } });
      if (!account) throw invalidLink();
      username = account.username;
    }
    this.passwords.assertAllowed(input.password, {
      username,
      names: [user.name, user.lastName, user.secondLastName ?? ""],
    });
    const passwordHash = await this.passwords.hash(input.password);

    try {
      await this.prisma.$transaction(async (tx) => {
        // Single use: whoever flips this first wins, even with concurrent submissions.
        const claimed = await tx.invitation.updateMany({
          where: {
            id: invitation.id,
            usedAt: null,
            revokedAt: null,
            expiresAt: { gt: new Date() },
          },
          data: { usedAt: new Date() },
        });
        if (claimed.count !== 1) throw invalidLink();

        if (invitation.purpose === "INVITE") {
          await tx.account.create({
            data: {
              username,
              userId: user.id,
              status: "ACTIVE",
              credential: { create: { passwordHash } },
            },
          });
        } else {
          const updated = await tx.credential.updateMany({
            where: { account: { userId: user.id } },
            data: { passwordHash, passwordChangedAt: new Date(), mustChangePassword: false },
          });
          if (updated.count !== 1) throw invalidLink();
          await tx.$executeRaw`DELETE FROM "session" WHERE "sess" ->> 'userId' = ${user.id}`;
          await tx.loginThrottle.deleteMany({
            where: { subjectType: "USERNAME", subject: username.toLowerCase() },
          });
        }
        await this.audit.record(tx, {
          actorId: user.id,
          action:
            invitation.purpose === "INVITE" ? "invitation.accepted" : "password.reset_by_link",
          entityType: "user",
          entityId: user.id,
          metadata: { invitationId: invitation.id },
        });
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002" &&
        invitation.purpose === "INVITE"
      ) {
        throw new IdentityError("username_taken", "El nombre de usuario ya está en uso");
      }
      throw error;
    }
  }

  private async findOpen(db: Pick<PrismaService, "invitation">, token: string) {
    const invitation = await db.invitation.findUnique({
      where: { tokenHash: hashToken(token) },
      include: { user: true },
    });
    if (
      !invitation ||
      invitation.usedAt ||
      invitation.revokedAt ||
      invitation.expiresAt <= new Date() ||
      invitation.user.deletedAt
    ) {
      throw invalidLink();
    }
    return invitation;
  }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (v: string) => UUID_RE.test(v);
