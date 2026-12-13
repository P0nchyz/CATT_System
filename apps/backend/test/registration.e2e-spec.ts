import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { solveChallenge } from "altcha-lib";
import { deriveKey } from "altcha-lib/algorithms/pbkdf2";
import request from "supertest";
import type { App } from "supertest/types";
import { CSRF_HEADER } from "@CATT_System/contracts";
import { AppModule } from "../src/app.module.js";
import { configureApp } from "../src/app.setup.js";
import { IdentityService } from "../src/domain/identity/index.js";
import { DomainEvents } from "../src/shared/events/index.js";
import { PrismaService } from "../src/prisma/prisma.service.js";

const PASS = "purple turtle sandwich";

describe("Registration (e2e)", () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let identity: IdentityService;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    identity = app.get(IdentityService);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    // Handlers of the previous test may still be writing notifications.
    await app.get(DomainEvents).idle();
    await prisma.$executeRaw`TRUNCATE users, audit_log, login_throttle, session, altcha_used_challenge RESTART IDENTITY CASCADE`;
  });

  function browser() {
    const agent = request.agent(app.getHttpServer());
    let token = "";
    const api = {
      async csrf() {
        token = (await agent.get("/api/csrf")).body.token;
      },
      get: (url: string) => agent.get(url).set(CSRF_HEADER, token),
      post: (url: string, body: object = {}) => agent.post(url).set(CSRF_HEADER, token).send(body),
      async login(username: string, password = PASS) {
        const res = await api.post("/api/auth/login", { username, password });
        if (res.status === 200) token = res.body.csrfToken;
        return res;
      },
      async captcha() {
        const challenge = (await agent.get("/api/auth/altcha")).body;
        const solution = await solveChallenge({ challenge, deriveKey });
        return Buffer.from(JSON.stringify({ challenge, solution })).toString("base64");
      },
    };
    return api;
  }

  const form = (over: object = {}) => ({
    numeroBoleta: "2020000001",
    name: "Ana",
    lastName: "Pérez",
    secondLastName: "Ruiz",
    email: "ana@example.com",
    phone: "+52 55 1234 5678",
    password: PASS,
    ...over,
  });

  async function register(b: ReturnType<typeof browser>, over: object = {}, altcha?: string) {
    return b.post("/api/registration", { ...form(over), altcha: altcha ?? (await b.captcha()) });
  }

  it("registers a pending alumno who can then log in and see their status", async () => {
    const b = browser();
    await b.csrf();
    const res = await register(b);
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ numeroBoleta: "2020000001", status: "pending_review" });
    expect(JSON.stringify(res.body)).not.toContain(PASS);

    const login = await b.login("2020000001");
    expect(login.status).toBe(200);
    expect(login.body.user).toMatchObject({ type: "alumno", status: "pending_review" });

    const stored = await prisma.user.findFirstOrThrow({
      include: { emails: true, phones: true, alumno: true },
    });
    expect(stored.emails[0]).toMatchObject({ email: "ana@example.com", isPrimary: true });
    expect(stored.phones[0]!.phone).toBe("+52 55 1234 5678");
    expect(stored.secondLastName).toBe("Ruiz");
    expect(await prisma.auditLog.count({ where: { action: "alumno.registered" } })).toBe(1);
  });

  it("always requires a captcha, and a captcha is good for one registration only", async () => {
    const b = browser();
    await b.csrf();
    const missing = await b.post("/api/registration", form());
    expect(missing.status).toBe(400);

    const garbage = await register(b, {}, "garbage");
    expect(garbage.body.code).toBe("captcha_required");
    expect(await prisma.user.count()).toBe(0);

    const payload = await b.captcha();
    expect((await register(b, {}, payload)).status).toBe(201);
    const replay = await register(
      b,
      { numeroBoleta: "2020000002", email: "b@example.com" },
      payload,
    );
    expect(replay.body.code).toBe("captcha_required");
    expect(await prisma.user.count()).toBe(1);
  });

  it("is protected by csrf like any other write", async () => {
    const b = browser(); // no csrf() call: no token
    const res = await register(b);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe("csrf_invalid");
  });

  it.each([
    ["a 9-digit boleta", { numeroBoleta: "202000001" }],
    ["a boleta with letters", { numeroBoleta: "20200000ab" }],
    ["a bad email", { email: "not-an-email" }],
    ["a bad phone", { phone: "abc" }],
    ["a short password", { password: "short" }],
    ["a missing name", { name: "" }],
  ])("rejects %s with field details", async (_label, over) => {
    const b = browser();
    await b.csrf();
    const res = await register(b, over);
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("validation_failed");
    expect(res.body.errors?.length).toBeGreaterThan(0);
    expect(await prisma.user.count()).toBe(0);
  });

  it("applies the password context rules (no names or boleta inside)", async () => {
    const b = browser();
    await b.csrf();
    const res = await register(b, { password: "my name is ana perez" });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: "validation_failed", detail: "invalid_input" });
  });

  it("reports a taken boleta or email as a conflict that the client can tell apart", async () => {
    const b = browser();
    await b.csrf();
    await register(b);

    const boleta = await register(b, { email: "other@example.com" });
    expect(boleta.status).toBe(409);
    expect(boleta.body).toMatchObject({ code: "conflict", detail: "boleta_taken" });

    const email = await register(b, { numeroBoleta: "2020000002", email: "ANA@example.com" });
    expect(email.status).toBe(409);
    expect(email.body).toMatchObject({ code: "conflict", detail: "email_taken" });
    expect(await prisma.user.count()).toBe(1);
  });

  it("lets the real student register once a squatted boleta is released", async () => {
    const b = browser();
    await b.csrf();
    await register(b, { email: "squatter@example.com" });
    const squatter = await prisma.user.findFirstOrThrow();
    await identity.releaseAlumno("cli:test", squatter.id);
    expect((await register(b, { email: "real@example.com" })).status).toBe(201);
  });

  describe("re-applying after a denial", () => {
    async function deniedApplicant() {
      const b = browser();
      await b.csrf();
      await register(b);
      const user = await prisma.user.findFirstOrThrow({
        where: { account: { username: "2020000001" } },
      });
      await identity.denyAlumno("cli:test", user.id, "Teléfono incorrecto");
      await b.login("2020000001");
      return { b, user };
    }

    it("moves a denied application back to review, applying the corrections", async () => {
      const { b, user } = await deniedApplicant();
      expect((await b.get("/api/auth/me")).body).toMatchObject({
        status: "denied",
        denialReason: "Teléfono incorrecto",
      });

      const res = await b.post("/api/registration/reapply", {
        phone: "55 9999 8888",
        email: "ana.new@example.com",
        name: "Ana María",
      });
      expect(res.status).toBe(204);

      const me = (await b.get("/api/auth/me")).body;
      expect(me).toMatchObject({ status: "pending_review", denialReason: null, name: "Ana María" });
      const stored = await prisma.user.findUniqueOrThrow({
        where: { id: user.id },
        include: { emails: true, phones: true },
      });
      expect(stored.emails.map((e) => e.email)).toEqual(["ana.new@example.com"]);
      expect(stored.phones.map((p) => p.phone)).toEqual(["55 9999 8888"]);
      expect(await prisma.auditLog.count({ where: { action: "alumno.reapplied" } })).toBe(1);
    });

    it("re-applies without changes, and cannot change the boleta", async () => {
      const { b, user } = await deniedApplicant();
      const res = await b.post("/api/registration/reapply", { numeroBoleta: "2020000099" });
      expect(res.status).toBe(204);
      const account = await prisma.account.findUniqueOrThrow({ where: { userId: user.id } });
      expect(account).toMatchObject({ username: "2020000001", status: "PENDING_REVIEW" });
    });

    it("rolls everything back if the new email is taken", async () => {
      const other = browser();
      await other.csrf();
      await register(other, { numeroBoleta: "2020000002", email: "taken@example.com" });
      const { b } = await deniedApplicant();
      const res = await b.post("/api/registration/reapply", {
        email: "taken@example.com",
        name: "Changed",
      });
      expect(res.status).toBe(409);
      expect(res.body.detail).toBe("email_taken");
      const me = (await b.get("/api/auth/me")).body;
      expect(me).toMatchObject({ status: "denied", name: "Ana" });
    });

    it("is only for denied alumnos", async () => {
      const b = browser();
      await b.csrf();
      await register(b);
      await b.login("2020000001");
      expect((await b.post("/api/registration/reapply")).status).toBe(409); // still pending

      const admin = browser();
      await admin.csrf();
      await identity.createPersonalCatt("cli:test", {
        name: "Root",
        lastName: "Admin",
        username: "rooty",
        password: PASS,
      });
      await admin.login("rooty");
      expect((await admin.post("/api/registration/reapply")).status).toBe(403);
      const anonymous = browser();
      await anonymous.csrf();
      expect((await anonymous.post("/api/registration/reapply")).status).toBe(401);
    });
  });
});
