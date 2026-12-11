import type { ApiResponseSchemaHost } from "@nestjs/swagger";
import { createSchema } from "zod-openapi";
import type { z } from "zod";

/**
 * OpenAPI schema for a zod schema (the contracts package is the source of truth), for use in
 * Swagger decorators: `@ApiOkResponse({ schema: zodSchema(csrfTokenResponseSchema) })`.
 * Use `io: "input"` for request bodies and `"output"` (default) for responses.
 */
export function zodSchema(
  schema: z.ZodType,
  io: "input" | "output" = "output",
): ApiResponseSchemaHost["schema"] {
  // zod-openapi returns an OpenAPI 3.1 schema; swagger's type is the 3.0 flavour of the same shape.
  return createSchema(schema, { io }).schema as ApiResponseSchemaHost["schema"];
}
