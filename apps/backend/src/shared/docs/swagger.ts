import type { INestApplication } from "@nestjs/common";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { apiErrorSchema, CSRF_HEADER } from "@CATT_System/contracts";
import { zodSchema } from "./zod-schema.js";

/** Served under the global prefix: /api/docs (UI) and /api/docs-json (raw OpenAPI). */
export const DOCS_PATH = "docs";

export function setupSwagger(app: INestApplication) {
  const config = new DocumentBuilder()
    .setTitle("CATT API")
    .setDescription("Trabajos Terminales management system")
    .addApiKey({ type: "apiKey", in: "header", name: CSRF_HEADER }, "csrf")
    .build();
  const document = SwaggerModule.createDocument(app, config);

  // Every operation can fail with the standard error body (see AllExceptionsFilter).
  const problem = {
    description: "Error",
    content: { "application/problem+json": { schema: zodSchema(apiErrorSchema) } },
  };
  for (const path of Object.values(document.paths)) {
    for (const operation of Object.values(path)) {
      if (operation && typeof operation === "object" && "responses" in operation) {
        (operation.responses as Record<string, unknown>)["default"] ??= problem;
      }
    }
  }

  SwaggerModule.setup(DOCS_PATH, app, document, {
    useGlobalPrefix: true,
    jsonDocumentUrl: `${DOCS_PATH}-json`,
  });
}
