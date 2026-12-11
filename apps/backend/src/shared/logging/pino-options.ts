import { randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Params } from "nestjs-pino";
import type { EnvConfig } from "../../config/env.schema.js";

type LoggingEnv = Pick<EnvConfig, "LOG_LEVEL" | "LOG_PRETTY" | "NODE_ENV">;

/** Health probes fire every few seconds; logging them would drown real traffic. */
const QUIET_PREFIX = "/api/health";

export function buildPinoOptions(env: LoggingEnv): Params {
  const pretty = env.LOG_PRETTY ?? env.NODE_ENV === "development";
  return {
    pinoHttp: {
      level: env.LOG_LEVEL,
      // Same id as the `x-request-id` header and the `requestId` in error bodies.
      genReqId: (_req: IncomingMessage, res: ServerResponse) =>
        res.getHeader("x-request-id")?.toString() ?? randomUUID(),
      autoLogging: { ignore: (req: IncomingMessage) => req.url?.startsWith(QUIET_PREFIX) ?? false },
      customLogLevel: (_req: IncomingMessage, res: ServerResponse, err?: Error) =>
        err || res.statusCode >= 500 ? "error" : res.statusCode >= 400 ? "warn" : "info",
      // Log what happened, never what was sent: no headers, cookies or bodies.
      serializers: {
        req: (req: { id: string; method: string; url: string }) => ({
          id: req.id,
          method: req.method,
          url: req.url,
        }),
        res: (res: { statusCode: number }) => ({ statusCode: res.statusCode }),
      },
      // Safety net in case a custom log call attaches a request or response object.
      redact: {
        paths: [
          "*.headers.cookie",
          "*.headers.authorization",
          '*.headers["x-csrf-token"]',
          '*.headers["set-cookie"]',
        ],
        remove: true,
      },
      ...(pretty && {
        transport: { target: "pino-pretty", options: { singleLine: true, ignore: "pid,hostname" } },
      }),
    },
  };
}
