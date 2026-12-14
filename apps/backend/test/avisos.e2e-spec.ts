import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import sharp from "sharp";
import request from "supertest";
import type { App } from "supertest/types";
import { ARCHIVO_FIELD, CSRF_HEADER } from "@CATT_System/contracts";
import { AppModule } from "../src/app.module.js";
import { configureApp } from "../src/app.setup.js";
import { IdentityService } from "../src/domain/identity/index.js";
import { DomainEvents } from "../src/shared/events/index.js";
import { PrismaService } from "../src/prisma/prisma.service.js";

const PASS = "purple turtle sandwich";
const pdf = (extra = "") => Buffer.from(`%PDF-1.7\n${extra}\n%%EOF`);
const photo = (width = 2400, height = 1200) =>
  sharp({ create: { width, height, channels: 3, background: "#7799bb" } })
    .jpeg()
    .toBuffer();

describe("Avisos (e2e)", () => {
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
    await app.get(DomainEvents).idle();
    await prisma.$executeRaw`TRUNCATE users, archivos, periodos, simulated_clock, audit_log, login_throttle, session, altcha_used_challenge RESTART IDENTITY CASCADE`;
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
    return {
      get: (url: string) => agent.get(url).set(CSRF_HEADER, token),
      post: (url: string, body: object = {}) => agent.post(url).set(CSRF_HEADER, token).send(body),
      put: (url: string, body: object = {}) => agent.put(url).set(CSRF_HEADER, token).send(body),
      patch: (url: string, body: object = {}) =>
        agent.patch(url).set(CSRF_HEADER, token).send(body),
      delete: (url: string) => agent.delete(url).set(CSRF_HEADER, token),
      upload: (content: Buffer, query = "", name = "f.bin") =>
        agent
          .post(`/api/archivos${query}`)
          .set(CSRF_HEADER, token)
          .attach(ARCHIVO_FIELD, content, name),
    };
  }
  type Api = Awaited<ReturnType<typeof loggedIn>>;

  async function alumno(boleta: string) {
    const user = await identity.registerAlumno({
      numeroBoleta: boleta,
      name: "Ana",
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
  const titles = async (api: Api, query = "") =>
    ((await api.get(`/api/avisos${query}`)).body.items as { title: string }[]).map((a) => a.title);

  it("only personal publishes; the feed is pinned first, then newest, and pages", async () => {
    const admin = await loggedIn("rooty");
    const ana = await alumno("2020630001");
    expect((await ana.api.post("/api/avisos", { title: "Hola" })).status).toBe(403);
    expect((await admin.post("/api/avisos", { title: "  " })).status).toBe(400);
    const a = await admin.post("/api/avisos", { title: "Uno", body: "Texto\ncon línea" });
    expect(a.status).toBe(201);
    expect(a.body).toMatchObject({
      title: "Uno",
      body: "Texto\ncon línea",
      audience: [],
      pinned: false,
      expiresOn: null,
      expired: false,
      editedAt: null,
      image: null,
      archivos: [],
    });
    await admin.post("/api/avisos", { title: "Dos" });
    await admin.post("/api/avisos", { title: "Fijado", pinned: true });
    await admin.post("/api/avisos", { title: "Cuatro" });
    expect(await titles(ana.api)).toEqual(["Fijado", "Cuatro", "Dos", "Uno"]);
    const page = await ana.api.get("/api/avisos?limit=3");
    expect(page.body.items).toHaveLength(3);
    expect(page.body.nextOffset).toBe(3);
    const rest = await ana.api.get("/api/avisos?limit=3&offset=3");
    expect(rest.body.items.map((i: { title: string }) => i.title)).toEqual(["Uno"]);
    expect(rest.body.nextOffset).toBeNull();
    expect((await ana.api.get("/api/avisos?manage=true")).status).toBe(403);
  });

  it("the role filter hides a post from other roles (404), personal sees everything", async () => {
    const admin = await loggedIn("rooty");
    const ana = await alumno("2020630001");
    const prof = await profesor("prof.uno");
    const made = await admin.post("/api/avisos", { title: "Solo profes", audience: ["profesor"] });
    expect(made.body.audience).toEqual(["profesor"]);
    await admin.post("/api/avisos", { title: "Todos" });
    expect(await titles(ana.api)).toEqual(["Todos"]);
    expect(await titles(prof.api)).toEqual(["Todos", "Solo profes"]);
    expect(await titles(admin)).toEqual(["Todos", "Solo profes"]);
    expect((await ana.api.get(`/api/avisos/${made.body.id}`)).status).toBe(404);
    expect((await prof.api.get(`/api/avisos/${made.body.id}`)).status).toBe(200);
    expect(
      (await admin.post("/api/avisos", { title: "X", audience: ["personal_catt"] })).status,
    ).toBe(400);
  });

  it("an expired post disappears for readers on the day after; personal still manages it", async () => {
    const admin = await loggedIn("rooty");
    const ana = await alumno("2020630001");
    await admin.put("/api/admin/clock", { date: "2026-03-01" });
    const made = await admin.post("/api/avisos", { title: "Corto", expiresOn: "2026-03-05" });
    expect(made.body).toMatchObject({ expiresOn: "2026-03-05", expired: false });
    await admin.put("/api/admin/clock", { date: "2026-03-05" });
    expect(await titles(ana.api)).toEqual(["Corto"]);
    await admin.put("/api/admin/clock", { date: "2026-03-06" });
    expect(await titles(ana.api)).toEqual([]);
    expect((await ana.api.get(`/api/avisos/${made.body.id}`)).status).toBe(404);
    expect(await titles(admin)).toEqual([]);
    const managed = await admin.get("/api/avisos?manage=true");
    expect(managed.body.items[0]).toMatchObject({ title: "Corto", expired: true });
  });

  it("an image keeps the original and gets a smaller WebP copy for the feed; readers follow the post", async () => {
    const admin = await loggedIn("rooty");
    const ana = await alumno("2020630001");
    const prof = await profesor("prof.uno");
    const up = await admin.upload(await photo(), "?kind=image", "foto.jpg");
    expect(up.status).toBe(201);
    const made = await admin.post("/api/avisos", {
      title: "Con foto",
      imageId: up.body.id,
      audience: ["alumno"],
    });
    expect(made.status).toBe(201);
    const { feed, original } = made.body.image;
    expect(original.id).toBe(up.body.id);
    expect(feed.contentType).toBe("image/webp");
    expect(feed.id).not.toBe(original.id);
    const small = await ana.api.get(`/api/archivos/${feed.id}`).buffer(true);
    expect(small.status).toBe(200);
    expect((await sharp(small.body as Buffer).metadata()).width).toBe(1080);
    expect((await ana.api.get(`/api/archivos/${original.id}`)).status).toBe(200);
    // Not for another role, and the same file cannot be attached twice.
    expect((await prof.api.get(`/api/archivos/${feed.id}`)).status).toBe(404);
    const again = await admin.post("/api/avisos", { title: "Otra", imageId: up.body.id });
    expect(again.status).toBe(400);
    expect(again.body.detail).toBe("archivo_invalid");
    // Only images, and only the uploader's.
    const doc = await admin.upload(pdf("a"), "", "a.pdf");
    expect((await admin.post("/api/avisos", { title: "P", imageId: doc.body.id })).status).toBe(
      400,
    );
    const theirs = await ana.api.upload(await photo(100, 100), "?kind=image", "x.jpg");
    expect((await admin.post("/api/avisos", { title: "Q", imageId: theirs.body.id })).status).toBe(
      400,
    );
    // A small image is not enlarged.
    const tiny = await admin.upload(await photo(300, 200), "?kind=image", "t.jpg");
    const t = await admin.post("/api/avisos", { title: "Pequeña", imageId: tiny.body.id });
    const tinyFeed = await admin.get(`/api/archivos/${t.body.image.feed.id}`).buffer(true);
    expect((await sharp(tinyFeed.body as Buffer).metadata()).width).toBe(300);
  });

  it("PDFs: up to five, listed in order, replaced as a set, readable by the audience", async () => {
    const admin = await loggedIn("rooty");
    const ana = await alumno("2020630001");
    const ids: string[] = [];
    for (let i = 0; i < 6; i++)
      ids.push((await admin.upload(pdf(`n${i}`), "", `d${i}.pdf`)).body.id);
    const six = await admin.post("/api/avisos", { title: "Muchos", archivoIds: ids });
    expect(six.status).toBe(400);
    const made = await admin.post("/api/avisos", { title: "Docs", archivoIds: ids.slice(0, 2) });
    expect(made.status).toBe(201);
    expect(made.body.archivos.map((a: { id: string }) => a.id)).toEqual(ids.slice(0, 2));
    expect((await ana.api.get(`/api/archivos/${ids[0]}`)).status).toBe(200);
    const swapped = await admin.patch(`/api/avisos/${made.body.id}`, {
      archivoIds: [ids[1], ids[2]],
    });
    expect(swapped.status).toBe(200);
    expect(swapped.body.archivos.map((a: { id: string }) => a.id)).toEqual([ids[1], ids[2]]);
    // The removed file is gone for good.
    expect((await admin.get(`/api/archivos/${ids[0]}`)).status).toBe(404);
  });

  it("editing changes fields and marks the post edited; it never notifies; deleting removes everything", async () => {
    const admin = await loggedIn("rooty");
    const ana = await alumno("2020630001");
    const up = await admin.upload(await photo(1200, 600), "?kind=image", "f.jpg");
    const made = await admin.post("/api/avisos", {
      title: "Viejo",
      imageId: up.body.id,
      notify: true,
    });
    await app.get(DomainEvents).idle();
    expect((await ana.api.get("/api/notifications")).body.items).toHaveLength(1);
    const edited = await admin.patch(`/api/avisos/${made.body.id}`, {
      title: "Nuevo",
      pinned: true,
      imageId: null,
    });
    expect(edited.body).toMatchObject({ title: "Nuevo", pinned: true, image: null });
    expect(edited.body.editedAt).not.toBeNull();
    await app.get(DomainEvents).idle();
    expect((await ana.api.get("/api/notifications")).body.items).toHaveLength(1);
    expect((await admin.get(`/api/archivos/${up.body.id}`)).status).toBe(404);
    expect((await admin.patch(`/api/avisos/${made.body.id}`, {})).status).toBe(400);
    expect((await ana.api.patch(`/api/avisos/${made.body.id}`, { title: "x" })).status).toBe(403);
    expect((await ana.api.delete(`/api/avisos/${made.body.id}`)).status).toBe(403);
    expect((await admin.delete(`/api/avisos/${made.body.id}`)).status).toBe(204);
    expect((await admin.get(`/api/avisos/${made.body.id}`)).status).toBe(404);
    expect(await prisma.archivo.count()).toBe(0);
    const actions = (await prisma.auditLog.findMany({ where: { entityType: "aviso" } })).map(
      (r) => r.action,
    );
    expect(actions).toEqual(["aviso.created", "aviso.updated", "aviso.deleted"]);
  });

  it("notify is per post: the audience gets it (not the author, not other roles)", async () => {
    const admin = await loggedIn("rooty");
    const ana = await alumno("2020630001");
    const prof = await profesor("prof.uno");
    await admin.post("/api/avisos", { title: "Silencioso" });
    await app.get(DomainEvents).idle();
    expect((await ana.api.get("/api/notifications")).body.items).toHaveLength(0);
    const made = await admin.post("/api/avisos", {
      title: "Importante",
      audience: ["alumno"],
      notify: true,
    });
    await app.get(DomainEvents).idle();
    const mine = (await ana.api.get("/api/notifications")).body.items;
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({
      title: "Nuevo aviso",
      body: "Importante",
      url: `/avisos/${made.body.id}`,
    });
    expect((await prof.api.get("/api/notifications")).body.items).toHaveLength(0);
    // The author is not told about their own post (staff got the registration notice only).
    const staffTitles = (await admin.get("/api/notifications")).body.items.map(
      (n: { title: string }) => n.title,
    );
    expect(staffTitles).not.toContain("Nuevo aviso");
  });
});
