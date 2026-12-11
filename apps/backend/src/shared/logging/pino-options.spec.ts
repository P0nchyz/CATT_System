import type { IncomingMessage, ServerResponse } from "node:http";
import pino from "pino";
import { describe, expect, it } from "vitest";
import { buildPinoOptions } from "./pino-options.js";

const build = (env: Partial<Parameters<typeof buildPinoOptions>[0]> = {}) =>
  buildPinoOptions({ LOG_LEVEL: "info", LOG_PRETTY: undefined, NODE_ENV: "production", ...env })
    .pinoHttp as Exclude<
    NonNullable<ReturnType<typeof buildPinoOptions>["pinoHttp"]>,
    unknown[]
  > & {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    [k: string]: any;
  };

describe("buildPinoOptions", () => {
  it("logs the request id handed over by the x-request-id middleware", () => {
    const res = { getHeader: (h: string) => (h === "x-request-id" ? "abc-123" : undefined) };
    expect(build().genReqId({} as IncomingMessage, res as unknown as ServerResponse)).toBe(
      "abc-123",
    );
  });

  it("skips health probes only", () => {
    const ignore = build().autoLogging.ignore;
    expect(ignore({ url: "/api/health/live" })).toBe(true);
    expect(ignore({ url: "/api/health/ready" })).toBe(true);
    expect(ignore({ url: "/api/users" })).toBe(false);
  });

  it("maps status codes to levels", () => {
    const level = build().customLogLevel;
    const at = (statusCode: number, err?: Error) => level({}, { statusCode }, err);
    expect(at(200)).toBe("info");
    expect(at(404)).toBe("warn");
    expect(at(503)).toBe("error");
    expect(at(200, new Error("x"))).toBe("error");
  });

  it("serializes requests without headers, cookies or bodies", () => {
    const req = build().serializers.req({
      id: "r1",
      method: "POST",
      url: "/api/x",
      headers: { cookie: "session=secret", authorization: "Bearer secret" },
      body: { password: "secret" },
    });
    expect(req).toEqual({ id: "r1", method: "POST", url: "/api/x" });
  });

  it("redacts sensitive headers if a request object is logged by hand", () => {
    const lines: string[] = [];
    const logger = pino(
      { redact: build().redact },
      { write: (line: string) => void lines.push(line) },
    );
    logger.info(
      {
        req: { headers: { cookie: "session=secret", authorization: "Bearer secret", accept: "x" } },
      },
      "hi",
    );
    expect(lines[0]).not.toContain("secret");
    expect(lines[0]).toContain('"accept":"x"');
  });

  it("pretty-prints in development only", () => {
    expect(build({ NODE_ENV: "development" }).transport).toBeDefined();
    expect(build({ NODE_ENV: "production" }).transport).toBeUndefined();
    expect(build({ NODE_ENV: "production", LOG_PRETTY: true }).transport).toBeDefined();
    expect(build({ NODE_ENV: "development", LOG_PRETTY: false }).transport).toBeUndefined();
  });
});
