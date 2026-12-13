import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { WebSocket } from "ws";
import request from "supertest";
import type { App } from "supertest/types";
import { CSRF_HEADER, SOCKET_PATH } from "@CATT_System/contracts";
import { DomainEvents } from "../src/shared/events/index.js";
import { PushGoneError, PushSender } from "../src/domain/notification/push.sender.js";
import { PushWorker } from "../src/domain/notification/push.worker.js";
import { BossService } from "../src/shared/event-bus/index.js";
import { AppModule } from "../src/app.module.js";
import { configureApp } from "../src/app.setup.js";
import { IdentityService } from "../src/domain/identity/index.js";
import { PrismaService } from "../src/prisma/prisma.service.js";

const PASS = "purple turtle sandwich";

describe("Browser push (e2e)", () => {
  const sender = { enabled: true, publicKey: "BTEST-PUBLIC-KEY", send: vi.fn() };
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let identity: IdentityService;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PushSender)
      .useValue(sender)
      .compile();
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
      delete: (url: string, body: object = {}) =>
        agent.delete(url).set(CSRF_HEADER, token).send(body),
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

  const sub = (n: string) => ({
    endpoint: `https://fcm.googleapis.com/fcm/send/${n}`,
    keys: { p256dh: `p256dh-${n}`, auth: `auth-${n}` },
  });
  const queued = async () =>
    Number(
      (
        await prisma.$queryRaw<{ n: bigint }[]>`
          SELECT count(*) AS n FROM pgboss.job WHERE name = 'notification.push'`
      )[0]!.n,
    );
  beforeEach(async () => {
    sender.send.mockReset();
    await prisma.$executeRaw`DELETE FROM pgboss.job WHERE name = 'notification.push'`;
  });

  it("subscribing: only the push services of browsers, one row per browser, moves between logins", async () => {
    const s = await setup();
    expect((await s.ana.api.get("/api/push/key")).body).toEqual({ publicKey: "BTEST-PUBLIC-KEY" });

    for (const endpoint of [
      "http://fcm.googleapis.com/fcm/send/x",
      "https://localhost/x",
      "https://127.0.0.1/x",
      "https://internal.example.com/x",
      "https://fcm.googleapis.com.evil.example/x",
      "https://user@fcm.googleapis.com/x",
    ]) {
      const res = await s.ana.api.post("/api/push/subscriptions", {
        endpoint,
        keys: { p256dh: "a", auth: "b" },
      });
      expect(res.status, endpoint).toBe(400);
    }
    expect((await s.ana.api.post("/api/push/subscriptions", { endpoint: "nope" })).status).toBe(
      400,
    );

    expect((await s.ana.api.post("/api/push/subscriptions", sub("one"))).status).toBe(204);
    expect((await s.ana.api.get("/api/push/subscriptions")).body.endpoints).toEqual([
      sub("one").endpoint,
    ]);
    // The same browser again, now logged in as someone else: the row moves, nothing is duplicated.
    await s.beto.api.post("/api/push/subscriptions", sub("one"));
    expect((await s.ana.api.get("/api/push/subscriptions")).body.endpoints).toEqual([]);
    expect(await prisma.pushSubscription.count()).toBe(1);

    // Another person cannot remove it; its owner can.
    await s.ana.api.delete("/api/push/subscriptions", { endpoint: sub("one").endpoint });
    expect(await prisma.pushSubscription.count()).toBe(1);
    expect(
      (await s.beto.api.delete("/api/push/subscriptions", { endpoint: sub("one").endpoint }))
        .status,
    ).toBe(204);
    expect(await prisma.pushSubscription.count()).toBe(0);

    // Ten browsers per person: the oldest go.
    for (let n = 0; n < 12; n++) {
      await s.ana.api.post("/api/push/subscriptions", sub(`b${n}`));
      await new Promise((r) => setTimeout(r, 5));
    }
    const kept = (await s.ana.api.get("/api/push/subscriptions")).body.endpoints as string[];
    expect(kept).toHaveLength(10);
    expect(kept).not.toContain(sub("b0").endpoint);
  });

  it("queues a push per browser only for people with no tab open", async () => {
    const s = await setup();
    await s.prof.api.post("/api/push/subscriptions", sub("p1"));
    await s.prof.api.post("/api/push/subscriptions", sub("p2"));
    await s.beto.api.post("/api/push/subscriptions", sub("b1"));

    // The profesor is offline: a message for them queues a job for each of their two browsers.
    await accept(s);
    const conv = (await s.ana.api.get("/api/conversations")).body.items[0].id as string;
    await s.ana.api.post(`/api/conversations/${conv}/messages`, { body: "hola" });
    await until(async () => (await queued()) === 2);

    // With a tab open, no push.
    const tab = connect(s.prof.api.cookie);
    await tab.opened;
    await s.ana.api.post(`/api/conversations/${conv}/messages`, { body: "otra" });
    await until(() => tab.events.some((e) => e.type === "notification.created"));
    await new Promise((r) => setTimeout(r, 100));
    expect(await queued()).toBe(2);

    // A tab that says it is in the background (or in an unfocused window) does not count: push goes out.
    tab.ws.send(JSON.stringify({ type: "presence", active: false }));
    await new Promise((r) => setTimeout(r, 100));
    await s.ana.api.post(`/api/conversations/${conv}/messages`, { body: "tercera" });
    await until(async () => (await queued()) === 4);
    // Back in front: silent again.
    tab.ws.send(JSON.stringify({ type: "presence", active: true }));
    await new Promise((r) => setTimeout(r, 100));
    await s.ana.api.post(`/api/conversations/${conv}/messages`, { body: "cuarta" });
    await new Promise((r) => setTimeout(r, 200));
    expect(await queued()).toBe(4);
    // Nonsense from a page is ignored.
    tab.ws.send("not json");
    tab.ws.send(JSON.stringify({ type: "presence", active: "no" }));
    tab.ws.close();
  });

  describe("the worker", () => {
    async function pending() {
      const s = await setup();
      await s.prof.api.post("/api/push/subscriptions", sub("p1"));
      await until(async () => (await rows(s.prof.id)).length === 1);
      const notification = (await rows(s.prof.id))[0]!;
      const subscription = await prisma.pushSubscription.findFirstOrThrow();
      const worker = new PushWorker(prisma, sender as never, app.get(BossService));
      return { s, notification, subscription, worker };
    }

    it("sends the snapshot of the notification and records the success", async () => {
      const { notification, subscription, worker } = await pending();
      sender.send.mockResolvedValue(undefined);
      await worker.deliver(subscription.id, notification.id);
      expect(sender.send).toHaveBeenCalledTimes(1);
      const [target, payload] = sender.send.mock.calls[0]!;
      expect(target).toMatchObject({ endpoint: sub("p1").endpoint, p256dh: "p256dh-p1" });
      expect(JSON.parse(payload as string)).toEqual({
        id: notification.id,
        title: notification.title,
        body: notification.body,
        url: notification.url,
      });
      expect(
        (await prisma.pushSubscription.findUniqueOrThrow({ where: { id: subscription.id } }))
          .lastSuccessAt,
      ).not.toBeNull();
    });

    it("sends nothing for a notification already read or a subscription that is gone", async () => {
      const { notification, subscription, worker } = await pending();
      await prisma.notification.update({
        where: { id: notification.id },
        data: { readAt: new Date() },
      });
      await worker.deliver(subscription.id, notification.id);
      await prisma.notification.update({ where: { id: notification.id }, data: { readAt: null } });
      await prisma.pushSubscription.delete({ where: { id: subscription.id } });
      await worker.deliver(subscription.id, notification.id);
      expect(sender.send).not.toHaveBeenCalled();
    });

    it("deletes a subscription the push service no longer knows; retries other failures", async () => {
      const { notification, subscription, worker } = await pending();
      sender.send.mockRejectedValueOnce(new Error("503"));
      await expect(worker.deliver(subscription.id, notification.id)).rejects.toThrow("503");
      expect(
        (await prisma.pushSubscription.findUniqueOrThrow({ where: { id: subscription.id } }))
          .failures,
      ).toBe(1);

      sender.send.mockRejectedValueOnce(new PushGoneError("410"));
      await worker.deliver(subscription.id, notification.id);
      expect(await prisma.pushSubscription.count()).toBe(0);
    });
  });
});
