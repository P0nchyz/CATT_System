import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import type { App } from "supertest/types";
import { CSRF_HEADER } from "@CATT_System/contracts";
import { AppModule } from "../src/app.module.js";
import { configureApp } from "../src/app.setup.js";
import { IdentityService } from "../src/domain/identity/index.js";
import { DomainEvents } from "../src/shared/events/index.js";
import { PrismaService } from "../src/prisma/prisma.service.js";

const PASS = "purple turtle sandwich";

describe("Admin: application review (e2e)", () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let identity: IdentityService;
  let adminId: string;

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
    adminId = (
      await identity.createPersonalCatt("cli:test", {
        name: "Root",
        lastName: "Admin",
        username: "rooty",
        password: PASS,
      })
    ).id;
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
      del: (url: string) => agent.delete(url).set(CSRF_HEADER, token),
      async login(username: string) {
        const res = await api.post("/api/auth/login", { username, password: PASS });
        token = res.body.csrfToken ?? token;
        return res;
      },
    };
    return api;
  }

  async function asAdmin() {
    const b = browser();
    await b.csrf();
    await b.login("rooty");
    return b;
  }

  const applicant = (n: number) =>
    identity.registerAlumno({
      numeroBoleta: String(2020000000 + n),
      name: `Alumno${n}`,
      lastName: "Pérez",
      email: `a${n}@example.com`,
      phone: "5512345678",
      password: PASS,
    });

  describe("access control", () => {
    it("is closed to anonymous users, pending alumnos and approved alumnos", async () => {
      const anonymous = browser();
      await anonymous.csrf();
      expect((await anonymous.get("/api/admin/registrations")).status).toBe(401);

      const pending = await applicant(1);
      const pendingBrowser = browser();
      await pendingBrowser.csrf();
      await pendingBrowser.login("2020000001");
      expect((await pendingBrowser.get("/api/admin/registrations")).status).toBe(403);

      await identity.approveAlumno("cli:test", pending.id);
      const res = await pendingBrowser.get("/api/admin/registrations");
      expect(res.status).toBe(403); // active, but not personal_CATT
      expect(res.body.code).toBe("forbidden");

      const target = await applicant(2);
      expect(
        (await pendingBrowser.post(`/api/admin/registrations/${target.id}/approve`)).status,
      ).toBe(403);
      expect((await pendingBrowser.del(`/api/admin/registrations/${target.id}`)).status).toBe(403);
      expect(
        (await prisma.account.findUniqueOrThrow({ where: { userId: target.id } })).status,
      ).toBe("PENDING_REVIEW");
    });
  });

  describe("listing", () => {
    it("shows pending applications oldest first, with what a reviewer needs", async () => {
      await applicant(1);
      await applicant(2);
      const b = await asAdmin();
      const res = await b.get("/api/admin/registrations");
      expect(res.status).toBe(200);
      expect(res.body.items.map((i: { numeroBoleta: string }) => i.numeroBoleta)).toEqual([
        "2020000001",
        "2020000002",
      ]);
      expect(res.body.items[0]).toMatchObject({
        name: "Alumno1",
        lastName: "Pérez",
        email: "a1@example.com",
        phone: "5512345678",
        status: "pending_review",
        denialReason: null,
        reviewedAt: null,
      });
      expect(res.body.nextCursor).toBeNull();
      expect(JSON.stringify(res.body)).not.toMatch(/passwordHash|argon2/);
    });

    it("pages with a cursor", async () => {
      for (const n of [1, 2, 3]) await applicant(n);
      const b = await asAdmin();
      const first = (await b.get("/api/admin/registrations?limit=2")).body;
      expect(first.items).toHaveLength(2);
      expect(first.nextCursor).toBeTruthy();
      const second = (await b.get(`/api/admin/registrations?limit=2&after=${first.nextCursor}`))
        .body;
      expect(second.items.map((i: { numeroBoleta: string }) => i.numeroBoleta)).toEqual([
        "2020000003",
      ]);
      expect(second.nextCursor).toBeNull();
    });

    it("lists denied applications separately, and validates the query", async () => {
      const a = await applicant(1);
      await applicant(2);
      await identity.denyAlumno(adminId, a.id, "Datos incompletos");
      const b = await asAdmin();
      const denied = (await b.get("/api/admin/registrations?status=denied")).body;
      expect(denied.items).toHaveLength(1);
      expect(denied.items[0]).toMatchObject({
        numeroBoleta: "2020000001",
        status: "denied",
        denialReason: "Datos incompletos",
      });
      expect((await b.get("/api/admin/registrations")).body.items).toHaveLength(1);
      expect((await b.get("/api/admin/registrations?status=active")).status).toBe(400);
      expect((await b.get("/api/admin/registrations?limit=0")).status).toBe(400);
      expect((await b.get("/api/admin/registrations?after=nope")).status).toBe(400);
    });
  });

  describe("decisions", () => {
    it("approves: the alumno gets full access, with the reviewer on record", async () => {
      const a = await applicant(1);
      const applicantBrowser = browser();
      await applicantBrowser.csrf();
      await applicantBrowser.login("2020000001");
      expect((await applicantBrowser.get("/api/auth/sessions")).status).toBe(403);

      const b = await asAdmin();
      expect((await b.post(`/api/admin/registrations/${a.id}/approve`)).status).toBe(204);

      expect((await applicantBrowser.get("/api/auth/sessions")).status).toBe(200);
      const account = await prisma.account.findUniqueOrThrow({ where: { userId: a.id } });
      expect(account).toMatchObject({ status: "ACTIVE", reviewedById: adminId });
      const entry = await prisma.auditLog.findFirstOrThrow({
        where: { action: "alumno.approved" },
      });
      expect(entry.actorId).toBe(adminId);
      expect((await b.get("/api/admin/registrations")).body.items).toHaveLength(0);
    });

    it("denies with a reason the applicant can read, with or without a body", async () => {
      const a = await applicant(1);
      const c = await applicant(2);
      const b = await asAdmin();
      expect(
        (
          await b.post(`/api/admin/registrations/${a.id}/deny`, {
            reason: "  Boleta no encontrada ",
          })
        ).status,
      ).toBe(204);
      expect((await b.post(`/api/admin/registrations/${c.id}/deny`)).status).toBe(204);

      const applicantBrowser = browser();
      await applicantBrowser.csrf();
      await applicantBrowser.login("2020000001");
      expect((await applicantBrowser.get("/api/auth/me")).body).toMatchObject({
        status: "denied",
        denialReason: "Boleta no encontrada",
      });
      expect(
        (await prisma.account.findUniqueOrThrow({ where: { userId: c.id } })).denialReason,
      ).toBeNull();
    });

    it("rejects a reason that is too long", async () => {
      const a = await applicant(1);
      const b = await asAdmin();
      const res = await b.post(`/api/admin/registrations/${a.id}/deny`, {
        reason: "x".repeat(501),
      });
      expect(res.status).toBe(400);
    });

    it("refuses to decide twice, and reports unknown or malformed ids", async () => {
      const a = await applicant(1);
      const b = await asAdmin();
      await b.post(`/api/admin/registrations/${a.id}/approve`);
      const again = await b.post(`/api/admin/registrations/${a.id}/approve`);
      expect(again).toMatchObject({ status: 409 });
      expect(again.body.detail).toBe("invalid_transition");
      expect((await b.post(`/api/admin/registrations/${a.id}/deny`)).status).toBe(409);

      const missing = await b.post(
        "/api/admin/registrations/0198f0a2-0000-7000-8000-000000000000/approve",
      );
      expect(missing.status).toBe(404);
      expect((await b.post("/api/admin/registrations/not-a-uuid/approve")).status).toBe(400);
    });

    it("cannot be used to review someone who is not an alumno", async () => {
      const b = await asAdmin();
      expect((await b.post(`/api/admin/registrations/${adminId}/approve`)).body.detail).toBe(
        "wrong_user_type",
      );
    });

    it("lets a denied applicant come back into the queue after re-applying", async () => {
      const a = await applicant(1);
      const b = await asAdmin();
      await b.post(`/api/admin/registrations/${a.id}/deny`, { reason: "No" });
      await identity.reapplyAlumno(a.id, { name: "Corregido" });
      const queue = (await b.get("/api/admin/registrations")).body.items;
      expect(queue).toHaveLength(1);
      expect(queue[0]).toMatchObject({
        name: "Corregido",
        denialReason: null,
        status: "pending_review",
      });
    });
  });

  describe("release", () => {
    it("deletes a never-approved application and frees the boleta", async () => {
      const a = await applicant(1);
      const b = await asAdmin();
      expect((await b.del(`/api/admin/registrations/${a.id}`)).status).toBe(204);
      expect(await prisma.user.count({ where: { type: "ALUMNO" } })).toBe(0);
      await applicant(1); // the real student registers the same boleta
      const entry = await prisma.auditLog.findFirstOrThrow({
        where: { action: "alumno.released" },
      });
      expect(entry.actorId).toBe(adminId);
    });

    it("never deletes an approved account", async () => {
      const a = await applicant(1);
      const b = await asAdmin();
      await b.post(`/api/admin/registrations/${a.id}/approve`);
      const res = await b.del(`/api/admin/registrations/${a.id}`);
      expect(res.status).toBe(409);
      expect(await prisma.user.count({ where: { type: "ALUMNO" } })).toBe(1);
    });
  });
});
