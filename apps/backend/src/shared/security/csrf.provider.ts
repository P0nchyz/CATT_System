import type { Provider } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { doubleCsrf, type DoubleCsrfUtilities } from "csrf-csrf";
import { CSRF_HEADER } from "@CATT_System/contracts";
import type { EnvConfig } from "../../config/env.schema.js";

export const CSRF = Symbol("CSRF");
export type Csrf = DoubleCsrfUtilities;

/** Only used outside production, where `CSRF_SECRET` may be omitted. */
const DEV_SECRET = "dev-only-insecure-csrf-secret-change-me";

export const csrfProvider: Provider = {
  provide: CSRF,
  inject: [ConfigService],
  useFactory: (config: ConfigService<EnvConfig, true>): Csrf => {
    const secure = config.get("COOKIE_SECURE") ?? config.get("NODE_ENV") === "production";
    return doubleCsrf({
      getSecret: () => config.get("CSRF_SECRET") ?? DEV_SECRET,
      // Logged in: bound to the session, so a token dies with it (login and logout rotate the
      // session). Anonymous: constant, because an anonymous request has no stable session id.
      getSessionIdentifier: (req) => {
        const session = (req as { session?: { id?: string; userId?: string } }).session;
        return session?.userId && session.id ? session.id : "";
      },
      // `__Host-` requires HTTPS, so it is production-only.
      cookieName: secure ? "__Host-catt.csrf" : "catt.csrf",
      cookieOptions: { sameSite: "strict", secure: secure, httpOnly: true, path: "/" },
      getCsrfTokenFromRequest: (req) => {
        const header = req.headers[CSRF_HEADER];
        return typeof header === "string" ? header : null;
      },
    });
  },
};
