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

const PASS = "a long enough passphrase";

describe("Auth (e2e)", () => {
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

  /** A browser: keeps cookies and the current CSRF token between calls. */
  function browser(ip = "10.0.0.1") {
    const agent = request.agent(app.getHttpServer());
    let token: string | undefined;
    const withToken = (r: request.Test) => {
      r.set("x-forwarded-for", ip);
      return token ? r.set(CSRF_HEADER, token) : r;
    };
    const api = {
      agent,
      get token() {
        return token;
      },
      async csrf() {
        token = (await agent.get("/api/csrf")).body.token;
      },
      get: (url: string) => withToken(agent.get(url)),
      post: (url: string, body?: object) => withToken(agent.post(url).send(body ?? {})),
      del: (url: string) => withToken(agent.delete(url)),
      async logout() {
        const res = await api.post("/api/auth/logout");
        token = res.body.csrfToken;
        return res;
      },
      async login(username: string, password = PASS, extra: object = {}) {
        const res = await api.post("/api/auth/login", { username, password, ...extra });
        if (res.status === 200) token = res.body.csrfToken;
        return res;
      },
    };
    return api;
  }

  const admin = (username = "rooty") =>
    identity.createPersonalCatt("cli:test", {
      name: "Root",
      lastName: "Admin",
      username,
      password: PASS,
    });

  /** Solves a challenge like the widget would, returning the base64 payload. */
  async function solveCaptcha(b: ReturnType<typeof browser>) {
    const challenge = (await b.get("/api/auth/altcha")).body;
    const solution = await solveChallenge({ challenge, deriveKey });
    return Buffer.from(JSON.stringify({ challenge, solution })).toString("base64");
  }

  const cookieOf = (res: request.Response, name: string) =>
    (res.headers["set-cookie"] as unknown as string[] | undefined)?.find((c) => c.startsWith(name));

  describe("default deny", () => {
    it("rejects anonymous calls to private routes and allows the public ones", async () => {
      const b = browser();
      expect((await b.get("/api/auth/me")).status).toBe(401);
      expect((await b.get("/api/auth/sessions")).status).toBe(401);
      expect((await b.get("/api/hello")).status).toBe(200);
      expect((await b.get("/api/health/live")).status).toBe(200);
    });
  });

  describe("login", () => {
    it("logs in, rotates the session and returns a fresh csrf token", async () => {
      await admin();
      const b = browser();
      await b.csrf();
      const anonymousToken = b.token;

      const res = await b.login("RootY");
      expect(res.status).toBe(200);
      expect(res.body.user).toMatchObject({
        username: "rooty",
        type: "personal_catt",
        status: "active",
        mustChangePassword: false,
      });
      expect(res.body.csrfToken).not.toBe(anonymousToken);
      expect(JSON.stringify(res.body)).not.toContain("passwordHash");

      const cookie = cookieOf(res, "catt.sid")!;
      expect(cookie).toMatch(/HttpOnly/i);
      expect(cookie).toMatch(/SameSite=Strict/i);

      const me = await b.get("/api/auth/me");
      expect(me.status).toBe(200);
      expect(me.body.username).toBe("rooty");
    });

    it("binds the csrf token to the session: the pre-login token no longer works", async () => {
      await admin();
      const b = browser();
      await b.csrf();
      const stale = b.token!;
      await b.login("rooty");
      const res = await b.agent
        .post("/api/auth/change-password")
        .set(CSRF_HEADER, stale)
        .send({ currentPassword: PASS, newPassword: "another long passphrase" });
      expect(res.status).toBe(403);
      expect(res.body.code).toBe("csrf_invalid");
    });

    it("does not reuse the session id across logins (fixation)", async () => {
      await admin();
      const a = browser();
      await a.csrf();
      const first = cookieOf(await a.login("rooty"), "catt.sid")!.split(";")[0];
      const second = cookieOf(await a.login("rooty"), "catt.sid")!.split(";")[0];
      expect(first).not.toBe(second);
    });

    it("answers identically for an unknown user and a wrong password", async () => {
      await admin();
      const b = browser();
      await b.csrf();
      const wrong = await b.login("rooty", "wrong password!!");
      const unknown = await b.login("nobody", "wrong password!!");
      expect(wrong.status).toBe(401);
      expect(unknown.status).toBe(401);
      expect(wrong.body).toMatchObject({ code: "invalid_credentials" });
      expect({ ...unknown.body, requestId: 0 }).toEqual({ ...wrong.body, requestId: 0 });
    });

    it("sets a 30-minute cookie, or 7 days with remember-me", async () => {
      await identity.createProfesor("x", { name: "Luis", lastName: "Gómez" });
      const profesor = await prisma.user.findFirstOrThrow({ where: { type: "PROFESOR" } });
      const hash = await app.get(IdentityService)["passwords"].hash(PASS);
      await prisma.account.create({
        data: {
          username: "luis",
          userId: profesor.id,
          status: "ACTIVE",
          credential: { create: { passwordHash: hash } },
        },
      });
      // express-session sends Expires (not Max-Age): seconds from now, rounded to the minute.
      const maxAge = (res: request.Response) =>
        Math.round(
          (Date.parse(/Expires=([^;]+)/i.exec(cookieOf(res, "catt.sid")!)![1]!) - Date.now()) /
            60_000,
        ) * 60;

      const short = browser();
      await short.csrf();
      expect(maxAge(await short.login("luis"))).toBe(30 * 60);

      const long = browser();
      await long.csrf();
      expect(maxAge(await long.login("luis", PASS, { remember: true }))).toBe(7 * 24 * 3600);
    });

    it("ignores remember-me for personal_CATT", async () => {
      await admin();
      const b = browser();
      await b.csrf();
      const res = await b.login("rooty", PASS, { remember: true });
      const expires = Date.parse(/Expires=([^;]+)/i.exec(cookieOf(res, "catt.sid")!)![1]!);
      expect(Math.round((expires - Date.now()) / 60_000)).toBe(30);
    });

    it("audits successful logins", async () => {
      await admin();
      const b = browser();
      await b.csrf();
      await b.login("rooty");
      expect(await prisma.auditLog.count({ where: { action: "auth.login" } })).toBe(1);
    });
  });

  describe("captcha and lockout", () => {
    it("requires a captcha after the first failure, then accepts a solved one once", async () => {
      await admin();
      const b = browser();
      await b.csrf();
      expect((await b.login("rooty", "bad password 1")).body.code).toBe("invalid_credentials");

      const needs = await b.login("rooty");
      expect(needs.status).toBe(400);
      expect(needs.body.code).toBe("captcha_required");

      const payload = await solveCaptcha(b);
      const ok = await b.login("rooty", PASS, { altcha: payload });
      expect(ok.status).toBe(200);

      // The same solution cannot be replayed (the username counter was cleared by the success,
      // so make it demand a captcha again first).
      await b.logout();
      await b.login("rooty", "bad password 2");
      const replay = await b.login("rooty", PASS, { altcha: payload });
      expect(replay.body.code).toBe("captcha_required");
    });

    it("rejects tampered or garbage captcha payloads", async () => {
      await admin();
      const b = browser();
      await b.csrf();
      await b.login("rooty", "bad password 1");
      expect((await b.login("rooty", PASS, { altcha: "not-base64-json" })).body.code).toBe(
        "captcha_required",
      );
      const payload = JSON.parse(Buffer.from(await solveCaptcha(b), "base64").toString());
      const key: string = payload.solution.derivedKey;
      payload.solution.derivedKey = (key[0] === "0" ? "1" : "0") + key.slice(1);
      const tampered = Buffer.from(JSON.stringify(payload)).toString("base64");
      const res = await b.login("rooty", PASS, { altcha: tampered });
      expect(res.body.code).toBe("captcha_required");
    });

    it("locks after 5 failures, even for the right password, without revealing anything", async () => {
      await admin();
      const b = browser();
      await b.csrf();
      for (let i = 0; i < 5; i++) {
        const payload = i === 0 ? undefined : await solveCaptcha(b);
        const res = await b.login("rooty", `bad password ${i}`, { altcha: payload });
        expect(res.body.code).toBe("invalid_credentials");
      }
      const locked = await b.login("rooty", PASS, { altcha: await solveCaptcha(b) });
      expect(locked.status).toBe(429);
      expect(locked.body.code).toBe("account_locked");
      expect(locked.body.retryAfterSeconds).toBeGreaterThan(0);
      expect(locked.headers["retry-after"]).toBeDefined();

      // An unknown username is locked exactly the same way.
      let last;
      for (let i = 0; i < 6; i++) {
        last = await b.login("ghost", "whatever password", {
          altcha: i === 0 ? undefined : await solveCaptcha(b),
        });
      }
      expect(last!.body.code).toBe("account_locked");
    });

    it("lets a personal_CATT clear the lock via the service, and the user can log in again", async () => {
      const user = await admin();
      const b = browser();
      await b.csrf();
      for (let i = 0; i < 5; i++) {
        await b.login("rooty", `bad password ${i}`, {
          altcha: i === 0 ? undefined : await solveCaptcha(b),
        });
      }
      await identity.unlock("cli:test", user.id);
      const res = await b.login("rooty", PASS);
      expect(res.status).toBe(200);
    });

    it("never blocks by IP alone: a failing address only gets a captcha", async () => {
      await admin();
      await admin("second");
      const noisy = browser("10.9.9.9");
      await noisy.csrf();
      for (let i = 0; i < 12; i++) await noisy.login(`ghost${i}`, "whatever password");
      // A different user from the same address is not locked, only asked for a captcha.
      const res = await noisy.login("second");
      expect(res.body.code).toBe("captcha_required");
      const ok = await noisy.login("second", PASS, { altcha: await solveCaptcha(noisy) });
      expect(ok.status).toBe(200);
    });
  });

  describe("account status", () => {
    const registerAlumno = () =>
      identity.registerAlumno({
        numeroBoleta: "2020000001",
        name: "Ana",
        lastName: "Pérez",
        email: "ana@example.com",
        phone: "5512345678",
        password: PASS,
      });

    it("lets a pending alumno in, but only to see their status", async () => {
      await registerAlumno();
      const b = browser();
      await b.csrf();
      const res = await b.login("2020000001");
      expect(res.status).toBe(200);
      expect(res.body.user).toMatchObject({ type: "alumno", status: "pending_review" });

      expect((await b.get("/api/auth/me")).body.status).toBe("pending_review");
      const blocked = await b.get("/api/auth/sessions");
      expect(blocked.status).toBe(403);
      expect(blocked.body).toMatchObject({ code: "forbidden", detail: "pending_review" });
    });

    it("shows the denial reason, and approval applies without logging in again", async () => {
      const user = await registerAlumno();
      const b = browser();
      await b.csrf();
      await b.login("2020000001");
      await identity.denyAlumno("cli:test", user.id, "Boleta no encontrada");
      const denied = await b.get("/api/auth/me");
      expect(denied.body).toMatchObject({ status: "denied", denialReason: "Boleta no encontrada" });

      await identity.reapplyAlumno(user.id);
      await identity.approveAlumno("cli:test", user.id);
      expect((await b.get("/api/auth/sessions")).status).toBe(200);
    });

    it("refuses disabled accounts only after a correct password, and kills open sessions", async () => {
      const user = await admin();
      await admin("second");
      const open = browser();
      await open.csrf();
      await open.login("rooty");

      await identity.disable("cli:test", user.id);
      expect((await open.get("/api/auth/me")).status).toBe(401);

      const b = browser();
      await b.csrf();
      expect((await b.login("rooty", "wrong password!!")).body.code).toBe("invalid_credentials");
      const res = await b.login("rooty", PASS, { altcha: await solveCaptcha(b) });
      expect(res.status).toBe(403);
      expect(res.body.code).toBe("account_disabled");
    });
  });

  describe("logout", () => {
    it("destroys the session and returns an anonymous token", async () => {
      await admin();
      const b = browser();
      await b.csrf();
      await b.login("rooty");
      const res = await b.post("/api/auth/logout");
      expect(res.status).toBe(200);
      expect(await prisma.session.count()).toBe(0);
      expect((await b.get("/api/auth/me")).status).toBe(401);
    });

    it("is harmless without a session", async () => {
      const b = browser();
      await b.csrf();
      expect((await b.post("/api/auth/logout")).status).toBe(200);
    });
  });

  describe("session lifetime", () => {
    it("expires a session past its absolute lifetime", async () => {
      await admin();
      const b = browser();
      await b.csrf();
      await b.login("rooty");
      await prisma.$executeRaw`UPDATE session SET sess = jsonb_set(sess::jsonb, '{authenticatedAt}', to_jsonb(${Date.now() - 9 * 3600_000}::bigint))::json`;
      expect((await b.get("/api/auth/me")).status).toBe(401);
    });
  });

  describe("sessions", () => {
    it("lists own sessions, revokes another one, and rejects foreign ids", async () => {
      await admin();
      await admin("second");
      const phone = browser("10.0.0.2");
      await phone.csrf();
      await phone.login("rooty");
      const laptop = browser("10.0.0.3");
      await laptop.csrf();
      await laptop.login("rooty");
      const other = browser();
      await other.csrf();
      await other.login("second");

      const list = (await laptop.get("/api/auth/sessions")).body;
      expect(list).toHaveLength(2);
      expect(list.filter((s: { current: boolean }) => s.current)).toHaveLength(1);
      expect(JSON.stringify(list)).not.toMatch(/catt\.sid|s%3A/);

      const foreign = (await other.get("/api/auth/sessions")).body[0].id;
      expect((await laptop.del(`/api/auth/sessions/${foreign}`)).status).toBe(404);

      const target = list.find((s: { current: boolean }) => !s.current).id;
      expect((await laptop.del(`/api/auth/sessions/${target}`)).status).toBe(204);
      expect((await phone.get("/api/auth/me")).status).toBe(401);
      expect((await laptop.get("/api/auth/me")).status).toBe(200);
    });
  });

  describe("changing credentials", () => {
    it("changes the password, keeps this session, ends the others", async () => {
      await admin();
      const a = browser();
      await a.csrf();
      await a.login("rooty");
      const b = browser();
      await b.csrf();
      await b.login("rooty");

      const bad = await a.post("/api/auth/change-password", {
        currentPassword: "wrong password!!",
        newPassword: "another long passphrase",
      });
      expect(bad.status).toBe(403);

      const ok = await a.post("/api/auth/change-password", {
        currentPassword: PASS,
        newPassword: "another long passphrase",
      });
      expect(ok.status).toBe(204);
      expect((await a.get("/api/auth/me")).status).toBe(200);
      expect((await b.get("/api/auth/me")).status).toBe(401);

      const c = browser();
      await c.csrf();
      expect((await c.login("rooty", "another long passphrase")).status).toBe(200);
    });

    it("applies the password rules", async () => {
      await admin();
      const a = browser();
      await a.csrf();
      await a.login("rooty");
      const res = await a.post("/api/auth/change-password", {
        currentPassword: PASS,
        newPassword: "contains-rooty-inside",
      });
      expect(res.status).toBe(400);
    });

    it("forces a password change when required, and nothing else works until then", async () => {
      const user = await admin();
      await prisma.credential.updateMany({
        where: { account: { userId: user.id } },
        data: { mustChangePassword: true },
      });
      const b = browser();
      await b.csrf();
      const login = await b.login("rooty");
      expect(login.body.user.mustChangePassword).toBe(true);
      const blocked = await b.get("/api/auth/sessions");
      expect(blocked.body).toMatchObject({ code: "forbidden", detail: "must_change_password" });

      await b.post("/api/auth/change-password", {
        currentPassword: PASS,
        newPassword: "another long passphrase",
      });
      expect((await b.get("/api/auth/sessions")).status).toBe(200);
    });

    it("renames a user, rejects taken and boleta-like names, and never renames alumnos", async () => {
      await admin();
      await admin("taken");
      const b = browser();
      await b.csrf();
      await b.login("rooty");

      const rename = (username: string) =>
        b.post("/api/auth/change-username", { username, currentPassword: PASS });
      expect((await rename("taken")).status).toBe(409);
      expect((await rename("2020000001")).status).toBe(400);
      expect((await rename("New.Name")).status).toBe(204);
      expect((await b.get("/api/auth/me")).body.username).toBe("new.name");

      await identity.registerAlumno({
        numeroBoleta: "2020000002",
        name: "Ana",
        lastName: "Pérez",
        email: "a2@example.com",
        phone: "5512345678",
        password: PASS,
      });
      const alumno = await prisma.account.findUniqueOrThrow({ where: { username: "2020000002" } });
      await identity.approveAlumno("cli:test", alumno.userId);
      const a = browser();
      await a.csrf();
      await a.login("2020000002");
      const res = await a.post("/api/auth/change-username", {
        username: "ana.perez",
        currentPassword: PASS,
      });
      expect(res.status).toBe(403);
    });
  });
});
