import { createHash } from "node:crypto";
import { Injectable } from "@nestjs/common";
import type { SessionInfo } from "@CATT_System/contracts";
import { PrismaService } from "../../prisma/prisma.service.js";

interface SessionRow {
  sid: string;
  sess: {
    authenticatedAt?: number;
    remember?: boolean;
    ip?: string | null;
    userAgent?: string | null;
  };
}

/** Public id of a session: a hash, so listing sessions never exposes a usable cookie value. */
export const publicSessionId = (sid: string) => createHash("sha256").update(sid).digest("hex");

/** A user's server-side sessions (the `session` table keeps their user id in `sess`). */
@Injectable()
export class SessionService {
  constructor(private readonly prisma: PrismaService) {}

  private rows(userId: string) {
    return this.prisma.$queryRaw<SessionRow[]>`
      SELECT sid, sess FROM "session"
      WHERE "sess" ->> 'userId' = ${userId} AND expire > now()
      ORDER BY expire DESC`;
  }

  async list(userId: string, currentSid: string): Promise<SessionInfo[]> {
    const rows = await this.rows(userId);
    return rows.map((r) => ({
      id: publicSessionId(r.sid),
      current: r.sid === currentSid,
      createdAt: new Date(r.sess.authenticatedAt ?? 0).toISOString(),
      userAgent: r.sess.userAgent ?? null,
      ip: r.sess.ip ?? null,
      remember: r.sess.remember ?? false,
    }));
  }

  /** Revokes one of the user's own sessions. False when it isn't theirs / doesn't exist. */
  async revoke(userId: string, id: string): Promise<boolean> {
    const target = (await this.rows(userId)).find((r) => publicSessionId(r.sid) === id);
    if (!target) return false;
    await this.prisma.$executeRaw`DELETE FROM "session" WHERE sid = ${target.sid}`;
    return true;
  }

  /** Everything except the session in use (after a password or username change). */
  async revokeOthers(userId: string, keepSid: string) {
    await this.prisma
      .$executeRaw`DELETE FROM "session" WHERE "sess" ->> 'userId' = ${userId} AND sid <> ${keepSid}`;
  }
}
