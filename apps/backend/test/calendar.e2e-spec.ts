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
const NO_ID = "0198f0a2-0000-7000-8000-000000000000";

const LIMITS = { maxDirectoresPorProfesor: 5, maxSinodalesPorProfesor: 3 };
const P1 = { year: 2026, term: 1, startsOn: "2026-01-19", endsOn: "2026-06-12", ...LIMITS };
const P2 = { year: 2026, term: 2, startsOn: "2026-08-10", endsOn: "2026-12-04", ...LIMITS };

describe("Academic calendar (e2e)", () => {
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
    await prisma.$executeRaw`TRUNCATE users, periodos, simulated_clock, audit_log, login_throttle, session, altcha_used_challenge RESTART IDENTITY CASCADE`;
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
      put: (url: string, body: object = {}) => agent.put(url).set(CSRF_HEADER, token).send(body),
      del: (url: string) => agent.delete(url).set(CSRF_HEADER, token),
      async login(username: string) {
        const res = await api.post("/api/auth/login", { username, password: PASS });
        token = res.body.csrfToken ?? token;
        return res;
      },
    };
    return api;
  }
  type Browser = ReturnType<typeof browser>;

  async function loggedIn(username: string): Promise<Browser> {
    const b = browser();
    await b.csrf();
    expect((await b.login(username)).status).toBe(200);
    return b;
  }
  const asAdmin = () => loggedIn("rooty");

  /** An alumno with an active account (self-registered, approved). */
  async function alumno() {
    const user = await identity.registerAlumno({
      numeroBoleta: "2020630001",
      name: "Ana",
      lastName: "Alumna",
      email: "ana@example.com",
      phone: "5512345678",
      password: PASS,
    });
    await identity.approveAlumno("cli:test", user.id);
    return loggedIn("2020630001");
  }

  async function create(admin: Browser, input: object = P1) {
    const res = await admin.post("/api/admin/periodos", input);
    expect(res.status).toBe(201);
    return res.body as { id: string };
  }
  const actions = async () => (await prisma.auditLog.findMany()).map((e) => e.action);

  describe("periods", () => {
    it("creates, lists in date order and labels them", async () => {
      const admin = await asAdmin();
      await create(admin, P2);
      const first = await create(admin, P1);

      const created = await admin.get(`/api/periodos/${first.id}`);
      expect(created.body).toMatchObject({ label: "2026/1", startsOn: P1.startsOn, events: [] });

      const list = await admin.get("/api/periodos");
      expect(list.body.items.map((p: { label: string }) => p.label)).toEqual(["2026/1", "2026/2"]);
      expect(await actions()).toContain("periodo.created");
    });

    it("a new period copies the latest period's limits; the first one must set them", async () => {
      const admin = await asAdmin();
      const { maxDirectoresPorProfesor: _a, maxSinodalesPorProfesor: _b, ...bare1 } = P1;
      const first = await admin.post("/api/admin/periodos", bare1);
      expect(first.status).toBe(400);
      expect(first.body.detail).toBe("limits_required");

      await create(admin, { ...P1, maxDirectoresPorProfesor: 4, maxSinodalesPorProfesor: 6 });
      const { maxDirectoresPorProfesor: _c, maxSinodalesPorProfesor: _d, ...bare2 } = P2;
      const copied = await admin.post("/api/admin/periodos", bare2);
      expect(copied.status).toBe(201);
      expect(copied.body).toMatchObject({
        maxDirectoresPorProfesor: 4,
        maxSinodalesPorProfesor: 6,
      });

      const changed = await admin.put(`/api/admin/periodos/${copied.body.id}`, {
        ...bare2,
        maxSinodalesPorProfesor: 2,
      });
      expect(changed.body).toMatchObject({
        maxDirectoresPorProfesor: 4,
        maxSinodalesPorProfesor: 2,
      });
      expect(
        (
          await admin.post("/api/admin/periodos", {
            ...P1,
            year: 2027,
            maxDirectoresPorProfesor: -1,
          })
        ).status,
      ).toBe(400);
    });

    it("rejects bad input and a repeated year/term", async () => {
      const admin = await asAdmin();
      expect((await admin.post("/api/admin/periodos", { ...P1, term: 3 })).status).toBe(400);
      expect(
        (await admin.post("/api/admin/periodos", { ...P1, endsOn: "2026-01-01" })).status,
      ).toBe(400);
      expect((await admin.post("/api/admin/periodos", { ...P1, startsOn: "nope" })).status).toBe(
        400,
      );
      await create(admin);
      const again = await admin.post("/api/admin/periodos", {
        ...P1,
        startsOn: "2027-01-01",
        endsOn: "2027-02-01",
      });
      expect(again.status).toBe(409);
      expect(again.body.detail).toBe("period_taken");
    });

    it("never lets periods overlap, but allows gaps and touching nothing", async () => {
      const admin = await asAdmin();
      await create(admin);
      const overlapping = await admin.post("/api/admin/periodos", {
        year: 2026,
        term: 2,
        startsOn: P1.endsOn, // shares the last day: the end is inclusive
        endsOn: "2026-12-04",
      });
      expect(overlapping.status).toBe(409);
      expect(overlapping.body.detail).toBe("overlap");
      expect(overlapping.body.title).toContain("2026/1");

      // The next day is fine, and so is a gap.
      expect((await admin.post("/api/admin/periodos", P2)).status).toBe(201);
    });

    it("the database itself refuses overlaps (concurrent writers)", async () => {
      const admin = await asAdmin();
      await create(admin);
      await expect(
        prisma.periodo.create({
          data: {
            year: 2030,
            term: 1,
            startsOn: new Date("2026-02-01T00:00:00Z"),
            endsOn: new Date("2026-03-01T00:00:00Z"),
          },
        }),
      ).rejects.toThrow();
    });

    it("two concurrent overlapping creates: exactly one wins", async () => {
      const admin = await asAdmin();
      const [a, b] = await Promise.all([
        admin.post("/api/admin/periodos", P1),
        admin.post("/api/admin/periodos", { ...P2, startsOn: "2026-05-01", endsOn: "2026-09-01" }),
      ]);
      expect([a.status, b.status].sort()).toEqual([201, 409]);
    });

    it("updates dates (not into a neighbour) and audits it", async () => {
      const admin = await asAdmin();
      const p1 = await create(admin, P1);
      await create(admin, P2);

      const ok = await admin.put(`/api/admin/periodos/${p1.id}`, { ...P1, endsOn: "2026-06-30" });
      expect(ok.status).toBe(200);
      expect(ok.body.endsOn).toBe("2026-06-30");

      const clash = await admin.put(`/api/admin/periodos/${p1.id}`, {
        ...P1,
        endsOn: "2026-08-10",
      });
      expect(clash.status).toBe(409);
      expect((await admin.put(`/api/admin/periodos/${NO_ID}`, P1)).status).toBe(404);
      expect(await actions()).toContain("periodo.updated");
    });

    it("deletes a period with its events", async () => {
      const admin = await asAdmin();
      const p = await create(admin);
      await admin.post(`/api/admin/periodos/${p.id}/events`, {
        title: "Inicio",
        startsOn: P1.startsOn,
        endsOn: P1.startsOn,
      });
      expect((await admin.del(`/api/admin/periodos/${p.id}`)).status).toBe(204);
      expect(await prisma.calendarEvent.count()).toBe(0);
      expect((await admin.del(`/api/admin/periodos/${p.id}`)).status).toBe(404);
      expect(await actions()).toContain("periodo.deleted");
    });

    it("only personal_CATT writes; everyone logged in reads; anonymous gets nothing", async () => {
      const admin = await asAdmin();
      const p = await create(admin);
      const student = await alumno();

      expect((await student.post("/api/admin/periodos", P2)).status).toBe(403);
      expect((await student.put(`/api/admin/periodos/${p.id}`, P1)).status).toBe(403);
      expect((await student.del(`/api/admin/periodos/${p.id}`)).status).toBe(403);
      expect((await student.get("/api/periodos")).status).toBe(200);
      expect((await student.get(`/api/periodos/${p.id}`)).status).toBe(200);

      const anon = browser();
      await anon.csrf();
      expect((await anon.get("/api/periodos")).status).toBe(401);
      expect((await anon.get("/api/clock")).status).toBe(401);
    });
  });

  describe("current period and the clock", () => {
    it("derives past/current/future from the simulated day, with the next one in a gap", async () => {
      const admin = await asAdmin();
      await create(admin, P1);
      await create(admin, P2);
      const states = async () =>
        (await admin.get("/api/periodos")).body.items.map((p: { state: string }) => p.state);

      expect((await admin.put("/api/admin/clock", { date: "2026-03-01" })).status).toBe(204);
      expect((await admin.get("/api/periodos/current")).body).toMatchObject({
        today: "2026-03-01",
        current: { label: "2026/1" },
        next: { label: "2026/2" },
      });
      expect(await states()).toEqual(["current", "future"]);

      // Summer break: no current period, the next one is announced.
      await admin.put("/api/admin/clock", { date: "2026-07-01" });
      const gap = await admin.get("/api/periodos/current");
      expect(gap.body).toMatchObject({ current: null, next: { label: "2026/2" } });
      expect(await states()).toEqual(["past", "future"]);

      // Boundaries are inclusive.
      await admin.put("/api/admin/clock", { date: P1.endsOn });
      expect((await admin.get("/api/periodos/current")).body.current.label).toBe("2026/1");
      await admin.put("/api/admin/clock", { date: P2.startsOn });
      expect((await admin.get("/api/periodos/current")).body.current.label).toBe("2026/2");

      // After the last one: nothing current, nothing next.
      await admin.put("/api/admin/clock", { date: "2027-01-01" });
      expect((await admin.get("/api/periodos/current")).body).toMatchObject({
        current: null,
        next: null,
      });
    });

    it("reports and resets the simulated date; everyone sees it; it is audited", async () => {
      const admin = await asAdmin();
      const student = await alumno();

      const real = await student.get("/api/clock");
      expect(real.body).toMatchObject({ simulated: false, demoEnabled: true });
      expect(real.body.today).toMatch(/^\d{4}-\d{2}-\d{2}$/);

      await admin.put("/api/admin/clock", { date: "2026-03-01" });
      expect((await student.get("/api/clock")).body).toMatchObject({
        today: "2026-03-01",
        simulated: true,
      });

      expect((await admin.del("/api/admin/clock")).status).toBe(204);
      expect((await student.get("/api/clock")).body.simulated).toBe(false);
      expect(await actions()).toEqual(expect.arrayContaining(["clock.simulated", "clock.reset"]));
    });

    it("only personal_CATT moves the clock, and only with a valid date", async () => {
      const admin = await asAdmin();
      const student = await alumno();
      expect((await student.put("/api/admin/clock", { date: "2026-03-01" })).status).toBe(403);
      expect((await student.del("/api/admin/clock")).status).toBe(403);
      expect((await admin.put("/api/admin/clock", { date: "2026-02-30" })).status).toBe(400);
      expect((await admin.put("/api/admin/clock", {})).status).toBe(400);
    });

    it("does not touch security timers: sessions survive a jump into the future", async () => {
      const admin = await asAdmin();
      await admin.put("/api/admin/clock", { date: "2035-01-01" });
      expect((await admin.get("/api/auth/me")).status).toBe(200);
    });
  });

  describe("events", () => {
    const EVENT = { title: "Entrega de protocolos", startsOn: "2026-03-02", endsOn: "2026-03-06" };

    it("adds, edits and deletes events inside a period; everyone reads them", async () => {
      const admin = await asAdmin();
      const p = await create(admin);

      const added = await admin.post(`/api/admin/periodos/${p.id}/events`, {
        ...EVENT,
        description: "  Primera etapa ",
      });
      expect(added.status).toBe(201);
      const [event] = added.body.events;
      expect(event).toMatchObject({ ...EVENT, description: "Primera etapa" });

      const edited = await admin.put(`/api/admin/events/${event.id}`, {
        ...EVENT,
        title: "Entrega",
      });
      expect(edited.status).toBe(204);

      const student = await alumno();
      const read = await student.get(`/api/periodos/${p.id}`);
      expect(read.body.events).toHaveLength(1);
      expect(read.body.events[0].title).toBe("Entrega");

      expect((await admin.del(`/api/admin/events/${event.id}`)).status).toBe(204);
      expect((await admin.del(`/api/admin/events/${event.id}`)).status).toBe(404);
      expect((await admin.put(`/api/admin/events/${NO_ID}`, EVENT)).status).toBe(404);
      expect(await actions()).toEqual(
        expect.arrayContaining([
          "calendar_event.created",
          "calendar_event.updated",
          "calendar_event.deleted",
        ]),
      );
    });

    it("kinds: informational by default, one registration window per period, any holidays", async () => {
      const admin = await asAdmin();
      const p = await create(admin);
      const add = (body: object) => admin.post(`/api/admin/periodos/${p.id}/events`, body);

      expect((await add(EVENT)).body.events[0].kind).toBe("informational");
      expect((await add({ ...EVENT, kind: "holiday" })).status).toBe(201);
      expect((await add({ ...EVENT, kind: "holiday" })).status).toBe(201);
      expect((await add({ ...EVENT, kind: "weekend" })).status).toBe(400);

      const window = await add({ ...EVENT, kind: "registration" });
      expect(window.status).toBe(201);
      const second = await add({ ...EVENT, kind: "registration" });
      expect(second.status).toBe(409);
      expect(second.body.detail).toBe("registration_exists");

      // Turning another event into a second window is refused too; the window itself can be edited.
      const other = window.body.events.find((e: { kind: string }) => e.kind === "informational");
      const clash = await admin.put(`/api/admin/events/${other.id}`, {
        ...EVENT,
        kind: "registration",
      });
      expect(clash.status).toBe(409);
      const win = window.body.events.find((e: { kind: string }) => e.kind === "registration");
      expect(
        (await admin.put(`/api/admin/events/${win.id}`, { ...EVENT, kind: "registration" })).status,
      ).toBe(204);
    });

    it("keeps events inside their period", async () => {
      const admin = await asAdmin();
      const p = await create(admin);
      const out = await admin.post(`/api/admin/periodos/${p.id}/events`, {
        ...EVENT,
        endsOn: "2026-06-13",
      });
      expect(out.status).toBe(400);
      expect(out.body.detail).toBe("event_outside_period");
      expect((await admin.post(`/api/admin/periodos/${NO_ID}/events`, EVENT)).status).toBe(404);
      expect(
        (await admin.post(`/api/admin/periodos/${p.id}/events`, { ...EVENT, title: " " })).status,
      ).toBe(400);
    });

    it("a period cannot shrink past its events", async () => {
      const admin = await asAdmin();
      const p = await create(admin);
      await admin.post(`/api/admin/periodos/${p.id}/events`, EVENT);

      const shrink = await admin.put(`/api/admin/periodos/${p.id}`, {
        ...P1,
        endsOn: "2026-03-03",
      });
      expect(shrink.status).toBe(409);
      expect(shrink.body.detail).toBe("events_outside_period");
      expect(
        (await admin.put(`/api/admin/periodos/${p.id}`, { ...P1, endsOn: "2026-03-06" })).status,
      ).toBe(200);
    });

    it("students cannot write events", async () => {
      const admin = await asAdmin();
      const p = await create(admin);
      const student = await alumno();
      expect((await student.post(`/api/admin/periodos/${p.id}/events`, EVENT)).status).toBe(403);
    });
  });
});
