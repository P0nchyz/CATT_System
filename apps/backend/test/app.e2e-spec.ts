import { Body, Controller, Get, Post } from "@nestjs/common";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import type { App } from "supertest/types";
import { z } from "zod";
import { apiErrorSchema, CSRF_HEADER, csrfTokenResponseSchema } from "@CATT_System/contracts";
import { AppModule } from "../src/app.module.js";
import { configureApp } from "../src/app.setup.js";
import { Public } from "../src/shared/security/index.js";

/** Test-only routes: the app has no state-changing endpoint to exercise CSRF with yet. */
@Public()
@Controller("test-echo")
class EchoController {
  @Post()
  echo(@Body() body: unknown) {
    return z.object({ name: z.string().min(2) }).parse(body);
  }

  @Get("boom")
  boom() {
    throw new Error("secret internal detail");
  }
}

describe("HTTP layer (e2e)", () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
      controllers: [EchoController],
    }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it("GET /api/hello", () =>
    request(app.getHttpServer()).get("/api/hello").expect(200).expect("Hello World!"));

  describe("health", () => {
    it("live", async () => {
      const res = await request(app.getHttpServer()).get("/api/health/live").expect(200);
      expect(res.body).toEqual({ status: "ok" });
    });

    it("ready reports database, queue and storage", async () => {
      const res = await request(app.getHttpServer()).get("/api/health/ready").expect(200);
      expect(res.body.status).toBe("ok");
      expect(res.body.info).toMatchObject({
        database: { status: "up" },
        queue: { status: "up" },
        storage: { status: "up" },
      });
    });
  });

  describe("security headers", () => {
    it("sets helmet defaults and hides the framework", async () => {
      const res = await request(app.getHttpServer()).get("/api/hello").expect(200);
      expect(res.headers["x-content-type-options"]).toBe("nosniff");
      expect(res.headers["content-security-policy"]).toBeDefined();
      expect(res.headers["x-powered-by"]).toBeUndefined();
    });

    it("relaxes the CSP for the docs UI only", async () => {
      const ui = await request(app.getHttpServer()).get("/api/docs").redirects(1).expect(200);
      expect(ui.headers["content-security-policy"]).toBeUndefined();
      expect(ui.headers["x-content-type-options"]).toBe("nosniff");
    });
  });

  describe("openapi", () => {
    it("documents the endpoints, with the standard error as default response", async () => {
      const res = await request(app.getHttpServer()).get("/api/docs-json").expect(200);
      const csrf = res.body.paths["/api/csrf"].get;
      expect(csrf.responses["200"].content["application/json"].schema).toMatchObject({
        type: "object",
        required: ["token"],
      });
      const error = csrf.responses.default.content["application/problem+json"].schema;
      expect(error.properties.code.enum).toContain("csrf_invalid");
      expect(res.body.paths["/api/health/ready"]).toBeDefined();
    });
  });

  describe("errors", () => {
    it("returns the standard shape with a request id for unknown routes", async () => {
      const res = await request(app.getHttpServer()).get("/api/nope").expect(404);
      expect(res.headers["content-type"]).toMatch(/application\/problem\+json/);
      const body = apiErrorSchema.parse(res.body);
      expect(body).toMatchObject({ status: 404, code: "not_found" });
      expect(body.requestId).toBe(res.headers["x-request-id"]);
    });

    it("echoes a sane incoming x-request-id", async () => {
      const res = await request(app.getHttpServer())
        .get("/api/nope")
        .set("x-request-id", "trace-abc12345")
        .expect(404);
      expect(res.body.requestId).toBe("trace-abc12345");
    });

    it("hides internal details of unexpected errors", async () => {
      const res = await request(app.getHttpServer()).get("/api/test-echo/boom").expect(500);
      expect(apiErrorSchema.parse(res.body)).toMatchObject({ status: 500, code: "internal" });
      expect(JSON.stringify(res.body)).not.toContain("secret internal detail");
    });
  });

  describe("csrf", () => {
    it("rejects a state-changing request without a token", async () => {
      const res = await request(app.getHttpServer())
        .post("/api/test-echo")
        .send({ name: "ok" })
        .expect(403);
      expect(apiErrorSchema.parse(res.body)).toMatchObject({ status: 403, code: "csrf_invalid" });
    });

    it("accepts a request carrying the issued token and cookie", async () => {
      const agent = request.agent(app.getHttpServer());
      const issued = await agent.get("/api/csrf").expect(200);
      const { token } = csrfTokenResponseSchema.parse(issued.body);
      expect(issued.headers["cache-control"]).toBe("no-store");

      await agent.post("/api/test-echo").set(CSRF_HEADER, token).send({ name: "ok" }).expect(201);
    });

    it("rejects a token without the matching cookie", async () => {
      const issued = await request(app.getHttpServer()).get("/api/csrf").expect(200);
      await request(app.getHttpServer())
        .post("/api/test-echo")
        .set(CSRF_HEADER, issued.body.token)
        .send({ name: "ok" })
        .expect(403);
    });

    it("maps zod failures to field errors once past CSRF", async () => {
      const agent = request.agent(app.getHttpServer());
      const { token } = (await agent.get("/api/csrf")).body;
      const res = await agent
        .post("/api/test-echo")
        .set(CSRF_HEADER, token)
        .send({ name: "x" })
        .expect(400);
      const body = apiErrorSchema.parse(res.body);
      expect(body.code).toBe("validation_failed");
      expect(body.errors?.[0]).toMatchObject({ path: "name" });
    });
  });
});
