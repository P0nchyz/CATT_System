import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import type { App } from "supertest/types";
import { CSRF_HEADER } from "@CATT_System/contracts";
import { AppModule } from "../src/app.module.js";
import { configureApp } from "../src/app.setup.js";
import { IdentityService } from "../src/domain/identity/index.js";
import { PrismaService } from "../src/prisma/prisma.service.js";

const PASS = "purple turtle sandwich";
const NEW_PASS = "orange giraffe bicycle";

describe("Invitations and reset links (e2e)", () => {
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
    await prisma.$executeRaw`TRUNCATE users, academias, audit_log, login_throttle, session, altcha_used_challenge RESTART IDENTITY CASCADE`;
    await identity.createPersonalCatt("cli:test", {
      name: "Root",
      lastName: "Admin",
      username: "rooty",
      password: PASS,
    });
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
      async login(username: string, password = PASS) {
        const res = await api.post("/api/auth/login", { username, password });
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
  async function anonymous() {
    const b = browser();
    await b.csrf();
    return b;
  }

  /** Admin creates a profesor; returns the token and user id. */
  async function invitedProfesor(admin: Awaited<ReturnType<typeof asAdmin>>, name = "Luis") {
    const res = await admin.post("/api/admin/profesores", { name, lastName: "Gómez" });
    expect(res.status).toBe(201);
    return { token: res.body.token as string, userId: res.body.userId as string, body: res.body };
  }

  const accept = (b: Awaited<ReturnType<typeof anonymous>>, token: string, extra: object = {}) =>
    b.post("/api/invitations/accept", { token, password: NEW_PASS, ...extra });

  describe("creating a profesor", () => {
    it("returns a one-time link and stores only its hash", async () => {
      const admin = await asAdmin();
      const academia = await prisma.academia.create({ data: { nombre: "Sistemas" } });
      const res = await admin.post("/api/admin/profesores", {
        name: "Luis",
        lastName: "Gómez",
        academiaIds: [academia.id, academia.id],
      });
      expect(res.status).toBe(201);
      expect(res.body.link).toBe(`/invitation#${res.body.token}`);
      expect(res.body.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(Date.parse(res.body.expiresAt) - Date.now()).toBeGreaterThan(6.9 * 24 * 3600_000);

      const stored = await prisma.invitation.findMany();
      expect(stored).toHaveLength(1);
      expect(JSON.stringify(stored)).not.toContain(res.body.token);
      expect(
        JSON.stringify((await prisma.auditLog.findMany()).map((e) => e.metadata)),
      ).not.toContain(res.body.token);
      expect(await prisma.account.count({ where: { user: { type: "PROFESOR" } } })).toBe(0);
      expect(
        (await prisma.profesor.findFirstOrThrow({ include: { academias: true } })).academias,
      ).toHaveLength(1);
    });

    it("rejects unknown academias and bad names without leaving anything behind", async () => {
      const admin = await asAdmin();
      const res = await admin.post("/api/admin/profesores", {
        name: "Luis",
        lastName: "Gómez",
        academiaIds: ["0198f0a2-0000-7000-8000-000000000000"],
      });
      expect(res.status).toBe(400);
      expect((await admin.post("/api/admin/profesores", { name: "" })).status).toBe(400);
      expect(await prisma.user.count({ where: { type: "PROFESOR" } })).toBe(0);
    });

    it("is closed to everyone but personal_CATT", async () => {
      const anon = await anonymous();
      expect((await anon.post("/api/admin/profesores", { name: "A", lastName: "B" })).status).toBe(
        401,
      );

      const alumno = await identity.registerAlumno({
        numeroBoleta: "2020000001",
        name: "Ana",
        lastName: "Pérez",
        email: "a@example.com",
        phone: "5512345678",
        password: PASS,
      });
      await identity.approveAlumno("cli:test", alumno.id);
      const b = await anonymous();
      await b.login("2020000001");
      expect((await b.post("/api/admin/profesores", { name: "A", lastName: "B" })).status).toBe(
        403,
      );
      expect((await b.post(`/api/admin/users/${alumno.id}/password-reset`)).status).toBe(403);
      expect((await b.get("/api/admin/profesores")).status).toBe(403);
    });
  });

  describe("accepting an invitation", () => {
    it("creates an active account; the profesor can then log in", async () => {
      const admin = await asAdmin();
      const { token, userId } = await invitedProfesor(admin);

      const info = (await (await anonymous()).post("/api/invitations/inspect", { token })).body;
      expect(info).toMatchObject({
        purpose: "invite",
        name: "Luis",
        lastName: "Gómez",
        username: null,
      });

      const res = await accept(await anonymous(), token, { username: "Luis.Gomez" });
      expect(res.status).toBe(204);

      const account = await prisma.account.findUniqueOrThrow({ where: { userId } });
      expect(account).toMatchObject({ username: "luis.gomez", status: "ACTIVE" });

      const b = await anonymous();
      const login = await b.login("luis.gomez", NEW_PASS);
      expect(login.status).toBe(200);
      expect(login.body.user).toMatchObject({ type: "profesor", status: "active" });
      expect(await prisma.auditLog.count({ where: { action: "invitation.accepted" } })).toBe(1);
    });

    it("works only once", async () => {
      const admin = await asAdmin();
      const { token } = await invitedProfesor(admin);
      expect((await accept(await anonymous(), token, { username: "luis.gomez" })).status).toBe(204);
      const again = await accept(await anonymous(), token, { username: "other.name" });
      expect(again.status).toBe(404);
      expect((await (await anonymous()).post("/api/invitations/inspect", { token })).status).toBe(
        404,
      );
    });

    it("lets only one of two simultaneous submissions win", async () => {
      const admin = await asAdmin();
      const { token } = await invitedProfesor(admin);
      const [a, b] = [await anonymous(), await anonymous()];
      const results = await Promise.all([
        accept(a, token, { username: "first.try" }),
        accept(b, token, { username: "second.try" }),
      ]);
      expect(results.map((r) => r.status).sort()).toEqual([204, 404]);
      expect(await prisma.account.count({ where: { user: { type: "PROFESOR" } } })).toBe(1);
    });

    it("keeps the link usable after a mistake (taken, invalid or reserved username, weak password)", async () => {
      const admin = await asAdmin();
      const { token } = await invitedProfesor(admin);
      const anon = await anonymous();

      const taken = await accept(anon, token, { username: "ROOTY" });
      expect(taken).toMatchObject({ status: 409 });
      expect(taken.body.detail).toBe("username_taken");
      expect((await accept(anon, token, { username: "2020000001" })).status).toBe(400);
      expect((await accept(anon, token, { username: "admin" })).status).toBe(400);
      expect((await accept(anon, token)).status).toBe(400); // username missing
      expect(
        (await accept(anon, token, { username: "luis.gomez", password: "short" })).status,
      ).toBe(400);
      expect(
        (await accept(anon, token, { username: "luis.gomez", password: "luis gomez forever" }))
          .status,
      ).toBe(400);
      expect(await prisma.account.count({ where: { user: { type: "PROFESOR" } } })).toBe(0);

      expect((await accept(anon, token, { username: "luis.gomez" })).status).toBe(204);
    });

    it("does not log anyone in", async () => {
      const admin = await asAdmin();
      const { token } = await invitedProfesor(admin);
      const anon = await anonymous();
      await accept(anon, token, { username: "luis.gomez" });
      expect((await anon.get("/api/auth/me")).status).toBe(401);
    });
  });

  describe("link validity", () => {
    const inspect = async (token: string) =>
      (await anonymous()).post("/api/invitations/inspect", { token });

    it("treats unknown, malformed, expired and revoked links alike", async () => {
      const admin = await asAdmin();
      const expired = await invitedProfesor(admin, "Ana");
      await prisma.invitation.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
      const revoked = await invitedProfesor(admin, "Beto");
      await admin.del(`/api/admin/users/${revoked.userId}/invitations`);

      const bodies = [];
      for (const token of [expired.token, revoked.token, "x".repeat(43), "short"]) {
        const res = await inspect(token);
        expect([400, 404]).toContain(res.status);
        if (res.status === 404) bodies.push({ ...res.body, requestId: 0 });
      }
      expect(new Set(bodies.map((b) => JSON.stringify(b))).size).toBe(1);
      expect((await accept(await anonymous(), expired.token, { username: "ana.x" })).status).toBe(
        404,
      );
    });

    it("a new link replaces the previous one", async () => {
      const admin = await asAdmin();
      const first = await invitedProfesor(admin);
      const second = await admin.post(`/api/admin/users/${first.userId}/invitation`);
      expect(second.status).toBe(201);
      expect(second.body.token).not.toBe(first.token);

      expect((await inspect(first.token)).status).toBe(404);
      expect((await inspect(second.body.token)).status).toBe(200);
      expect(await prisma.invitation.count({ where: { revokedAt: null, usedAt: null } })).toBe(1);
    });

    it("refuses invites for people who already have an account or are not profesores", async () => {
      const admin = await asAdmin();
      const { token, userId } = await invitedProfesor(admin);
      await accept(await anonymous(), token, { username: "luis.gomez" });
      expect((await admin.post(`/api/admin/users/${userId}/invitation`)).status).toBe(409);

      const adminUser = await prisma.user.findFirstOrThrow({ where: { type: "PERSONAL_CATT" } });
      const res = await admin.post(`/api/admin/users/${adminUser.id}/invitation`);
      expect(res.status).toBe(403);
      expect((await admin.post("/api/admin/users/not-a-uuid/invitation")).status).toBe(400);
      expect(
        (await admin.post("/api/admin/users/0198f0a2-0000-7000-8000-000000000000/invitation"))
          .status,
      ).toBe(404);
    });
  });

  describe("password reset links", () => {
    async function activeProfesor(admin: Awaited<ReturnType<typeof asAdmin>>) {
      const { token, userId } = await invitedProfesor(admin);
      await accept(await anonymous(), token, { username: "luis.gomez", password: PASS });
      return userId;
    }

    it("lets a profesor pick a new password: old one dies, sessions end, lockout clears", async () => {
      const admin = await asAdmin();
      const userId = await activeProfesor(admin);
      const open = await anonymous();
      await open.login("luis.gomez");
      expect((await open.get("/api/auth/me")).status).toBe(200);
      await prisma.loginThrottle.create({
        data: {
          subjectType: "USERNAME",
          subject: "luis.gomez",
          failures: 6,
          lockedUntil: new Date(Date.now() + 60_000),
        },
      });

      const issued = await admin.post(`/api/admin/users/${userId}/password-reset`);
      expect(issued.status).toBe(201);
      const info = (
        await (await anonymous()).post("/api/invitations/inspect", { token: issued.body.token })
      ).body;
      expect(info).toMatchObject({ purpose: "password_reset", username: "luis.gomez" });

      // the username field is ignored for resets
      expect(
        (await accept(await anonymous(), issued.body.token, { username: "hijack" })).status,
      ).toBe(204);

      expect((await open.get("/api/auth/me")).status).toBe(401);
      const b = await anonymous();
      expect((await b.login("luis.gomez", NEW_PASS)).status).toBe(200);
      const old = await anonymous();
      expect((await old.login("luis.gomez", PASS)).status).toBe(401);
      expect(await prisma.account.count({ where: { username: "hijack" } })).toBe(0);
      expect(await prisma.auditLog.count({ where: { action: "password.reset_by_link" } })).toBe(1);
    });

    it("works for alumnos, even before they are approved", async () => {
      const alumno = await identity.registerAlumno({
        numeroBoleta: "2020000001",
        name: "Ana",
        lastName: "Pérez",
        email: "a@example.com",
        phone: "5512345678",
        password: PASS,
      });
      const admin = await asAdmin();
      const issued = await admin.post(`/api/admin/users/${alumno.id}/password-reset`);
      expect(issued.status).toBe(201);
      expect((await accept(await anonymous(), issued.body.token)).status).toBe(204);
      const b = await anonymous();
      const login = await b.login("2020000001", NEW_PASS);
      expect(login.body.user.status).toBe("pending_review");
    });

    it("is not available for personal_CATT or for people without an account", async () => {
      const admin = await asAdmin();
      const adminUser = await prisma.user.findFirstOrThrow({ where: { type: "PERSONAL_CATT" } });
      expect((await admin.post(`/api/admin/users/${adminUser.id}/password-reset`)).status).toBe(
        403,
      );
      const { userId } = await invitedProfesor(admin);
      expect((await admin.post(`/api/admin/users/${userId}/password-reset`)).status).toBe(409);
    });

    it("enforces the password rules and leaves the link usable", async () => {
      const admin = await asAdmin();
      const userId = await activeProfesor(admin);
      const issued = (await admin.post(`/api/admin/users/${userId}/password-reset`)).body;
      const anon = await anonymous();
      expect((await accept(anon, issued.token, { password: "luis.gomez!!!!" })).status).toBe(400);
      expect((await accept(anon, issued.token, { password: "short" })).status).toBe(400);
      expect((await accept(anon, issued.token)).status).toBe(204);
    });
  });

  describe("listing profesores", () => {
    it("shows who still has to accept, and pages", async () => {
      const admin = await asAdmin();
      const first = await invitedProfesor(admin, "Ana");
      await invitedProfesor(admin, "Beto");
      await accept(await anonymous(), first.token, { username: "ana.g" });

      const page = (await admin.get("/api/admin/profesores?limit=1")).body;
      expect(page.items).toHaveLength(1);
      expect(page.items[0]).toMatchObject({ name: "Ana", status: "active", username: "ana.g" });
      const next = (await admin.get(`/api/admin/profesores?limit=1&after=${page.nextCursor}`)).body;
      expect(next.items[0]).toMatchObject({ name: "Beto", status: "invited", username: null });
      expect(next.nextCursor).toBeNull();
    });
  });

  describe("revoking", () => {
    it("withdraws every open link and audits it", async () => {
      const admin = await asAdmin();
      const { token, userId } = await invitedProfesor(admin);
      expect((await admin.del(`/api/admin/users/${userId}/invitations`)).status).toBe(204);
      expect((await accept(await anonymous(), token, { username: "luis.gomez" })).status).toBe(404);
      expect(await prisma.auditLog.count({ where: { action: "invitation.revoked" } })).toBe(1);
      // nothing open: still fine, nothing audited again
      expect((await admin.del(`/api/admin/users/${userId}/invitations`)).status).toBe(204);
      expect(await prisma.auditLog.count({ where: { action: "invitation.revoked" } })).toBe(1);
    });
  });
});
