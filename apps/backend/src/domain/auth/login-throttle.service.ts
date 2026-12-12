import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service.js";
import { lockSeconds, THROTTLE } from "./auth.constants.js";

export interface ThrottleState {
  /** Seconds the username stays locked (0 = not locked). */
  lockedForSeconds: number;
  captchaRequired: boolean;
}

/**
 * Failed-login counters kept per *submitted* username (whether or not the account exists, so
 * the behaviour reveals nothing) and per client IP.
 */
@Injectable()
export class LoginThrottleService {
  constructor(private readonly prisma: PrismaService) {}

  async check(username: string, ip: string): Promise<ThrottleState> {
    const [user, ipRow] = await Promise.all([
      this.prisma.loginThrottle.findUnique({
        where: { subjectType_subject: { subjectType: "USERNAME", subject: username } },
      }),
      ip
        ? this.prisma.loginThrottle.findUnique({
            where: { subjectType_subject: { subjectType: "IP", subject: ip } },
          })
        : null,
    ]);
    const now = Date.now();
    const userFailures = fresh(user, THROTTLE.usernameWindowSeconds, now);
    const ipFailures = fresh(ipRow, THROTTLE.ipWindowSeconds, now);
    const lockedMs = user?.lockedUntil ? user.lockedUntil.getTime() - now : 0;
    return {
      lockedForSeconds: lockedMs > 0 ? Math.ceil(lockedMs / 1000) : 0,
      // One failure is enough for the username; the IP needs many (it is a shared address).
      captchaRequired: userFailures >= 1 || ipFailures >= THROTTLE.ipCaptchaThreshold,
    };
  }

  /** Records a failed attempt. Returns the lock applied, in seconds (0 = none). */
  async recordFailure(username: string, ip: string): Promise<number> {
    const failures = await this.bump("USERNAME", username, THROTTLE.usernameWindowSeconds);
    if (ip) await this.bump("IP", ip, THROTTLE.ipWindowSeconds);
    const seconds = lockSeconds(failures);
    if (seconds > 0) {
      await this.prisma.loginThrottle.update({
        where: { subjectType_subject: { subjectType: "USERNAME", subject: username } },
        data: { lockedUntil: new Date(Date.now() + seconds * 1000) },
      });
    }
    return seconds;
  }

  /** A successful login clears the username (not the IP: that would let a bot reset it). */
  async recordSuccess(username: string) {
    await this.prisma.loginThrottle.deleteMany({
      where: { subjectType: "USERNAME", subject: username },
    });
  }

  /** Atomic increment; restarts the count when the last failure is outside the window. */
  private async bump(type: "USERNAME" | "IP", subject: string, windowSeconds: number) {
    const rows = await this.prisma.$queryRaw<{ failures: number }[]>`
      INSERT INTO login_throttle (subject_type, subject, failures, last_failure_at)
      VALUES (${type}::throttle_subject, ${subject}, 1, now())
      ON CONFLICT (subject_type, subject) DO UPDATE SET
        failures = CASE
          WHEN login_throttle.last_failure_at < now() - make_interval(secs => ${windowSeconds})
          THEN 1 ELSE login_throttle.failures + 1 END,
        locked_until = CASE
          WHEN login_throttle.last_failure_at < now() - make_interval(secs => ${windowSeconds})
          THEN NULL ELSE login_throttle.locked_until END,
        last_failure_at = now()
      RETURNING failures`;
    return rows[0]!.failures;
  }
}

function fresh(
  row: { failures: number; lastFailureAt: Date | null } | null,
  windowSeconds: number,
  now: number,
) {
  if (!row?.lastFailureAt) return 0;
  return now - row.lastFailureAt.getTime() > windowSeconds * 1000 ? 0 : row.failures;
}
