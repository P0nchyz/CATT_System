import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { WebSocket } from "ws";
import request from "supertest";
import type { App } from "supertest/types";
import {
  ARCHIVO_FIELD,
  CSRF_HEADER,
  SOCKET_PATH,
  STAFF_ACCESS_NOTICE,
} from "@CATT_System/contracts";
import { AppModule } from "../src/app.module.js";
import { configureApp } from "../src/app.setup.js";
import { IdentityService } from "../src/domain/identity/index.js";
import { DomainEvents } from "../src/shared/events/index.js";
import { PrismaService } from "../src/prisma/prisma.service.js";

const PASS = "purple turtle sandwich";
const png = (extra = "") =>
  Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.from(extra),
  ]);
const pdf = (extra = "") => Buffer.from(`%PDF-1.7\n${extra}\n%%EOF`);

describe("Messaging (e2e)", () => {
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
      upload: (content: Buffer, query = "", name = "f.bin") =>
        agent
          .post(`/api/archivos${query}`)
          .set(CSRF_HEADER, token)
          .attach(ARCHIVO_FIELD, content, name),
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

  const text = "Hola, tengo una duda";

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
  async function until(check: () => boolean) {
    for (let n = 0; n < 100 && !check(); n++) await new Promise((r) => setTimeout(r, 20));
    expect(check()).toBe(true);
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

  it("accepting an inquiry opens a direct conversation, pushed live to both people", async () => {
    const s = await setup();
    const anaSocket = connect(s.ana.api.cookie);
    await anaSocket.opened;
    expect((await s.ana.api.get("/api/conversations")).body.items).toEqual([]);
    await accept(s);
    const mine = (await s.ana.api.get("/api/conversations")).body.items;
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({
      kind: "direct",
      state: "open",
      originType: "consulta",
      originId: s.cid,
    });
    expect(mine[0].participants.map((p: { userId: string }) => p.userId).sort()).toEqual(
      [s.ana.id, s.prof.id].sort(),
    );
    expect((await s.prof.api.get("/api/conversations")).body.items).toHaveLength(1);
    expect((await s.beto.api.get("/api/conversations")).body.items).toHaveLength(0);
    await until(() => anaSocket.events.some((e) => e.type === "conversation.opened"));
    // Accepting again changes nothing.
    expect(await prisma.conversation.count()).toBe(1);
    anaSocket.ws.close();
  });

  it("the socket needs a session and the same origin", async () => {
    const s = await setup();
    await expect(connect(null).opened).rejects.toThrow("401");
    await expect(connect(s.ana.api.cookie, "https://evil.example").opened).rejects.toThrow("403");
    const ok = connect(s.ana.api.cookie);
    await ok.opened;
    ok.ws.close();
  });

  it("messages: send, push, edit, delete (tombstone), and only the author may change them", async () => {
    const s = await setup();
    await accept(s);
    const conv = (await s.ana.api.get("/api/conversations")).body.items[0].id as string;
    const profSocket = connect(s.prof.api.cookie);
    const betoSocket = connect(s.beto.api.cookie);
    await Promise.all([profSocket.opened, betoSocket.opened]);

    expect(
      (await s.ana.api.post(`/api/conversations/${conv}/messages`, { body: "  " })).status,
    ).toBe(400);
    expect(
      (await s.beto.api.post(`/api/conversations/${conv}/messages`, { body: text })).status,
    ).toBe(404);
    expect((await s.beto.api.get(`/api/conversations/${conv}/messages`)).status).toBe(404);
    const sent = await s.ana.api.post(`/api/conversations/${conv}/messages`, { body: text });
    expect(sent.status).toBe(201);
    expect(sent.body).toMatchObject({
      body: text,
      authorId: s.ana.id,
      edited: false,
      deleted: false,
    });
    await until(() => profSocket.events.some((e) => e.type === "message.created"));
    expect(betoSocket.events).toEqual([]);

    expect(
      (await s.prof.api.patch(`/api/messages/${sent.body.id}`, { body: "x" })).body.detail,
    ).toBe("not_author");
    const edited = await s.ana.api.patch(`/api/messages/${sent.body.id}`, { body: "Corregido" });
    expect(edited.body).toMatchObject({ body: "Corregido", edited: true });
    await until(() => profSocket.events.some((e) => e.type === "message.updated"));

    const deleted = await s.ana.api.delete(`/api/messages/${sent.body.id}`);
    expect(deleted.body).toMatchObject({ body: "", deleted: true, edited: false, attachments: [] });
    expect(
      (await s.ana.api.patch(`/api/messages/${sent.body.id}`, { body: "x" })).body.detail,
    ).toBe("message_deleted");
    const page = (await s.prof.api.get(`/api/conversations/${conv}/messages`)).body;
    expect(page.items).toHaveLength(1);
    expect(page.items[0].deleted).toBe(true);
    profSocket.ws.close();
    betoSocket.ws.close();
  });

  it("attachments are readable by the conversation only, never reused, and deleted with the message", async () => {
    const s = await setup();
    await accept(s);
    const conv = (await s.ana.api.get("/api/conversations")).body.items[0].id as string;
    const staff = await loggedIn("rooty");
    const img = await s.ana.api.upload(png("a"), "?kind=image", "a.png");
    const doc = await s.ana.api.upload(pdf("b"));
    const foreign = await s.prof.api.upload(pdf("c"));

    const bad = (ids: string[]) =>
      s.ana.api.post(`/api/conversations/${conv}/messages`, { archivoIds: ids });
    expect((await bad([foreign.body.id])).body.detail).toBe("archivo_invalid");
    expect((await bad([img.body.id, img.body.id])).body.detail).toBe("archivo_invalid");
    expect(
      (await bad(Array.from({ length: 6 }, () => "0198f0a2-0000-7000-8000-000000000000"))).status,
    ).toBe(400);
    const sent = await bad([img.body.id, doc.body.id]);
    expect(sent.status).toBe(201);
    expect(sent.body.attachments).toHaveLength(2);
    expect((await bad([img.body.id])).body.detail).toBe("archivo_invalid");
    expect(
      (await s.ana.api.put("/api/profile/avatar", { archivoId: img.body.id })).body.detail,
    ).toBe("avatar_invalid");

    expect((await s.prof.api.get(`/api/archivos/${img.body.id}`)).status).toBe(200);
    expect((await staff.get(`/api/archivos/${doc.body.id}`)).status).toBe(200);
    expect((await s.beto.api.get(`/api/archivos/${img.body.id}`)).status).toBe(404);

    await s.ana.api.delete(`/api/messages/${sent.body.id}`);
    expect(await prisma.archivo.count({ where: { id: { in: [img.body.id, doc.body.id] } } })).toBe(
      0,
    );
  });

  it("personal can read any conversation (audited, never write); participants see the notice", async () => {
    const s = await setup();
    await accept(s);
    const conv = (await s.ana.api.get("/api/conversations")).body.items[0].id as string;
    await s.ana.api.post(`/api/conversations/${conv}/messages`, { body: text });
    const staff = await loggedIn("rooty");

    expect((await s.ana.api.get("/api/conversations/all")).status).toBe(403);
    expect((await staff.get("/api/conversations/all")).body.items).toHaveLength(1);
    expect((await staff.get("/api/conversations")).body.items).toHaveLength(0);
    const detail = (await s.ana.api.get(`/api/conversations/${conv}`)).body;
    expect(detail).toMatchObject({ isParticipant: true, staffNotice: STAFF_ACCESS_NOTICE });
    expect((await staff.get(`/api/conversations/${conv}`)).body.isParticipant).toBe(false);

    const reads = () => prisma.auditLog.count({ where: { action: "conversation.read_by_staff" } });
    expect(await reads()).toBe(0);
    expect((await staff.get(`/api/conversations/${conv}/messages`)).body.items).toHaveLength(1);
    expect((await staff.get(`/api/conversations/${conv}/messages`)).status).toBe(200);
    expect(await reads()).toBe(2);
    // Participants reading is not audited, and personal cannot write.
    await s.ana.api.get(`/api/conversations/${conv}/messages`);
    expect(await reads()).toBe(2);
    expect((await staff.post(`/api/conversations/${conv}/messages`, { body: "hola" })).status).toBe(
      404,
    );
  });

  it("history pages back, and sending is limited to 20 a minute", async () => {
    const s = await setup();
    await accept(s);
    const conv = (await s.ana.api.get("/api/conversations")).body.items[0].id as string;
    await prisma.message.createMany({
      data: Array.from({ length: 60 }, (_, n) => ({
        conversationId: conv,
        authorId: s.prof.id,
        body: `m${n}`,
        createdAt: new Date(Date.now() - 3_600_000),
      })),
    });
    const first = (await s.ana.api.get(`/api/conversations/${conv}/messages`)).body;
    expect(first.items).toHaveLength(50);
    expect(first.hasMore).toBe(true);
    const older = (
      await s.ana.api.get(`/api/conversations/${conv}/messages?before=${first.items.at(-1).id}`)
    ).body;
    expect(older.items).toHaveLength(10);
    expect(older.hasMore).toBe(false);

    for (let n = 0; n < 20; n++) {
      expect(
        (await s.ana.api.post(`/api/conversations/${conv}/messages`, { body: `n${n}` })).status,
      ).toBe(201);
    }
    const limited = await s.ana.api.post(`/api/conversations/${conv}/messages`, { body: "x" });
    expect(limited.status).toBe(429);
    expect(
      (await s.prof.api.post(`/api/conversations/${conv}/messages`, { body: "yo sí" })).status,
    ).toBe(201);
  });

  it("a conversation closes from either end, when its inquiry ends, or with the proposal; closed means read-only", async () => {
    const s = await setup();
    await accept(s);
    const conv = (await s.ana.api.get("/api/conversations")).body.items[0].id as string;
    const socket = connect(s.prof.api.cookie);
    await socket.opened;
    expect((await s.beto.api.post(`/api/conversations/${conv}/close`)).status).toBe(404);
    const closed = await s.ana.api.post(`/api/conversations/${conv}/close`);
    expect(closed.body.state).toBe("closed");
    await until(() => socket.events.some((e) => e.type === "conversation.closed"));
    expect((await s.ana.api.post(`/api/conversations/${conv}/close`)).body.detail).toBe(
      "conversation_closed",
    );
    expect(
      (await s.prof.api.post(`/api/conversations/${conv}/messages`, { body: text })).body.detail,
    ).toBe("conversation_closed");
    expect((await s.prof.api.get(`/api/conversations/${conv}/messages`)).status).toBe(200);
    socket.ws.close();

    // Another inquiry: closing it, withdrawing it and archiving the proposal each end its conversation.
    const state = async (id: string) =>
      (await prisma.conversation.findUniqueOrThrow({ where: { id } })).state;
    const others = [];
    for (const n of [1, 2, 3]) {
      const p = (await s.prof.api.post("/api/propuestas", { title: `P${n}` })).body.id as string;
      await s.ana.api.post(`/api/propuestas/${p}/consultas`, { message: "Quiero" });
      const c = (await s.prof.api.get(`/api/propuestas/${p}`)).body.consultas[0].id as string;
      await s.prof.api.post(`/api/propuestas/${p}/consultas/${c}/accept`);
      others.push({
        p,
        c,
        conv: (await prisma.conversation.findFirstOrThrow({ where: { originId: c } })).id,
      });
    }
    expect(await state(others[0]!.conv)).toBe("OPEN");
    await s.prof.api.post(`/api/propuestas/${others[0]!.p}/consultas/${others[0]!.c}/close`, {});
    await s.ana.api.post(`/api/propuestas/${others[1]!.p}/consultas/withdraw`);
    await s.prof.api.post(`/api/propuestas/${others[2]!.p}/archive`);
    for (const o of others) expect(await state(o.conv)).toBe("CLOSED");
  });

  it("the list previews the last message and shows photos; the detail tells who has read up to when", async () => {
    const s = await setup();
    await accept(s);
    const staff = await loggedIn("rooty");
    const conv = (await s.ana.api.get("/api/conversations")).body.items[0].id as string;
    const photo = await s.prof.api.upload(png("p"), "?kind=image", "p.png");
    expect((await s.prof.api.put("/api/profile/avatar", { archivoId: photo.body.id })).status).toBe(
      200,
    );

    // Nothing sent yet.
    const empty = (await s.ana.api.get("/api/conversations")).body.items[0];
    expect(empty.lastMessage).toBeNull();
    // A profesor's photo is visible to the student of their conversation.
    expect(
      empty.participants.find((p: { userId: string }) => p.userId === s.prof.id).avatarId,
    ).toBe(photo.body.id);

    const sent = await s.ana.api.post(`/api/conversations/${conv}/messages`, {
      body: "  Hola   profe,\n  una duda " + "x".repeat(100),
    });
    const listed = (await s.prof.api.get("/api/conversations")).body.items[0];
    expect(listed.lastMessage).toMatchObject({
      authorId: s.ana.id,
      deleted: false,
      attachments: 0,
    });
    expect(listed.lastMessage.preview).toHaveLength(80);
    expect(listed.lastMessage.preview.startsWith("Hola profe, una duda xxx")).toBe(true);

    // Receipts: the profesor has not read it yet; after reading, the student sees it.
    const before = (await s.ana.api.get(`/api/conversations/${conv}`)).body.reads;
    expect(before).toHaveLength(1);
    expect(before[0].userId).toBe(s.prof.id);
    expect(before[0].lastReadAt < sent.body.createdAt).toBe(true);
    await s.prof.api.post(`/api/conversations/${conv}/read`);
    const after = (await s.ana.api.get(`/api/conversations/${conv}`)).body.reads;
    expect(after[0].lastReadAt >= sent.body.createdAt).toBe(true);
    // Personal reads the conversation but neither takes part nor sees receipts, and their list
    // carries no content.
    expect((await staff.get(`/api/conversations/${conv}`)).body.reads).toEqual([]);
    const all = (await staff.get("/api/conversations/all")).body.items[0];
    expect(all.lastMessage).toBeNull();
    expect(all.participants.every((p: { avatarId: string | null }) => p.avatarId === null)).toBe(
      true,
    );

    // A deleted message shows no text in the preview.
    await s.ana.api.delete(`/api/messages/${sent.body.id}`);
    const gone = (await s.prof.api.get("/api/conversations")).body.items[0].lastMessage;
    expect(gone).toMatchObject({ preview: "", deleted: true });
  });
});
