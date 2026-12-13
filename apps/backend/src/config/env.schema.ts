import { z } from "zod";

/** Env booleans arrive as strings; `z.coerce.boolean()` would make "false" truthy. */
const boolString = z.enum(["true", "false"]).transform((v) => v === "true");

export const envSchema = z
  .object({
    NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
    PORT: z.coerce.number().default(3000),
    DATABASE_URL: z.string().url(),
    PGBOSS_SCHEMA: z.string().default("pgboss"),
    WORKER_CONCURRENCY: z.coerce.number().int().positive().default(2),
    /** Worker liveness: the worker touches this file while healthy; `dist/healthcheck.js` reads it. */
    WORKER_HEARTBEAT_FILE: z.string().default("/tmp/catt-worker-heartbeat"),
    WORKER_HEARTBEAT_INTERVAL_SECONDS: z.coerce.number().int().positive().default(15),
    LOG_LEVEL: z
      .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
      .default("info"),
    /** Human-readable logs (needs pino-pretty, a dev dependency). Defaults to on in development only. */
    LOG_PRETTY: boolString.optional(),
    /** Serve OpenAPI docs at /api/docs. Defaults to on, except in production. */
    SWAGGER_ENABLED: boolString.optional(),
    /** Reverse proxies in front of the API (0 = none). Needed for the real client IP. */
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).default(0),
    /** S3-compatible object storage (SeaweedFS in dev). Omit the endpoint for AWS itself. */
    S3_ENDPOINT: z.string().url().optional(),
    S3_REGION: z.string().default("us-east-1"),
    /** Lowercase letters, digits, dots and hyphens only (S3 rule; underscores are rejected). */
    S3_BUCKET: z
      .string()
      .regex(/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/, "invalid S3 bucket name")
      .default("catt-files"),
    /** Both or neither; neither falls back to the AWS SDK credential chain (IAM roles, etc.). */
    S3_ACCESS_KEY_ID: z.string().min(1).optional(),
    S3_SECRET_ACCESS_KEY: z.string().min(1).optional(),
    S3_FORCE_PATH_STYLE: boolString.default(true),
    /** Create the bucket at startup if missing. Defaults to on, except in production. */
    S3_CREATE_BUCKET: boolString.optional(),
    /** HMAC key for CSRF tokens. Required in production; generate with `openssl rand -hex 32`. */
    CSRF_SECRET: z.string().min(32).optional(),
    /**
     * Secure cookies with the `__Host-` prefix (HTTPS only). Defaults to on in production; turn off
     * only to run the production build over plain HTTP locally (docker compose).
     */
    COOKIE_SECURE: boolString.optional(),
    /** Signs the session cookie. Required in production; generate with `openssl rand -hex 32`. */
    SESSION_SECRET: z.string().min(32).optional(),
    /** Signs altcha challenges. Required in production; generate with `openssl rand -hex 32`. */
    ALTCHA_SECRET: z.string().min(32).optional(),
    /** Demo only: lets personal_CATT move "today" to present period transitions. Never in production. */
    DEMO_CLOCK: boolString.default(false),
    /**
     * Browser push (Web Push). All three or none; without them push is off and only the inbox and
     * the websocket work. Keys: `pnpm --filter @CATT_System/backend vapid`. The subject identifies
     * the sender to push services: the site URL (https) or a `mailto:`; use the site, not a person.
     */
    VAPID_PUBLIC_KEY: z.string().min(1).optional(),
    VAPID_PRIVATE_KEY: z.string().min(1).optional(),
    VAPID_SUBJECT: z
      .string()
      .regex(/^(https:\/\/|mailto:)/, "must start with https:// or mailto:")
      .optional(),
    /** Captcha difficulty (PBKDF2 iterations the visitor's browser grinds through, ~1s at 50000). */
    ALTCHA_COST: z.coerce.number().int().min(100).default(1_000),
  })
  .superRefine((env, ctx) => {
    if (!env.S3_ACCESS_KEY_ID !== !env.S3_SECRET_ACCESS_KEY) {
      ctx.addIssue({
        code: "custom",
        path: ["S3_SECRET_ACCESS_KEY"],
        message: "S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY must be set together",
      });
    }
    const vapid = [env.VAPID_PUBLIC_KEY, env.VAPID_PRIVATE_KEY, env.VAPID_SUBJECT];
    if (vapid.some(Boolean) && !vapid.every(Boolean)) {
      ctx.addIssue({
        code: "custom",
        path: ["VAPID_SUBJECT"],
        message: "VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT must be set together",
      });
    }
    if (env.NODE_ENV === "production") {
      for (const key of ["CSRF_SECRET", "SESSION_SECRET", "ALTCHA_SECRET"] as const) {
        if (!env[key])
          ctx.addIssue({ code: "custom", path: [key], message: "required in production" });
      }
    }
  });

export type EnvConfig = z.infer<typeof envSchema>;
