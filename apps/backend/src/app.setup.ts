import type { INestApplication } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { NestExpressApplication } from "@nestjs/platform-express";
import cookieParser from "cookie-parser";
import type { NextFunction, Request, Response } from "express";
import helmet from "helmet";
import type { EnvConfig } from "./config/env.schema.js";
import { DOCS_PATH, setupSwagger } from "./shared/docs/index.js";
import { requestId } from "./shared/http/index.js";
import { Logger } from "./shared/logging/index.js";
import { SessionRuntime } from "./shared/security/index.js";

const strictHeaders = helmet();
// Swagger UI loads inline scripts and styles, which the default CSP blocks.
const docsHeaders = helmet({ contentSecurityPolicy: false });

/** Runtime wiring shared by `main.ts` and the e2e tests. */
export function configureApp(app: INestApplication) {
  const config = app.get<ConfigService<EnvConfig, true>>(ConfigService);
  const proxyHops = config.get("TRUST_PROXY_HOPS");
  if (proxyHops > 0) (app as NestExpressApplication).set("trust proxy", proxyHops);

  app.useLogger(app.get(Logger));
  app.setGlobalPrefix("api");
  app.use(requestId);
  app.use((req: Request, res: Response, next: NextFunction) => {
    const headers = req.path.startsWith(`/api/${DOCS_PATH}`) ? docsHeaders : strictHeaders;
    headers(req, res, next);
  });
  app.use(cookieParser());
  app.use(app.get(SessionRuntime).middleware);

  const swagger = config.get("SWAGGER_ENABLED") ?? config.get("NODE_ENV") !== "production";
  if (swagger) setupSwagger(app);

  // SIGTERM/SIGINT -> onModuleDestroy (pg-boss stop, Prisma disconnect)
  app.enableShutdownHooks();
}
