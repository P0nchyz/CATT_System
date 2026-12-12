import { Injectable, OnModuleDestroy } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import connectPgSimple from "connect-pg-simple";
import session from "express-session";
import pg from "pg";
import type { RequestHandler } from "express";
import type { EnvConfig } from "../../config/env.schema.js";

const DEV_SECRET = "dev-only-insecure-session-secret-change-me";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** Idle timeout slides with activity; the absolute lifetime is enforced by the auth guard. */
export function sessionLifetimes(remember: boolean) {
  return remember
    ? { idleMs: 7 * DAY, absoluteMs: 30 * DAY }
    : { idleMs: 30 * MINUTE, absoluteMs: 8 * HOUR };
}

export const sessionCookieName = (secure: boolean) => (secure ? "__Host-catt.sid" : "catt.sid");

export const sessionCookieOptions = (secure: boolean) =>
  ({ httpOnly: true, sameSite: "strict", secure: secure, path: "/" }) as const;

/** express-session backed by the Postgres `session` table (survives restarts, shared by replicas). */
@Injectable()
export class SessionRuntime implements OnModuleDestroy {
  readonly middleware: RequestHandler;
  readonly store: session.Store;
  readonly secure: boolean;
  private readonly pool: pg.Pool;

  constructor(config: ConfigService<EnvConfig, true>) {
    this.secure = config.get("COOKIE_SECURE") ?? config.get("NODE_ENV") === "production";
    this.pool = new pg.Pool({ connectionString: config.get("DATABASE_URL"), max: 3 });
    const PgStore = connectPgSimple(session);
    this.store = new PgStore({
      pool: this.pool,
      tableName: "session",
      createTableIfMissing: false,
      pruneSessionInterval: 15 * 60,
    });
    this.middleware = session({
      name: sessionCookieName(this.secure),
      secret: config.get("SESSION_SECRET") ?? DEV_SECRET,
      store: this.store,
      resave: false,
      // No session (and no cookie) for anonymous visitors: one is created at login.
      saveUninitialized: false,
      // Every response pushes the expiry forward: that is the idle timeout.
      rolling: true,
      cookie: sessionCookieOptions(this.secure),
    });
  }

  async onModuleDestroy() {
    await this.pool.end();
  }
}
