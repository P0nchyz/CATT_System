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
    const isProd = config.get("NODE_ENV") === "production";
    return doubleCsrf({
      getSecret: () => config.get("CSRF_SECRET") ?? DEV_SECRET,
      // TODO(auth): return the session id once sessions exist, so tokens are bound to a
      // session and rotated on login/logout. Until then tokens are HMAC-signed only; the
      // `__Host-` cookie prefix (production) already blocks subdomain cookie injection.
      getSessionIdentifier: (req) => (req as { session?: { id?: string } }).session?.id ?? "",
      // `__Host-` requires HTTPS, so it is production-only.
      cookieName: isProd ? "__Host-catt.csrf" : "catt.csrf",
      cookieOptions: { sameSite: "strict", secure: isProd, httpOnly: true, path: "/" },
      getCsrfTokenFromRequest: (req) => {
        const header = req.headers[CSRF_HEADER];
        return typeof header === "string" ? header : null;
      },
    });
  },
};
