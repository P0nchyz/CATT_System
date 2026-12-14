import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { WebSocket } from "ws";
import request from "supertest";
import type { App } from "supertest/types";
import { CSRF_HEADER, SOCKET_PATH } from "@CATT_System/contracts";
import { DomainEvents } from "../src/shared/events/index.js";
import { NotificationRegistry, NotificationService } from "../src/domain/notification/index.js";
import { AppModule } from "../src/app.module.js";
import { configureApp } from "../src/app.setup.js";
import { IdentityService } from "../src/domain/identity/index.js";
import { PrismaService } from "../src/prisma/prisma.service.js";

const PASS = "purple turtle sandwich";

describe("Notifications (e2e)", () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let identity: IdentityService;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.listen(0);
    prisma = app.get(PrismaService);
    identity = app.get(IdentityService);
  });
  afterAll(async () => {
    await app.close();
  });
  beforeEach(async () => {
    // Handlers of the previous test may still be writing notifications.
    await app.get(DomainEvents).idle();
    await prisma.$executeRaw`TRUNCATE users, archivos, conversations, periodos, simulated_clock, audit_log, login_throttle, session, altcha_used_challenge RESTART IDENTITY CASCADE`;
    await identity.createPersonalCatt("cli:test", {
      name: "Root",
      lastName: "Admin",
      username: "rooty",
      password: PASS,
    });
  });

  async function loggedIn(username: string) {
    const agent = request.agent(app.getHttpServer());
    let token = (await agent.get("/api/csrf")).body.token as string;
    const login = await agent
      .post("/api/auth/login")
      .set(CSRF_HEADER, token)
      .send({ username, password: PASS });
    expect(login.status).toBe(200);
    token = login.body.csrfToken ?? token;
    const cookie = ((login.headers["set-cookie"] ?? []) as string[])
      .map((c) => c.split(";")[0])
      .join("; ");
    return {
      cookie,
      get: (url: string) => agent.get(url).set(CSRF_HEADER, token),
      post: (url: string, body: object = {}) => agent.post(url).set(CSRF_HEADER, token).send(body),
      put: (url: string, body: object = {}) => agent.put(url).set(CSRF_HEADER, token).send(body),
      delete: (url: string) => agent.delete(url).set(CSRF_HEADER, token),
      patch: (url: string, body: object = {}) =>
        agent.patch(url).set(CSRF_HEADER, token).send(body),
    };
  }
  type Api = Awaited<ReturnType<typeof loggedIn>>;

  async function alumno(boleta: string, name = "Ana") {
    const user = await identity.registerAlumno({
      numeroBoleta: boleta,
      name,
      lastName: "Alumna",
      email: `${boleta}@example.com`,
      phone: "5512345678",
      password: PASS,
    });
    await identity.approveAlumno("cli:test", user.id);
    return { id: user.id, api: await loggedIn(boleta) };
  }
  async function profesor(username: string) {
    const admin = await loggedIn("rooty");
    const invited = await admin.post("/api/admin/profesores", { name: username, lastName: "Prof" });
    const anon = request.agent(app.getHttpServer());
    const token = (await anon.get("/api/csrf")).body.token as string;
    await anon
      .post("/api/invitations/accept")
      .set(CSRF_HEADER, token)
      .send({ token: invited.body.token, username, password: PASS });
    return { id: invited.body.userId as string, api: await loggedIn(username) };
  }

  function connect(cookie: string | null, origin?: string) {
    const address = app.getHttpServer().address() as { port: number };
    const url = `ws://127.0.0.1:${address.port}${SOCKET_PATH}`;
    const headers: Record<string, string> = {};
    if (cookie) headers.cookie = cookie;
    if (origin) headers.origin = origin;
    const ws = new WebSocket(url, { headers });
    const events: { type: string; [k: string]: unknown }[] = [];
    ws.on("message", (raw) => events.push(JSON.parse(String(raw))));
    const opened = new Promise<void>((resolve, reject) => {
      ws.once("open", () => resolve());
      ws.once("error", reject);
      ws.once("unexpected-response", (_req, res) => reject(new Error(String(res.statusCode))));
    });
    return { ws, events, opened };
  }
  async function setup() {
    const prof = await profesor("prof.uno");
    const ana = await alumno("2020630001");
    const beto = await alumno("2020630002", "Beto");
    const propuesta = (await prof.api.post("/api/propuestas", { title: "Robot" })).body
      .id as string;
    await ana.api.post(`/api/propuestas/${propuesta}/consultas`, { message: "Quiero" });
    const cid = (await prof.api.get(`/api/propuestas/${propuesta}`)).body.consultas[0].id as string;
    return { prof, ana, beto, propuesta, cid };
  }
  const accept = (s: Awaited<ReturnType<typeof setup>>) =>
    s.prof.api.post(`/api/propuestas/${s.propuesta}/consultas/${s.cid}/accept`);

  async function until(check: () => Promise<boolean> | boolean) {
    for (let n = 0; n < 100 && !(await check()); n++) await new Promise((r) => setTimeout(r, 20));
    expect(await check()).toBe(true);
  }
  const rows = (userId: string) =>
    prisma.notification.findMany({ where: { userId }, orderBy: { createdAt: "asc" } });

  it("inquiry events notify the other person, with the right text and link", async () => {
    const s = await setup();
    await until(async () => (await rows(s.prof.id)).length === 1);
    const first = (await s.prof.api.get("/api/notifications")).body;
    expect(first.hasMore).toBe(false);
    expect(first.items).toHaveLength(1);
    expect(first.items[0]).toMatchObject({
      type: "inquiry.received",
      category: "propuesta",
      title: "Ana Alumna te hizo una consulta",
      body: "Robot",
      url: `/propuestas/${s.propuesta}`,
      count: 1,
      read: false,
    });
    expect((await s.prof.api.get("/api/notifications/unread-count")).body).toEqual({ count: 1 });
    // The student who sent it is not told about their own action.
    expect(await rows(s.ana.id)).toHaveLength(0);

    await accept(s);
    await until(async () => (await rows(s.ana.id)).some((n) => n.type === "inquiry.accepted"));
    const mine = (await s.ana.api.get("/api/notifications")).body.items;
    expect(mine[0]).toMatchObject({ title: "Aceptaron tu consulta", url: "/propuestas/consultas" });
  });

  it("reading: one, all, only your own; unread filter and paging", async () => {
    const s = await setup();
    await until(async () => (await rows(s.prof.id)).length === 1);
    const id = (await s.prof.api.get("/api/notifications")).body.items[0].id as string;
    expect((await s.ana.api.post(`/api/notifications/${id}/read`)).status).toBe(404);
    expect((await s.prof.api.post(`/api/notifications/${id}/read`)).body).toEqual({ count: 0 });
    // Reading again changes nothing.
    expect((await s.prof.api.post(`/api/notifications/${id}/read`)).status).toBe(201);
    expect((await s.prof.api.get("/api/notifications?unread=true")).body.items).toHaveLength(0);
    expect((await s.prof.api.get("/api/notifications")).body.items[0].read).toBe(true);

    // Paging: 31 more notifications for one person, newest first, 30 per page.
    const registry = app.get(NotificationRegistry);
    registry.register({
      event: "test.many",
      category: "test",
      render: (e) => ({ title: String(e.data.n), body: "", url: "/" }),
    });
    const events = app.get(DomainEvents);
    for (let n = 0; n < 31; n++) {
      events.emit({ type: "test.many", recipients: [s.prof.id], data: { n } });
      await new Promise((r) => setTimeout(r, 5));
    }
    await until(async () => (await rows(s.prof.id)).length === 32);
    const page1 = (await s.prof.api.get("/api/notifications")).body;
    expect(page1.items).toHaveLength(30);
    expect(page1.hasMore).toBe(true);
    const last = page1.items.at(-1).id as string;
    const page2 = (await s.prof.api.get(`/api/notifications?before=${last}`)).body;
    expect(page2.items).toHaveLength(2);
    expect(page2.hasMore).toBe(false);
    expect((await s.ana.api.get(`/api/notifications?before=${last}`)).status).toBe(404);

    expect((await s.prof.api.post("/api/notifications/read-all")).body).toEqual({ count: 0 });
    expect((await s.prof.api.get("/api/notifications/unread-count")).body).toEqual({ count: 0 });
  });

  it("rules: only active accounts, never the actor, repeats of a dedupe key are ignored", async () => {
    const s = await setup();
    const pending = await identity.registerAlumno({
      numeroBoleta: "2020630009",
      name: "Pendiente",
      lastName: "Alumna",
      email: "p@example.com",
      phone: "5512345678",
      password: PASS,
    });
    const registry = app.get(NotificationRegistry);
    registry.register({
      event: "test.once",
      category: "test",
      dedupe: (e) => String(e.data.key),
      render: () => ({ title: "Una vez", body: "", url: "/" }),
    });
    const events = app.get(DomainEvents);
    const send = (key: string) =>
      events.emit({
        type: "test.once",
        recipients: [s.beto.id, s.ana.id, pending.id, s.beto.id],
        actorId: s.ana.id,
        data: { key },
      });
    send("a");
    send("a");
    await until(async () => (await rows(s.beto.id)).some((n) => n.type === "test.once"));
    send("b");
    await until(
      async () => (await rows(s.beto.id)).filter((n) => n.type === "test.once").length === 2,
    );
    await new Promise((r) => setTimeout(r, 100));
    expect((await rows(s.beto.id)).filter((n) => n.type === "test.once")).toHaveLength(2);
    expect((await rows(s.ana.id)).filter((n) => n.type === "test.once")).toHaveLength(0);
    expect(await rows(pending.id)).toHaveLength(0);
  });

  it("ending an inquiry tells the student: closed by the profesor, or the proposal archived", async () => {
    const s = await setup();
    await accept(s);
    await s.prof.api.post(`/api/propuestas/${s.propuesta}/consultas/${s.cid}/close`, {});
    await until(async () => (await rows(s.ana.id)).some((n) => n.type === "inquiry.closed"));
    expect((await rows(s.ana.id)).find((n) => n.type === "inquiry.closed")).toMatchObject({
      title: "Cerraron tu consulta",
      body: "Robot",
    });

    // Another student accepted, then the proposal is archived: told; a pending one is not.
    await s.beto.api.post(`/api/propuestas/${s.propuesta}/consultas`, { message: "Yo también" });
    const detail = (await s.prof.api.get(`/api/propuestas/${s.propuesta}`)).body;
    const betoInquiry = detail.consultas.find((c: { state: string }) => c.state === "pending");
    await s.prof.api.post(`/api/propuestas/${s.propuesta}/consultas/${betoInquiry.id}/accept`);
    await s.prof.api.post(`/api/propuestas/${s.propuesta}/archive`);
    await until(async () => (await rows(s.beto.id)).some((n) => n.type === "inquiry.closed"));
    expect((await rows(s.beto.id)).find((n) => n.type === "inquiry.closed")?.title).toBe(
      "Archivaron una propuesta en la que participabas",
    );
  });

  it("retention: read notifications go after 90 days, unread ones stay", async () => {
    const s = await setup();
    const day = 86_400_000;
    const make = (readDaysAgo: number | null, n: number) =>
      prisma.notification.create({
        data: {
          userId: s.prof.id,
          type: "test",
          category: "test",
          title: `n${n}`,
          body: "",
          url: "/",
          readAt: readDaysAgo === null ? null : new Date(Date.now() - readDaysAgo * day),
        },
      });
    await make(91, 1);
    await make(89, 2);
    await make(null, 3);
    const removed = await app.get(NotificationService).deleteOldRead();
    expect(removed).toBe(1);
    const left = (await rows(s.prof.id)).map((n) => n.title);
    expect(left).toEqual(expect.arrayContaining(["n2", "n3"]));
    expect(left).not.toContain("n1");
  });

  it("messages: one notification per conversation while unread; opening it clears everything", async () => {
    const s = await setup();
    await accept(s);
    const conv = (await s.ana.api.get("/api/conversations")).body.items[0].id as string;
    const kind = (u: string) => (r: { type: string }) => r.type === u;
    expect((await s.ana.api.get("/api/conversations")).body.items[0].unreadCount).toBe(0);

    await s.ana.api.post(`/api/conversations/${conv}/messages`, { body: "uno" });
    await s.ana.api.post(`/api/conversations/${conv}/messages`, { body: "dos" });
    await until(async () => (await rows(s.prof.id)).find(kind("message.created"))?.count === 2);
    const found = (await rows(s.prof.id)).filter(kind("message.created"));
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({
      title: "Mensajes nuevos de Ana Alumna",
      url: `/mensajes/${conv}`,
      readAt: null,
    });
    // The author gets nothing, and the text never travels in the notification.
    expect((await rows(s.ana.id)).filter(kind("message.created"))).toHaveLength(0);
    expect(JSON.stringify(found[0])).not.toContain("uno");

    expect((await s.prof.api.get("/api/conversations")).body.items[0].unreadCount).toBe(2);
    expect((await s.ana.api.get("/api/conversations")).body.items[0].unreadCount).toBe(0);
    expect((await s.prof.api.get(`/api/conversations/${conv}`)).body.unreadCount).toBe(2);

    // Only participants mark a conversation read.
    expect((await s.beto.api.post(`/api/conversations/${conv}/read`)).status).toBe(404);
    const read = await s.prof.api.post(`/api/conversations/${conv}/read`);
    expect(read.status).toBe(201);
    expect(read.body.unreadCount).toBe(0);
    expect((await s.prof.api.get("/api/conversations")).body.items[0].unreadCount).toBe(0);
    expect((await rows(s.prof.id)).find(kind("message.created"))?.readAt).not.toBeNull();

    // A later message starts a new notification.
    await s.ana.api.post(`/api/conversations/${conv}/messages`, { body: "tres" });
    await until(async () => (await rows(s.prof.id)).filter(kind("message.created")).length === 2);
    const latest = (await rows(s.prof.id)).filter(kind("message.created")).at(-1)!;
    expect(latest).toMatchObject({ count: 1, readAt: null });
  });

  it("the websocket tells open tabs about new and read notifications", async () => {
    const s = await setup();
    await until(async () => (await rows(s.prof.id)).length === 1);
    const tab = connect(s.prof.api.cookie);
    await tab.opened;
    const other = connect(s.prof.api.cookie);
    await other.opened;
    await accept(s);
    // A new notification for the profesor: a message from the student.
    const conv = (await s.ana.api.get("/api/conversations")).body.items[0].id as string;
    await s.ana.api.post(`/api/conversations/${conv}/messages`, { body: "hola" });
    await until(() => tab.events.some((e) => e.type === "notification.created"));
    const created = tab.events.find((e) => e.type === "notification.created") as {
      notification: { id: string; title: string; read: boolean };
    };
    expect(created.notification).toMatchObject({
      title: "Mensajes nuevos de Ana Alumna",
      read: false,
    });
    await s.prof.api.post(`/api/notifications/${created.notification.id}/read`);
    await until(() => other.events.some((e) => e.type === "notification.read"));
    const readEvent = other.events.find((e) => e.type === "notification.read") as { ids: string[] };
    expect(readEvent.ids).toContain(created.notification.id);
    // Nobody else hears about it.
    const stranger = connect(s.beto.api.cookie);
    await stranger.opened;
    await s.prof.api.post("/api/notifications/read-all");
    await new Promise((r) => setTimeout(r, 100));
    expect(stranger.events.filter((e) => e.type.startsWith("notification"))).toHaveLength(0);
    for (const c of [tab, other, stranger]) c.ws.close();
  });
});
