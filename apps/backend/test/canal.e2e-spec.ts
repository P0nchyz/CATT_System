import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import type { App } from "supertest/types";
import { ARCHIVO_FIELD, CSRF_HEADER } from "@CATT_System/contracts";
import { AppModule } from "../src/app.module.js";
import { configureApp } from "../src/app.setup.js";
import { CanalScanners } from "../src/domain/canal/index.js";
import { SeguimientoScanners } from "../src/domain/seguimiento/index.js";
import { IdentityService } from "../src/domain/identity/index.js";
import { DomainEvents } from "../src/shared/events/index.js";
import { PrismaService } from "../src/prisma/prisma.service.js";
import type { TtStage } from "../src/generated/prisma/client.js";

const PASS = "purple turtle sandwich";
const NO_ID = "0198f0a2-0000-7000-8000-000000000000";

describe("Canal: publications, visibility, comments, files and chat (e2e)", () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let identity: IdentityService;
  let events: DomainEvents;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    identity = app.get(IdentityService);
    events = app.get(DomainEvents);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await events.idle();
    await prisma.$executeRaw`TRUNCATE users, archivos, periodos, simulated_clock, audit_log, login_throttle, session, altcha_used_challenge RESTART IDENTITY CASCADE`;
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
      patch: (url: string, body: object = {}) =>
        agent.patch(url).set(CSRF_HEADER, token).send(body),
      put: (url: string, body: object = {}) => agent.put(url).set(CSRF_HEADER, token).send(body),
      upload: (content: Buffer, query = "?kind=document", name = "tarea.zip") =>
        agent
          .post(`/api/archivos${query}`)
          .set(CSRF_HEADER, token)
          .attach(ARCHIVO_FIELD, content, name),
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

  async function alumno(boleta: string) {
    const user = await identity.registerAlumno({
      numeroBoleta: boleta,
      name: `Alumno${boleta}`,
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
    const anon = browser();
    await anon.csrf();
    await anon.post("/api/invitations/accept", {
      token: invited.body.token,
      username,
      password: PASS,
    });
    return { id: invited.body.userId as string, api: await loggedIn(username) };
  }

  async function periodo(year: number, term: number, startsOn: string, endsOn: string) {
    const admin = await loggedIn("rooty");
    const p = await admin.post("/api/admin/periodos", {
      year,
      term,
      startsOn,
      endsOn,
      maxDirectoresPorProfesor: 5,
      maxSinodalesPorProfesor: 3,
    });
    expect(p.status).toBe(201);
    return p.body.id as string;
  }

  let seq = 0;
  /** A protocolo approved by the dictamen: waiting for a group. */
  async function approved(opts: {
    members: string[];
    directores: string[];
    sinodales?: string[];
    periodoId: string;
  }) {
    seq += 1;
    return prisma.protocolo.create({
      data: {
        title: `Protocolo ${seq}`,
        description: "Algo",
        state: "AWAITING_START",
        authorId: opts.members[0]!,
        periodoId: opts.periodoId,
        publicId: `2026-A${String(seq).padStart(3, "0")}`,
        miembros: { create: opts.members.map((alumnoId) => ({ alumnoId })) },
        directores: {
          create: opts.directores.map((profesorId, i) => ({ position: i + 1, profesorId })),
        },
        slots: {
          create: (opts.sinodales ?? []).map((sinodalId, i) => ({ slot: i + 1, sinodalId })),
        },
      },
    });
  }

  /** The finalized past attempt of a student (as the finalization step will leave it). */
  async function pastAttempt(
    alumnoId: string,
    stage: TtStage,
    passed: boolean,
    periodoId: string,
    titularId: string,
  ) {
    seq += 1;
    const p = await prisma.protocolo.create({
      data: {
        title: `Viejo ${seq}`,
        authorId: alumnoId,
        state: "CLOSED",
        miembros: { create: { alumnoId, endedAt: new Date() } },
      },
    });
    const g = await prisma.grupo.create({
      data: {
        code: `OLD${seq}`,
        stage,
        periodoId,
        startsOn: new Date("2026-01-19"),
        endsOn: new Date("2026-06-12"),
        titularId,
        state: "PUBLISHED",
      },
    });
    await prisma.ejecucion.create({
      data: {
        grupoId: g.id,
        protocoloId: p.id,
        stage,
        seguimientoId: titularId,
        state: "FINALIZED",
        finalizedAt: new Date(),
        intentos: { create: { alumnoId, finalGrade: passed ? 8 : 4, passed } },
      },
    });
  }

  const notifications = (userId: string) =>
    prisma.notification.findMany({ where: { userId }, orderBy: { createdAt: "asc" } });
  async function told(userId: string, type: string, count = 1) {
    let found: Awaited<ReturnType<typeof notifications>> = [];
    for (let n = 0; n < 100; n++) {
      found = (await notifications(userId)).filter((x) => x.type === type);
      if (found.length >= count) break;
      await new Promise((r) => setTimeout(r, 20));
    }
    expect(found).toHaveLength(count);
    return found;
  }
  async function notTold(userId: string, type: string) {
    await new Promise((r) => setTimeout(r, 150));
    expect((await notifications(userId)).filter((x) => x.type === type)).toHaveLength(0);
  }

  const zip = (extra = "") =>
    Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from(extra)]);

  /** A started stage: group 7AM1 published (Feb 1 - May 30), one protocolo in it, the clock inside. */
  async function scene() {
    const p1 = await periodo(2026, 1, "2026-01-19", "2026-06-12");
    const titular = await profesor("titular");
    const segui = await profesor("segui");
    const dir = await profesor("dir");
    const sin = await profesor("sin");
    const outsider = await profesor("outsider");
    const a = await alumno("2020630100");
    const b = await alumno("2020630101");
    const stranger = await alumno("2020630102");
    const prot = await approved({
      members: [a.id, b.id],
      directores: [dir.id],
      sinodales: [sin.id],
      periodoId: p1,
    });
    const admin = await loggedIn("rooty");
    const g = await admin.post("/api/admin/grupos", {
      code: "7AM1",
      stage: "tt_i",
      periodoId: p1,
      startsOn: "2026-02-01",
      endsOn: "2026-05-30",
      titularId: titular.id,
    });
    const placed = await admin.post(`/api/admin/grupos/${g.body.id}/protocolos`, {
      protocoloId: prot.id,
      seguimientoId: segui.id,
    });
    const ejecucionId = placed.body.ejecuciones[0].id as string;
    await admin.post(`/api/admin/grupos/${g.body.id}/publish`);
    await admin.put("/api/admin/clock", { date: "2026-03-02" });
    return {
      p1,
      titular,
      segui,
      dir,
      sin,
      outsider,
      a,
      b,
      stranger,
      prot,
      admin,
      grupoId: g.body.id as string,
      ejecucionId,
      base: `/api/canal/${ejecucionId}`,
    };
  }

  type Scene = Awaited<ReturnType<typeof scene>>;
  const publish = (s: Scene, who: Browser, over: object = {}) =>
    who.post(`${s.base}/items`, { title: "Entrega 1", body: "Suban su avance", ...over });

  describe("who is in the channel", () => {
    it("participants read it with their roles; strangers get a 404; personal only reads", async () => {
      const s = await scene();
      const roles = async (b: Browser) => (await b.get(s.base)).body.roles;
      expect(await roles(s.a.api)).toEqual(["alumno"]);
      expect(await roles(s.dir.api)).toEqual(["director"]);
      expect(await roles(s.sin.api)).toEqual(["sinodal"]);
      expect(await roles(s.segui.api)).toEqual(["profesor_seguimiento"]);
      expect(await roles(s.titular.api)).toEqual(["profesor_titular"]);
      expect((await s.stranger.api.get(s.base)).status).toBe(404);
      expect((await s.outsider.api.get(s.base)).status).toBe(404);

      const staff = await s.admin.get(s.base);
      expect(staff.status).toBe(200);
      expect(staff.body).toMatchObject({ roles: [], canPublish: false, open: true });
      expect(staff.body.ejecucion).toMatchObject({ grupo: { code: "7AM1" }, stage: "tt_i" });
      expect((await publish(s, s.admin)).status).toBe(403);

      // Who may publish: directores, seguimiento and titular; not alumnos or sinodales.
      const can = async (b: Browser) => (await b.get(s.base)).body.canPublish;
      expect([await can(s.dir.api), await can(s.segui.api), await can(s.titular.api)]).toEqual([
        true,
        true,
        true,
      ]);
      expect([await can(s.a.api), await can(s.sin.api)]).toEqual([true, false]);
      expect((await s.a.api.get(s.base)).body.canAssign).toBe(false);
      expect((await s.segui.api.get(s.base)).body.canAssign).toBe(true);
      // Alumnos publish announcements too (see the meetings tests), the sinodales never.
      expect((await publish(s, s.sin.api)).body.detail).toBe("not_allowed");
    });

    it("lists everyone with their roles, and photos only where the profile may be seen", async () => {
      const s = await scene();
      const png = Buffer.concat([
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        Buffer.from("photo"),
      ]);
      const photo = await s.dir.api.upload(png, "?kind=image", "dir.png");
      expect(
        (await s.dir.api.put("/api/profile/avatar", { archivoId: photo.body.id })).status,
      ).toBe(200);

      const canal = (await s.a.api.get(s.base)).body;
      const roles = canal.participants.map((p: { role: string }) => p.role);
      expect(roles).toEqual([
        "alumno",
        "alumno",
        "director",
        "sinodal",
        "profesor_seguimiento",
        "profesor_titular",
      ]);
      const dir = canal.participants.find((p: { role: string }) => p.role === "director");
      expect(dir.person.userId).toBe(s.dir.id);
      expect(dir.avatarId).toBe(photo.body.id);
      expect(canal.participants.filter((p: { avatarId: string | null }) => p.avatarId).length).toBe(
        1,
      );
      // Everyone of the stage sees the same list; personal sees it too.
      expect((await s.sin.api.get(s.base)).body.participants).toHaveLength(6);
      expect((await s.admin.get(s.base)).body.participants).toHaveLength(6);
      expect((await s.admin.get(s.base)).body.participants[2].avatarId).toBe(photo.body.id);

      // Authors of publications and comments carry the photo as well.
      const made = await publish(s, s.dir.api);
      expect(made.body.author).toMatchObject({ userId: s.dir.id, avatarId: photo.body.id });
      const commented = await s.a.api.post(`${s.base}/items/${made.body.id}/comments`, {
        body: "Gracias",
      });
      expect(commented.body.author).toMatchObject({ userId: s.a.id, avatarId: null });
      const again = (await s.b.api.get(s.base)).body.items[0];
      expect(again.author.avatarId).toBe(photo.body.id);
      expect(again.comments[0].author.avatarId).toBeNull();
    });

    it("every participant lists their channels, whatever the role", async () => {
      const s = await scene();
      const mine = async (b: Browser) => (await b.get("/api/canal")).body.items;
      for (const [b, role] of [
        [s.a.api, "alumno"],
        [s.dir.api, "director"],
        [s.sin.api, "sinodal"],
        [s.segui.api, "profesor_seguimiento"],
        [s.titular.api, "profesor_titular"],
      ] as const) {
        const items = await mine(b);
        expect(items).toHaveLength(1);
        expect(items[0]).toMatchObject({
          id: s.ejecucionId,
          state: "in_progress",
          stage: "tt_i",
          roles: [role],
          grupo: { code: "7AM1" },
          protocolo: { id: s.prot.id },
        });
      }
      expect(await mine(s.stranger.api)).toEqual([]);
      expect(await mine(s.outsider.api)).toEqual([]);
    });

    it("the titular reads their group and the way to each channel", async () => {
      const s = await scene();
      const detail = await s.titular.api.get(`/api/grupos/${s.grupoId}`);
      expect(detail.status).toBe(200);
      expect(detail.body.ejecuciones[0].id).toBe(s.ejecucionId);
      expect((await s.segui.api.get(`/api/grupos/${s.grupoId}`)).status).toBe(404);
      expect((await s.a.api.get(`/api/grupos/${s.grupoId}`)).status).toBe(403);
    });
  });

  describe("publications and visibility", () => {
    it("everyone sees a publication by default and the others are told", async () => {
      const s = await scene();
      const res = await publish(s, s.dir.api);
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({
        title: "Entrega 1",
        authorRole: "director",
        mine: true,
        visibleRoles: ["director", "sinodal", "profesor_seguimiento", "profesor_titular"],
        comments: [],
      });
      for (const b of [s.a.api, s.sin.api, s.segui.api, s.titular.api, s.admin]) {
        expect((await b.get(s.base)).body.items.map((i: { id: string }) => i.id)).toEqual([
          res.body.id,
        ]);
      }
      for (const id of [s.a.id, s.b.id, s.sin.id, s.segui.id, s.titular.id]) {
        const [n] = await told(id, "canal.item_published");
        expect(n!.url).toBe(`/canal/${s.ejecucionId}`);
      }
      await notTold(s.dir.id, "canal.item_published");
    });

    it("alumnos always see it; the author narrows or widens the audience at any time", async () => {
      const s = await scene();
      const item = (await publish(s, s.dir.api, { visibleRoles: ["director"] })).body;
      const ids = async (b: Browser) =>
        (await b.get(s.base)).body.items.map((i: { id: string }) => i.id);
      expect(await ids(s.a.api)).toEqual([item.id]);
      expect(await ids(s.dir.api)).toEqual([item.id]);
      expect(await ids(s.sin.api)).toEqual([]);
      expect(await ids(s.segui.api)).toEqual([]);
      expect(await ids(s.titular.api)).toEqual([]);
      await told(s.a.id, "canal.item_published");
      await notTold(s.sin.id, "canal.item_published");

      // Only the author changes it; the people who gain it are told, the others are not told twice.
      expect(
        (await s.segui.api.put(`${s.base}/items/${item.id}/visibility`, { roles: ["sinodal"] }))
          .status,
      ).toBe(404);
      expect(
        (await s.titular.api.put(`${s.base}/items/${item.id}/visibility`, { roles: [] })).status,
      ).toBe(404);
      const widened = await s.dir.api.put(`${s.base}/items/${item.id}/visibility`, {
        roles: ["sinodal", "profesor_titular"],
      });
      expect(widened.status).toBe(200);
      expect(widened.body.visibleRoles).toEqual(["sinodal", "profesor_titular"]);
      expect(await ids(s.sin.api)).toEqual([item.id]);
      expect(await ids(s.titular.api)).toEqual([item.id]);
      expect(await ids(s.segui.api)).toEqual([]);
      await told(s.sin.id, "canal.item_published");
      await told(s.titular.id, "canal.item_published");
      await told(s.a.id, "canal.item_published"); // still just the first one

      // The author sees their own even when they hide it from every role, including theirs.
      await s.dir.api.put(`${s.base}/items/${item.id}/visibility`, { roles: [] });
      expect(await ids(s.dir.api)).toEqual([item.id]);
      expect(await ids(s.sin.api)).toEqual([]);
      expect(await ids(s.a.api)).toEqual([item.id]);
    });

    it("the author edits and deletes their own publication; others cannot", async () => {
      const s = await scene();
      const item = (await publish(s, s.segui.api)).body;
      expect(
        (await s.dir.api.patch(`${s.base}/items/${item.id}`, { title: "X" })).body.detail,
      ).toBe("not_author");
      expect((await s.dir.api.del(`${s.base}/items/${item.id}`)).body.detail).toBe("not_author");
      const edited = await s.segui.api.patch(`${s.base}/items/${item.id}`, {
        title: "Nuevo título",
      });
      expect(edited.body).toMatchObject({ title: "Nuevo título" });
      expect(edited.body.editedAt).not.toBeNull();
      expect((await s.segui.api.patch(`${s.base}/items/${item.id}`, {})).status).toBe(400);
      expect((await publish(s, s.segui.api, { title: "  " })).status).toBe(400);
      expect((await s.segui.api.del(`${s.base}/items/${item.id}`)).status).toBe(204);
      expect((await s.a.api.get(s.base)).body.items).toEqual([]);
    });
  });

  describe("files", () => {
    it("documents are checked by content; attachments follow the visibility of the publication", async () => {
      const s = await scene();
      // zip, text and PDF are fine; random binary is not.
      const okZip = await s.dir.api.upload(zip("a"));
      expect(okZip.status).toBe(201);
      expect(okZip.body.contentType).toBe("application/zip");
      const okText = await s.dir.api.upload(Buffer.from("Hola\nmundo"), "?kind=document", "n.txt");
      expect(okText.body.contentType).toBe("text/plain");
      expect(
        (await s.dir.api.upload(Buffer.from("%PDF-1.7\n%%EOF"), "?kind=document", "a.pdf")).body
          .contentType,
      ).toBe("application/pdf");
      const bad = await s.dir.api.upload(Buffer.from([0x00, 0x01, 0x02, 0xff, 0xfe, 0x00]));
      expect(bad.status).toBe(400);
      expect((await s.dir.api.upload(zip("b"), "")).status).toBe(400); // still PDF-only by default

      const item = await publish(s, s.dir.api, {
        visibleRoles: ["sinodal"],
        archivoIds: [okZip.body.id, okText.body.id],
      });
      expect(item.status).toBe(201);
      expect(item.body.attachments.map((x: { id: string }) => x.id)).toEqual([
        okZip.body.id,
        okText.body.id,
      ]);

      const download = (b: Browser) => b.get(`/api/archivos/${okZip.body.id}`);
      for (const b of [s.a.api, s.sin.api, s.dir.api, s.admin]) {
        const res = await download(b);
        expect(res.status).toBe(200);
        expect(res.headers["content-disposition"]).toMatch(/^attachment/);
        expect(res.headers["x-content-type-options"]).toBe("nosniff");
      }
      // Hidden from the seguimiento and the titular, and from strangers.
      for (const b of [s.segui.api, s.titular.api, s.stranger.api, s.outsider.api]) {
        expect((await download(b)).status).toBe(404);
      }
      await s.dir.api.put(`${s.base}/items/${item.body.id}/visibility`, {
        roles: ["profesor_titular"],
      });
      expect((await download(s.titular.api)).status).toBe(200);
      expect((await download(s.sin.api)).status).toBe(404);

      // Files must be yours and unused; at most five.
      expect((await publish(s, s.dir.api, { archivoIds: [okZip.body.id] })).body.detail).toBe(
        "archivo_invalid",
      );
      const others = await s.segui.api.upload(zip("c"));
      expect((await publish(s, s.dir.api, { archivoIds: [others.body.id] })).body.detail).toBe(
        "archivo_invalid",
      );
      expect((await publish(s, s.dir.api, { archivoIds: [NO_ID] })).status).toBe(400);

      // Deleting the publication deletes its files.
      expect((await s.dir.api.del(`${s.base}/items/${item.body.id}`)).status).toBe(204);
      expect(
        await prisma.archivo.count({ where: { id: { in: [okZip.body.id, okText.body.id] } } }),
      ).toBe(0);
    });
  });

  describe("comments", () => {
    it("anyone who sees a publication comments; the author and earlier commenters are told", async () => {
      const s = await scene();
      const item = (await publish(s, s.dir.api, { visibleRoles: ["director", "sinodal"] })).body;
      const url = `${s.base}/items/${item.id}/comments`;

      const first = await s.a.api.post(url, { body: "¿Hasta cuándo?" });
      expect(first.status).toBe(201);
      expect(first.body).toMatchObject({ body: "¿Hasta cuándo?", mine: true, deleted: false });
      await told(s.dir.id, "canal.comment");
      await notTold(s.a.id, "canal.comment");

      expect((await s.sin.api.post(url, { body: "Yo también pregunto" })).status).toBe(201);
      expect((await s.dir.api.post(url, { body: "El viernes" })).status).toBe(201);
      // The alumno commented first: told of the later ones, as one grouped notification.
      const [grouped] = await told(s.a.id, "canal.comment");
      expect(grouped!.count).toBeGreaterThanOrEqual(1);
      await told(s.sin.id, "canal.comment");

      // Hidden from the seguimiento: no comments either.
      expect((await s.segui.api.post(url, { body: "hola" })).status).toBe(404);
      expect((await s.admin.post(url, { body: "hola" })).status).toBe(403);
      expect((await s.a.api.post(url, { body: " " })).status).toBe(400);
      expect(
        (await s.a.api.get(s.base)).body.items[0].comments.map((c: { body: string }) => c.body),
      ).toEqual(["¿Hasta cuándo?", "Yo también pregunto", "El viernes"]);

      // Own comments only: edit, then delete (a tombstone stays).
      const id = first.body.id as string;
      expect((await s.dir.api.patch(`${s.base}/comments/${id}`, { body: "x" })).body.detail).toBe(
        "not_author",
      );
      expect((await s.dir.api.del(`${s.base}/comments/${id}`)).body.detail).toBe("not_author");
      const edited = await s.a.api.patch(`${s.base}/comments/${id}`, { body: "¿Para cuándo?" });
      expect(edited.body).toMatchObject({ body: "¿Para cuándo?", edited: true });
      const removed = await s.a.api.del(`${s.base}/comments/${id}`);
      expect(removed.body).toMatchObject({ body: "", deleted: true, edited: false });
      expect((await s.a.api.patch(`${s.base}/comments/${id}`, { body: "y" })).body.detail).toBe(
        "comment_deleted",
      );
      expect((await s.a.api.get(s.base)).body.items[0].comments).toHaveLength(3);
    });

    it("a comment on a publication that gains visibility reaches its new audience too", async () => {
      const s = await scene();
      const item = (await publish(s, s.dir.api, { visibleRoles: [] })).body;
      await s.a.api.post(`${s.base}/items/${item.id}/comments`, { body: "ok" });
      await s.dir.api.put(`${s.base}/items/${item.id}/visibility`, {
        roles: ["profesor_seguimiento"],
      });
      const seen = (await s.segui.api.get(s.base)).body.items[0];
      expect(seen.comments).toHaveLength(1);
    });
  });

  describe("when the channel is closed", () => {
    it("reads stay open; writing needs a running stage inside the group's dates", async () => {
      const s = await scene();
      const item = (await publish(s, s.dir.api)).body;
      const comment = (await s.a.api.post(`${s.base}/items/${item.id}/comments`, { body: "hola" }))
        .body;

      await s.admin.put("/api/admin/clock", { date: "2026-06-01" }); // after the group's end
      const after = await s.a.api.get(s.base);
      expect(after.body.open).toBe(false);
      expect(after.body.items).toHaveLength(1);
      for (const res of [
        await publish(s, s.dir.api),
        await s.a.api.post(`${s.base}/items/${item.id}/comments`, { body: "tarde" }),
        await s.dir.api.patch(`${s.base}/items/${item.id}`, { title: "x" }),
        await s.dir.api.del(`${s.base}/items/${item.id}`),
        await s.a.api.del(`${s.base}/comments/${comment.id}`),
      ]) {
        expect(res.status).toBe(409);
        expect(res.body.detail).toBe("channel_closed");
      }
      // The audience can still be changed.
      expect(
        (await s.dir.api.put(`${s.base}/items/${item.id}/visibility`, { roles: ["sinodal"] }))
          .status,
      ).toBe(200);

      await s.admin.put("/api/admin/clock", { date: "2026-01-25" }); // before the group's start
      expect((await publish(s, s.dir.api)).body.detail).toBe("channel_closed");
      await s.admin.put("/api/admin/clock", { date: "2026-03-02" });
      expect((await publish(s, s.dir.api)).status).toBe(201);
    });

    it("a stage that has not started has an empty, read-only channel", async () => {
      const s = await scene();
      const g2 = await s.admin.post("/api/admin/grupos", {
        code: "7AM2",
        stage: "tt_i",
        periodoId: s.p1,
        startsOn: "2026-02-01",
        endsOn: "2026-05-30",
        titularId: s.titular.id,
      });
      const c = await alumno("2020630110");
      const second = await approved({ members: [c.id], directores: [s.dir.id], periodoId: s.p1 });
      const placed = await s.admin.post(`/api/admin/grupos/${g2.body.id}/protocolos`, {
        protocoloId: second.id,
        seguimientoId: s.segui.id,
      });
      const base = `/api/canal/${placed.body.ejecuciones[0].id}`;
      const view = await c.api.get(base);
      expect(view.body).toMatchObject({ open: false, items: [], chatId: null });
      expect((await s.dir.api.post(`${base}/items`, { title: "a", body: "b" })).body.detail).toBe(
        "channel_closed",
      );
    });
  });

  describe("chat", () => {
    it("the alumnos and directores share one conversation; the others do not see it", async () => {
      const s = await scene();
      const [fromA, fromB, fromDir, fromStaff] = await Promise.all([
        s.a.api.get(s.base),
        s.b.api.get(s.base),
        s.dir.api.get(s.base),
        s.admin.get(s.base),
      ]);
      const chatId = fromA.body.chatId as string;
      expect(chatId).toBeTruthy();
      expect([fromB.body.chatId, fromDir.body.chatId, fromStaff.body.chatId]).toEqual([
        chatId,
        chatId,
        chatId,
      ]);
      for (const b of [s.sin.api, s.segui.api, s.titular.api]) {
        expect((await b.get(s.base)).body.chatId).toBeNull();
      }
      const conversation = await prisma.conversation.findUniqueOrThrow({
        where: { id: chatId },
        include: { participants: true },
      });
      expect(conversation).toMatchObject({
        kind: "CHANNEL",
        originType: "ejecucion",
        originId: s.ejecucionId,
      });
      expect(conversation.participants.map((p) => p.userId).sort()).toEqual(
        [s.a.id, s.b.id, s.dir.id].sort(),
      );

      expect(
        (await s.a.api.post(`/api/conversations/${chatId}/messages`, { body: "Hola equipo" }))
          .status,
      ).toBe(201);
      expect(
        (await s.dir.api.post(`/api/conversations/${chatId}/messages`, { body: "Hola" })).status,
      ).toBe(201);
      expect(
        (await s.sin.api.post(`/api/conversations/${chatId}/messages`, { body: "?" })).status,
      ).toBe(404);
      expect((await s.sin.api.get(`/api/conversations/${chatId}`)).status).toBe(404);
      await told(s.b.id, "message.created");
    });
  });
  describe("assignments", () => {
    const task = (s: Scene, who: Browser, over: object = {}) =>
      publish(s, who, {
        kind: "assignment",
        title: "Avance 1",
        dueOn: "2026-03-10",
        maxPoints: 10,
        ...over,
      });

    it("is created with a maximum or a rubric, and only by those who publish", async () => {
      const s = await scene();
      expect((await task(s, s.a.api)).body.detail).toBe("not_allowed");
      expect((await task(s, s.segui.api, { maxPoints: undefined })).status).toBe(400);
      expect((await task(s, s.segui.api, { rubric: [{ title: "x", maxPoints: 3 }] })).status).toBe(
        400,
      );
      expect((await publish(s, s.segui.api, { title: "Aviso", maxPoints: 5 })).status).toBe(400);
      const plain = await task(s, s.segui.api);
      expect(plain.status).toBe(201);
      expect(plain.body).toMatchObject({
        kind: "assignment",
        assignment: { dueOn: "2026-03-10", maxPoints: 10, rubric: [], canSubmit: false },
      });
      const rubric = await task(s, s.segui.api, {
        maxPoints: undefined,
        rubric: [
          { title: "Contenido", maxPoints: 6 },
          { title: "Redacción", maxPoints: 4 },
        ],
      });
      expect(rubric.body.assignment.maxPoints).toBe(10);
      expect(rubric.body.assignment.rubric.map((c: { title: string }) => c.title)).toEqual([
        "Contenido",
        "Redacción",
      ]);
      // An alumno gets the right to hand in.
      const seen = (await s.a.api.get(s.base)).body.items;
      expect(seen[0].assignment.canSubmit).toBe(true);
      expect((await s.sin.api.get(s.base)).body.items[0].assignment.canSubmit).toBe(false);
      await told(s.a.id, "canal.item_published", 2);
    });

    it("the team hands in one work, replaceable until graded; late work is marked", async () => {
      const s = await scene();
      const t = (await task(s, s.segui.api)).body;
      const url = `${s.base}/items/${t.id}/submission`;
      expect((await s.a.api.put(url, {})).status).toBe(400);
      expect((await s.sin.api.put(url, { text: "x" })).body.detail).toBe("not_allowed");
      expect((await s.dir.api.put(url, { text: "x" })).body.detail).toBe("not_allowed");

      const file = await s.a.api.upload(zip("v1"));
      const first = await s.a.api.put(url, { text: "Primera versión", archivoIds: [file.body.id] });
      expect(first.status).toBe(200);
      expect(first.body.assignment.submission).toMatchObject({
        text: "Primera versión",
        late: false,
        submittedOn: "2026-03-02",
      });
      await told(s.segui.id, "canal.submitted");

      // The partner replaces it; the old file is gone, the team and author download the new one.
      const file2 = await s.b.api.upload(zip("v2"));
      const second = await s.b.api.put(url, { text: "Segunda", archivoIds: [file2.body.id] });
      expect(second.body.assignment.submission.attachments).toHaveLength(1);
      expect(second.body.assignment.submission.submittedBy.name).toBe("Alumno2020630101");
      expect(await prisma.archivo.findUnique({ where: { id: file.body.id } })).toBeNull();
      expect((await s.a.api.get(`/api/archivos/${file2.body.id}`)).status).toBe(200);
      expect((await s.segui.api.get(`/api/archivos/${file2.body.id}`)).status).toBe(200);
      expect((await s.sin.api.get(`/api/archivos/${file2.body.id}`)).status).toBe(404);
      // Others never see the submission.
      expect((await s.sin.api.get(s.base)).body.items[0].assignment.submission).toBeNull();
      expect((await s.dir.api.get(s.base)).body.items[0].assignment.submission).toBeNull();

      // Late: the day after the due date.
      await s.admin.put("/api/admin/clock", { date: "2026-03-11" });
      const late = await s.a.api.put(url, { text: "Tarde" });
      expect(late.body.assignment.submission).toMatchObject({
        late: true,
        submittedOn: "2026-03-11",
      });

      // Not an assignment.
      const note = (await publish(s, s.segui.api)).body;
      expect(
        (await s.a.api.put(`${s.base}/items/${note.id}/submission`, { text: "x" })).body.detail,
      ).toBe("not_assignment");
    });

    it("grades are per alumno, never above the maximum, private to each alumno, and lock the hand-in", async () => {
      const s = await scene();
      const t = (await task(s, s.segui.api)).body;
      const grades = `${s.base}/items/${t.id}/grades`;
      await s.a.api.put(`${s.base}/items/${t.id}/submission`, { text: "Trabajo" });

      expect(
        (await s.a.api.put(grades, { grades: [{ alumnoId: s.a.id, points: 10 }] })).body.detail,
      ).toBe("not_author");
      expect(
        (await s.titular.api.put(grades, { grades: [{ alumnoId: s.a.id, points: 10 }] })).body
          .detail,
      ).toBe("not_author");
      const over = await s.segui.api.put(grades, { grades: [{ alumnoId: s.a.id, points: 11 }] });
      expect(over.body.detail).toBe("grade_invalid");
      const outsider = await s.segui.api.put(grades, {
        grades: [{ alumnoId: s.stranger.id, points: 5 }],
      });
      expect(outsider.body.detail).toBe("grade_invalid");
      expect((await s.segui.api.put(grades, { grades: [{ alumnoId: s.a.id }] })).body.detail).toBe(
        "grade_invalid",
      );

      const ok = await s.segui.api.put(grades, {
        grades: [
          { alumnoId: s.a.id, points: 9, comment: "Bien" },
          { alumnoId: s.b.id, points: 7 },
        ],
      });
      expect(ok.status).toBe(200);
      expect(ok.body.assignment.grades.map((g: { points: number }) => g.points).sort()).toEqual([
        7, 9,
      ]);
      await told(s.a.id, "canal.graded");
      await told(s.b.id, "canal.graded");

      // Each alumno sees only their own grade; others none.
      const own = (await s.a.api.get(s.base)).body.items[0].assignment.grades;
      expect(own).toHaveLength(1);
      expect(own[0]).toMatchObject({ points: 9, comment: "Bien" });
      expect((await s.sin.api.get(s.base)).body.items[0].assignment.grades).toEqual([]);
      expect((await s.dir.api.get(s.base)).body.items[0].assignment.grades).toEqual([]);

      // Graded: the hand-in is locked, the author may still correct a grade (and the alumno is told).
      const locked = await s.a.api.put(`${s.base}/items/${t.id}/submission`, { text: "Otra" });
      expect(locked.body.detail).toBe("already_graded");
      expect((await s.a.api.get(s.base)).body.items[0].assignment.canSubmit).toBe(false);
      await s.segui.api.put(grades, { grades: [{ alumnoId: s.a.id, points: 10 }] });
      await told(s.a.id, "canal.graded", 2);
      await s.segui.api.put(grades, { grades: [{ alumnoId: s.a.id, points: 10 }] });
      await notTold(s.b.id, "canal.graded_extra");
      expect((await notifications(s.a.id)).filter((n) => n.type === "canal.graded")).toHaveLength(
        2,
      );
    });

    it("assignment grades lock outside the group's dates (the form too); final grades stay open", async () => {
      const s = await scene();
      const t = (await task(s, s.segui.api)).body;
      const grades = `${s.base}/items/${t.id}/grades`;
      const canGrade = async () =>
        (await s.segui.api.get(s.base)).body.items[0].assignment.canGrade;
      expect(await canGrade()).toBe(true);
      // After the group's end date (the stage still runs): no assignment grading, in the view or the server.
      await s.admin.put("/api/admin/clock", { date: "2026-06-05" });
      expect(await canGrade()).toBe(false);
      const late = await s.segui.api.put(grades, { grades: [{ alumnoId: s.a.id, points: 5 }] });
      expect(late.status).toBe(409);
      expect(late.body.detail).toBe("channel_closed");
      // The final grades are not tied to the dates: the titular can still close the stage.
      const res = await s.segui.api.put(`/api/ejecuciones/${s.ejecucionId}/resultados`, {
        grades: [{ alumnoId: s.a.id, seguimiento: 2 }],
      });
      expect(res.status).toBe(200);
      expect(res.body.canGradeSeguimiento).toBe(true);
      // Back inside the dates: open again.
      await s.admin.put("/api/admin/clock", { date: "2026-03-02" });
      expect(
        (await s.segui.api.put(grades, { grades: [{ alumnoId: s.a.id, points: 5 }] })).status,
      ).toBe(200);
    });

    it("a rubric grade is the sum of its criteria, each within its maximum", async () => {
      const s = await scene();
      const t = (
        await task(s, s.titular.api, {
          maxPoints: undefined,
          rubric: [
            { title: "Contenido", maxPoints: 6 },
            { title: "Redacción", maxPoints: 4 },
          ],
        })
      ).body;
      const [c1, c2] = t.assignment.rubric as { id: string }[];
      const grades = `${s.base}/items/${t.id}/grades`;
      const bad = (scores: object[], extra: object = {}) =>
        s.titular.api.put(grades, { grades: [{ alumnoId: s.a.id, scores, ...extra }] });
      expect(
        (
          await bad([
            { criterionId: c1!.id, points: 7 },
            { criterionId: c2!.id, points: 1 },
          ])
        ).body.detail,
      ).toBe("grade_invalid");
      expect((await bad([{ criterionId: c1!.id, points: 5 }])).body.detail).toBe("grade_invalid");
      expect(
        (
          await bad(
            [
              { criterionId: c1!.id, points: 5 },
              { criterionId: c2!.id, points: 1 },
            ],
            { points: 6 },
          )
        ).body.detail,
      ).toBe("grade_invalid");
      const ok = await bad([
        { criterionId: c1!.id, points: 5 },
        { criterionId: c2!.id, points: 3 },
      ]);
      expect(ok.status).toBe(200);
      expect(
        ok.body.assignment.grades.find(
          (g: { alumno: { userId: string } }) => g.alumno.userId === s.a.id,
        ),
      ).toMatchObject({ points: 8 });
      // Ungraded team members show up with no points.
      expect(
        ok.body.assignment.grades.find(
          (g: { alumno: { userId: string } }) => g.alumno.userId === s.b.id,
        ).points,
      ).toBeNull();
    });

    it("the due date can change; the day before it the alumnos who have not handed in are reminded once", async () => {
      const s = await scene();
      const t = (await task(s, s.segui.api, { dueOn: "2026-03-04" })).body;
      expect(
        (await s.segui.api.patch(`${s.base}/items/${t.id}`, { dueOn: "2026-03-03" })).body
          .assignment.dueOn,
      ).toBe("2026-03-03");
      const note = (await publish(s, s.segui.api)).body;
      expect(
        (await s.segui.api.patch(`${s.base}/items/${note.id}`, { dueOn: "2026-03-03" })).body
          .detail,
      ).toBe("not_assignment");

      const scanners = app.get(CanalScanners);
      await scanners.assignmentsDue(); // today is 03-02: due tomorrow
      await told(s.a.id, "canal.assignment_due");
      await told(s.b.id, "canal.assignment_due");
      await scanners.assignmentsDue();
      await events.idle();
      expect(
        (await notifications(s.a.id)).filter((n) => n.type === "canal.assignment_due"),
      ).toHaveLength(1);
      await notTold(s.segui.id, "canal.assignment_due");

      // A team that handed in is not reminded.
      const t2 = (await task(s, s.segui.api, { title: "Otra", dueOn: "2026-03-03" })).body;
      await s.a.api.put(`${s.base}/items/${t2.id}/submission`, { text: "Listo" });
      await scanners.assignmentsDue();
      await events.idle();
      expect(
        (await notifications(s.a.id)).filter((n) => n.type === "canal.assignment_due"),
      ).toHaveLength(1);
    });

    it("deleting an assignment removes its hand-in and files; a closed channel refuses hand-ins", async () => {
      const s = await scene();
      const t = (await task(s, s.segui.api)).body;
      const file = await s.a.api.upload(zip("w"));
      await s.a.api.put(`${s.base}/items/${t.id}/submission`, { archivoIds: [file.body.id] });
      expect((await s.segui.api.del(`${s.base}/items/${t.id}`)).status).toBe(204);
      expect(await prisma.archivo.findUnique({ where: { id: file.body.id } })).toBeNull();
      expect(await prisma.canalEntrega.count()).toBe(0);

      const t2 = (await task(s, s.segui.api)).body;
      await s.admin.put("/api/admin/clock", { date: "2026-06-01" });
      expect(
        (await s.a.api.put(`${s.base}/items/${t2.id}/submission`, { text: "x" })).body.detail,
      ).toBe("channel_closed");
    });
  });
  describe("alumnos publish, and meetings", () => {
    const meeting = (s: Scene, who: Browser, over: object = {}) =>
      publish(s, who, {
        kind: "meeting",
        title: "Revisión",
        heldOn: "2026-03-05",
        heldAt: "10:30",
        place: "Salón 3",
        invitedRoles: ["alumno", "director", "sinodal", "profesor_seguimiento", "profesor_titular"],
        ...over,
      });

    it("an alumno publishes announcements and meetings, narrows them, but not assignments", async () => {
      const s = await scene();
      const res = await publish(s, s.a.api, { title: "Dudas", visibleRoles: ["director"] });
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({
        authorRole: "alumno",
        mine: true,
        visibleRoles: ["director"],
      });
      // The partner sees it (alumnos always do), the director by audience, the others do not.
      expect((await s.b.api.get(s.base)).body.items).toHaveLength(1);
      expect((await s.dir.api.get(s.base)).body.items).toHaveLength(1);
      expect((await s.sin.api.get(s.base)).body.items).toHaveLength(0);
      expect((await s.titular.api.get(s.base)).body.items).toHaveLength(0);
      await told(s.b.id, "canal.item_published");
      await told(s.dir.id, "canal.item_published");

      const task = await publish(s, s.a.api, { kind: "assignment", maxPoints: 5 });
      expect(task.body.detail).toBe("not_allowed");
      expect((await meeting(s, s.sin.api)).body.detail).toBe("not_allowed");
      expect((await meeting(s, s.a.api)).status).toBe(201);
    });

    it("meetings need a day inside the group and a time; they can change, and the people are told", async () => {
      const s = await scene();
      expect((await meeting(s, s.dir.api, { heldAt: undefined })).status).toBe(400);
      expect((await meeting(s, s.dir.api, { invitedRoles: undefined })).status).toBe(400);
      expect((await meeting(s, s.dir.api, { invitedRoles: [] })).status).toBe(400);
      expect((await publish(s, s.dir.api, { invitedRoles: ["alumno"] })).status).toBe(400);
      expect((await meeting(s, s.dir.api, { heldAt: "25:00" })).status).toBe(400);
      expect((await meeting(s, s.dir.api, { heldOn: "2026-06-01" })).body.detail).toBe(
        "date_outside_group",
      );
      expect((await publish(s, s.dir.api, { heldAt: "10:00" })).status).toBe(400);
      const m = (await meeting(s, s.dir.api)).body;
      expect(m.meeting).toMatchObject({ heldOn: "2026-03-05", heldAt: "10:30", place: "Salón 3" });

      const url = `${s.base}/items/${m.id}`;
      expect((await s.dir.api.patch(url, { heldOn: "2026-07-01" })).body.detail).toBe(
        "date_outside_group",
      );
      expect((await s.a.api.patch(url, { heldAt: "11:00" })).body.detail).toBe("not_author");
      const moved = await s.dir.api.patch(url, { heldAt: "11:00", place: "Meet" });
      expect(moved.body.meeting).toMatchObject({ heldAt: "11:00", place: "Meet" });
      await told(s.a.id, "canal.meeting_changed");
      await told(s.sin.id, "canal.meeting_changed");
      await notTold(s.dir.id, "canal.meeting_changed");
      // Same values again: nobody is bothered.
      await s.dir.api.patch(url, { heldAt: "11:00" });
      await events.idle();
      expect(
        (await notifications(s.a.id)).filter((n) => n.type === "canal.meeting_changed"),
      ).toHaveLength(1);
      // Text only for an announcement.
      const note = (await publish(s, s.dir.api)).body;
      expect(
        (await s.dir.api.patch(`${s.base}/items/${note.id}`, { place: "x" })).body.detail,
      ).toBe("not_meeting");
    });

    it("attendance is recorded by the author, for alumnos and directores who see it, from the day it is held", async () => {
      const s = await scene();
      const m = (await meeting(s, s.segui.api, { invitedRoles: ["alumno", "director", "sinodal"] }))
        .body;
      const url = `${s.base}/items/${m.id}/attendance`;
      const marks = [
        { userId: s.a.id, status: "present" },
        { userId: s.b.id, status: "excused" },
        { userId: s.dir.id, status: "absent" },
      ];
      // Not yet held (clock is 03-02).
      expect((await s.segui.api.put(url, { marks })).body.detail).toBe("meeting_not_held");
      expect((await s.a.api.put(url, { marks })).body.detail).toBe("not_author");
      await s.admin.put("/api/admin/clock", { date: "2026-03-05" });
      expect(
        (await s.segui.api.put(url, { marks: [{ userId: s.segui.id, status: "present" }] })).body
          .detail,
      ).toBe("attendance_invalid");
      expect(
        (await s.segui.api.put(url, { marks: [{ userId: s.stranger.id, status: "present" }] })).body
          .detail,
      ).toBe("attendance_invalid");
      const ok = await s.segui.api.put(url, { marks });
      expect(ok.status).toBe(200);
      const byName = (att: { person: { userId: string }; status: string }[]) =>
        Object.fromEntries(att.map((x) => [x.person.userId, x.status]));
      expect(byName(ok.body.meeting.attendance)).toEqual({
        [s.a.id]: "present",
        [s.b.id]: "excused",
        [s.dir.id]: "absent",
        [s.sin.id]: null,
      });
      // Corrections are allowed; each person sees only their own line; others none.
      await s.segui.api.put(url, { marks: [{ userId: s.dir.id, status: "present" }] });
      const mine = (await s.dir.api.get(s.base)).body.items[0].meeting.attendance;
      expect(mine).toHaveLength(1);
      expect(mine[0]).toMatchObject({ role: "director", status: "present" });
      expect((await s.a.api.get(s.base)).body.items[0].meeting.attendance[0].status).toBe(
        "present",
      );
      expect(
        (await s.sin.api.get(s.base)).body.items[0].meeting.attendance.map(
          (x: { person: { userId: string }; status: string | null }) => [x.person.userId, x.status],
        ),
      ).toEqual([[s.sin.id, null]]);
      expect((await s.titular.api.get(s.base)).body.items).toEqual([]);
      expect((await s.segui.api.get(s.base)).body.items[0].meeting).toMatchObject({
        canMark: true,
      });
      expect((await s.a.api.get(s.base)).body.items[0].meeting.canMark).toBe(false);

      // Not a meeting.
      const note = (await publish(s, s.segui.api)).body;
      expect(
        (await s.segui.api.put(`${s.base}/items/${note.id}/attendance`, { marks })).body.detail,
      ).toBe("not_meeting");
    });

    it("the agenda lists my upcoming meetings, only those I see, and reminds the day before", async () => {
      const s = await scene();
      const near = (await meeting(s, s.dir.api, { title: "Cercana", heldOn: "2026-03-03" })).body;
      await meeting(s, s.dir.api, { title: "Lejana", heldOn: "2026-04-10", heldAt: "09:00" });
      await meeting(s, s.dir.api, {
        title: "Privada",
        heldOn: "2026-03-20",
        invitedRoles: ["director"],
      });
      const agenda = async (b: Browser) =>
        (await b.get("/api/agenda")).body.items.map((i: { title: string }) => i.title);
      // Alumnos always see it, the sinodal does not see the private one.
      // Only the invited (and the author) have it in their agenda.
      expect(await agenda(s.a.api)).toEqual(["Cercana", "Lejana"]);
      expect(await agenda(s.sin.api)).toEqual(["Cercana", "Lejana"]);
      expect(await agenda(s.dir.api)).toEqual(["Cercana", "Privada", "Lejana"]);
      expect(await agenda(s.stranger.api)).toEqual([]);
      expect((await s.a.api.get("/api/agenda")).body.items[0]).toMatchObject({
        itemId: near.id,
        heldOn: "2026-03-03",
        heldAt: "10:30",
        group: "7AM1",
        protocolo: { id: s.prot.id },
      });

      const scanners = app.get(CanalScanners);
      await scanners.meetingsDue(); // today 03-02: "Cercana" is tomorrow
      await told(s.a.id, "canal.meeting_due");
      await told(s.sin.id, "canal.meeting_due");
      await told(s.dir.id, "canal.meeting_due");
      await scanners.meetingsDue();
      await events.idle();
      expect(
        (await notifications(s.a.id)).filter((n) => n.type === "canal.meeting_due"),
      ).toHaveLength(1);
      await notTold(s.stranger.id, "canal.meeting_due");

      // Once the day has passed it leaves the agenda.
      await s.admin.put("/api/admin/clock", { date: "2026-03-04" });
      expect(await agenda(s.a.api)).toEqual(["Lejana"]);
    });

    it("the invitation is set at creation (any role) and can change; invitees answer whether they will attend", async () => {
      const s = await scene();
      const m = (await meeting(s, s.a.api, { invitedRoles: ["director", "profesor_titular"] }))
        .body;
      expect(m.meeting.invitedRoles).toEqual(["director", "profesor_titular"]);
      expect(m.visibleRoles).toEqual(["director", "profesor_titular"]);
      // Seen by the invited, by the alumnos (always) and by nobody else.
      expect((await s.titular.api.get(s.base)).body.items).toHaveLength(1);
      expect((await s.sin.api.get(s.base)).body.items).toHaveLength(0);
      expect((await s.segui.api.get(s.base)).body.items).toHaveLength(0);
      const url = `${s.base}/items/${m.id}`;
      // The audience of a meeting is its invitation.
      expect((await s.a.api.put(`${url}/visibility`, { roles: [] })).body.detail).toBe(
        "use_invitation",
      );

      // Answers: only the invited, and the author sees them all.
      expect((await s.sin.api.put(`${url}/rsvp`, { willAttend: true })).body.detail).toBe(
        "not_found",
      );
      expect((await s.a.api.put(`${url}/rsvp`, { willAttend: true })).body.detail).toBe(
        "not_allowed",
      );
      expect((await s.dir.api.put(`${url}/rsvp`, { willAttend: "yes" })).status).toBe(400);
      const yes = await s.dir.api.put(`${url}/rsvp`, { willAttend: true });
      expect(yes.status).toBe(200);
      expect(yes.body.meeting.canRsvp).toBe(true);
      await s.titular.api.put(`${url}/rsvp`, { willAttend: false });
      await s.dir.api.put(`${url}/rsvp`, { willAttend: false });
      const seen = (await s.a.api.get(s.base)).body.items[0].meeting.attendance;
      expect(
        Object.fromEntries(
          seen.map((x: { person: { userId: string }; willAttend: boolean }) => [
            x.person.userId,
            x.willAttend,
          ]),
        ),
      ).toEqual({ [s.dir.id]: false, [s.titular.id]: false });
      // The other invitee sees only their own line.
      expect((await s.dir.api.get(s.base)).body.items[0].meeting.attendance).toHaveLength(1);
      expect((await s.a.api.get(s.base)).body.items[0].meeting.canRsvp).toBe(false);

      // Inviting more people tells them; removing a role drops its answers.
      await s.a.api.patch(url, { invitedRoles: ["director", "sinodal"] });
      await told(s.sin.id, "canal.item_published");
      expect((await s.sin.api.get(s.base)).body.items).toHaveLength(1);
      expect((await s.titular.api.get(s.base)).body.items).toHaveLength(0);
      expect(await prisma.canalAsistencia.count({ where: { userId: s.titular.id } })).toBe(0);
      expect(await prisma.canalAsistencia.count({ where: { userId: s.dir.id } })).toBe(1);
      expect((await s.a.api.patch(url, { invitedRoles: [] })).status).toBe(400);

      // Marking attendance keeps their answers; after the day it is too late to answer.
      await s.admin.put("/api/admin/clock", { date: "2026-03-05" });
      expect((await s.dir.api.put(`${url}/rsvp`, { willAttend: true })).status).toBe(200);
      await s.a.api.put(`${url}/attendance`, { marks: [{ userId: s.dir.id, status: "present" }] });
      const line = (await s.dir.api.get(s.base)).body.items[0].meeting.attendance[0];
      expect(line).toMatchObject({ willAttend: true, status: "present" });
      await s.admin.put("/api/admin/clock", { date: "2026-03-06" });
      expect((await s.dir.api.put(`${url}/rsvp`, { willAttend: false })).body.detail).toBe(
        "meeting_held",
      );
      const note = (await publish(s, s.dir.api)).body;
      expect(
        (await s.dir.api.put(`${s.base}/items/${note.id}/rsvp`, { willAttend: true })).body.detail,
      ).toBe("not_meeting");
    });
  });
  describe("results and finalization", () => {
    const results = (s: Scene) => `/api/ejecuciones/${s.ejecucionId}/resultados`;
    const grade = (s: Scene, who: Browser, grades: object[]) => who.put(results(s), { grades });
    const finalize = (s: Scene, who: Browser) =>
      who.post(`/api/ejecuciones/${s.ejecucionId}/finalize`);
    /** Both parts for both alumnos: a gets 2 + 7 = 9, b gets 1 + 4 = 5. */
    async function gradeAll(s: Scene, a = [2, 7], b = [1, 4]) {
      await grade(s, s.segui.api, [
        { alumnoId: s.a.id, seguimiento: a[0] },
        { alumnoId: s.b.id, seguimiento: b[0] },
      ]);
      await grade(s, s.dir.api, [
        { alumnoId: s.a.id, presentation: a[1] },
        { alumnoId: s.b.id, presentation: b[1] },
      ]);
    }

    it("each person enters the part they own; only the right people see the lines", async () => {
      const s = await scene();
      const none = await s.segui.api.get(results(s));
      expect(none.body).toMatchObject({
        state: "in_progress",
        canGradeSeguimiento: true,
        canGradePresentation: false,
        canFinalize: false,
      });
      expect(none.body.lines).toHaveLength(2);
      expect((await s.dir.api.get(results(s))).body.canGradePresentation).toBe(true);
      expect((await s.titular.api.get(results(s))).body).toMatchObject({
        isTitular: true,
        canGradeSeguimiento: false,
        canFinalize: false,
      });

      // Ranges and ownership.
      const a = s.a.id;
      expect((await grade(s, s.segui.api, [{ alumnoId: a, seguimiento: 3 }])).status).toBe(400);
      expect((await grade(s, s.segui.api, [{ alumnoId: a, seguimiento: 1.5 }])).status).toBe(400);
      expect((await grade(s, s.dir.api, [{ alumnoId: a, presentation: 9 }])).status).toBe(400);
      expect((await grade(s, s.segui.api, [{ alumnoId: a }])).status).toBe(400);
      expect((await grade(s, s.segui.api, [{ alumnoId: a, presentation: 5 }])).body.detail).toBe(
        "not_allowed",
      );
      expect((await grade(s, s.dir.api, [{ alumnoId: a, seguimiento: 1 }])).body.detail).toBe(
        "not_allowed",
      );
      expect((await grade(s, s.titular.api, [{ alumnoId: a, seguimiento: 1 }])).body.detail).toBe(
        "not_allowed",
      );
      expect((await grade(s, s.a.api, [{ alumnoId: a, seguimiento: 2 }])).body.detail).toBe(
        "not_allowed",
      );
      expect(
        (await grade(s, s.segui.api, [{ alumnoId: s.stranger.id, seguimiento: 1 }])).body.detail,
      ).toBe("grade_invalid");
      expect((await grade(s, s.sin.api, [{ alumnoId: a, seguimiento: 1 }])).body.detail).toBe(
        "not_allowed",
      );
      expect((await grade(s, s.outsider.api, [{ alumnoId: a, seguimiento: 1 }])).status).toBe(404);

      await gradeAll(s);
      const seen = (await s.titular.api.get(results(s))).body;
      expect(seen.canFinalize).toBe(true);
      const line = (id: string) =>
        seen.lines.find((l: { alumno: { userId: string } }) => l.alumno.userId === id);
      expect(line(a)).toMatchObject({ seguimiento: 2, presentation: 7, finalGrade: null });
      // Corrections are possible until finalization.
      await grade(s, s.dir.api, [{ alumnoId: a, presentation: 8 }]);
      expect(
        (await s.admin.get(results(s))).body.lines.find(
          (l: { alumno: { userId: string } }) => l.alumno.userId === a,
        ).presentation,
      ).toBe(8);
      // The alumnos see nothing until it is final; the sinodal never.
      expect((await s.a.api.get(results(s))).body.lines).toEqual([]);
      expect((await s.sin.api.get(results(s))).body.lines).toEqual([]);
      expect((await s.stranger.api.get(results(s))).status).toBe(404);
    });

    it("only the titular finalizes, and only with every grade: pass moves on, fail leaves", async () => {
      const s = await scene();
      const chat = (await s.a.api.get(s.base)).body.chatId as string;
      expect(chat).toBeTruthy();
      expect((await finalize(s, s.titular.api)).body.detail).toBe("grades_missing");
      await grade(s, s.segui.api, [{ alumnoId: s.a.id, seguimiento: 2 }]);
      expect((await finalize(s, s.titular.api)).body.detail).toBe("grades_missing");
      await gradeAll(s);
      expect((await finalize(s, s.segui.api)).body.detail).toBe("not_allowed");
      expect((await finalize(s, s.dir.api)).body.detail).toBe("not_allowed");
      expect((await finalize(s, s.a.api)).body.detail).toBe("not_allowed");
      expect((await finalize(s, s.admin)).status).toBe(404);

      const done = await finalize(s, s.titular.api);
      expect(done.status).toBe(201);
      expect(done.body).toMatchObject({ state: "finalized", canFinalize: false });
      const byId = (id: string) =>
        done.body.lines.find((l: { alumno: { userId: string } }) => l.alumno.userId === id);
      expect(byId(s.a.id)).toMatchObject({ finalGrade: 9, passed: true });
      expect(byId(s.b.id)).toMatchObject({ finalGrade: 5, passed: false });

      // The protocolo waits for TT-II with the passer only; the failer is free.
      const prot = await prisma.protocolo.findUniqueOrThrow({
        where: { id: s.prot.id },
        include: { miembros: true, eventos: true },
      });
      expect(prot.state).toBe("AWAITING_START");
      const ended = Object.fromEntries(prot.miembros.map((m) => [m.alumnoId, m.endedAt !== null]));
      expect(ended).toEqual({ [s.a.id]: false, [s.b.id]: true });
      expect(prot.eventos.at(-1)).toMatchObject({
        kind: "stage_finalized",
        fromState: "TT_I",
        toState: "AWAITING_START",
      });
      const ej = await prisma.ejecucion.findUniqueOrThrow({ where: { id: s.ejecucionId } });
      expect(ej).toMatchObject({ state: "FINALIZED" });
      expect(ej.finalizedAt).not.toBeNull();
      expect((await prisma.conversation.findUniqueOrThrow({ where: { id: chat } })).state).toBe(
        "CLOSED",
      );

      // Locked: no more grades, no more finalization, the channel is read-only.
      expect(
        (await grade(s, s.segui.api, [{ alumnoId: s.a.id, seguimiento: 0 }])).body.detail,
      ).toBe("finalized");
      expect((await finalize(s, s.titular.api)).body.detail).toBe("finalized");
      expect((await publish(s, s.dir.api)).body.detail).toBe("channel_closed");
      expect((await s.a.api.get(s.base)).status).toBe(200);

      // Each alumno now sees their own result, nobody else's.
      const mine = (await s.b.api.get(results(s))).body.lines;
      expect(mine).toHaveLength(1);
      expect(mine[0]).toMatchObject({
        seguimiento: 1,
        presentation: 4,
        finalGrade: 5,
        passed: false,
      });
      for (const id of [s.a.id, s.b.id, s.dir.id, s.sin.id, s.segui.id]) {
        await told(id, "protocolo.stage_finalized");
      }
      await notTold(s.titular.id, "protocolo.stage_finalized");

      // The passer's protocolo can be placed in a TT-II group; the new track is still Normal.
      // (TT-II runs in a later period than TT-I.)
      const p2 = await periodo(2026, 2, "2026-08-03", "2026-12-18");
      const g = await s.admin.post("/api/admin/grupos", {
        code: "7AM2",
        stage: "tt_ii",
        periodoId: p2,
        startsOn: "2026-08-10",
        endsOn: "2026-12-04",
        titularId: s.titular.id,
      });
      expect(g.status).toBe(201);
      const placed = await s.admin.post(`/api/admin/grupos/${g.body.id}/protocolos`, {
        protocoloId: s.prot.id,
        seguimientoId: s.segui.id,
      });
      expect(placed.status).toBe(201);
    });

    it("when nobody passes, the protocolo closes and every member leaves", async () => {
      const s = await scene();
      await gradeAll(s, [0, 5], [1, 4]);
      const done = await finalize(s, s.titular.api);
      expect(done.body.lines.map((l: { passed: boolean }) => l.passed)).toEqual([false, false]);
      const prot = await prisma.protocolo.findUniqueOrThrow({
        where: { id: s.prot.id },
        include: { miembros: true },
      });
      expect(prot.state).toBe("CLOSED");
      expect(prot.miembros.every((m) => m.endedAt !== null)).toBe(true);
      // The channel stays readable for everyone, but the alumnos are no longer in a protocolo.
      expect((await s.a.api.get("/api/protocolos/mine")).body.protocolo).toBeNull();
      expect((await s.a.api.get("/api/canal")).body.items).toHaveLength(1);
    });

    it("six is the lowest passing grade", async () => {
      const s = await scene();
      await gradeAll(s, [0, 6], [2, 3]);
      const done = await finalize(s, s.titular.api);
      const by = (id: string) =>
        done.body.lines.find((l: { alumno: { userId: string } }) => l.alumno.userId === id);
      expect(by(s.a.id)).toMatchObject({ finalGrade: 6, passed: true });
      expect(by(s.b.id)).toMatchObject({ finalGrade: 5, passed: false });
    });

    it("the titular is reminded once when the group has ended and the stage is not finalized", async () => {
      const s = await scene();
      const scanners = app.get(SeguimientoScanners);
      await scanners.finalizeDue();
      await events.idle();
      expect(
        (await notifications(s.titular.id)).filter((n) => n.type === "seguimiento.finalize_due"),
      ).toHaveLength(0);

      await s.admin.put("/api/admin/clock", { date: "2026-06-02" });
      await scanners.finalizeDue();
      const [n] = await told(s.titular.id, "seguimiento.finalize_due");
      expect(n!.url).toBe(`/canal/${s.ejecucionId}`);
      await scanners.finalizeDue();
      await events.idle();
      expect(
        (await notifications(s.titular.id)).filter((x) => x.type === "seguimiento.finalize_due"),
      ).toHaveLength(1);
      await notTold(s.segui.id, "seguimiento.finalize_due");

      // Finalized stages are not reminded about.
      await gradeAll(s);
      await finalize(s, s.titular.api);
      await s.admin.put("/api/admin/clock", { date: "2026-06-03" });
      await scanners.finalizeDue();
      await events.idle();
      expect(
        (await notifications(s.titular.id)).filter((x) => x.type === "seguimiento.finalize_due"),
      ).toHaveLength(1);
    });
  });
  describe("live refresh", () => {
    it("every change tells the open pages of the people concerned (and personal) which topics changed", async () => {
      const s = await scene();
      const seen: { recipients: string[]; topics: string[] }[] = [];
      events.on((e) => {
        if (e.type === "data.changed") {
          seen.push({ recipients: e.recipients, topics: e.data.topics as string[] });
        }
      });
      const topicsFor = (topic: string) => seen.filter((x) => x.topics.includes(topic));

      // A publication in the channel: its participants, personal included, reload the channel.
      await publish(s, s.a.api);
      await events.idle();
      const [first] = topicsFor(`canal:${s.ejecucionId}`);
      expect(first).toBeDefined();
      for (const id of [s.a.id, s.b.id, s.dir.id, s.sin.id, s.segui.id, s.titular.id]) {
        expect(first!.recipients).toContain(id);
      }
      expect(first!.recipients).not.toContain(s.stranger.id);
      expect(first!.recipients).not.toContain(s.outsider.id);
      expect(first!.topics).toEqual(expect.arrayContaining(["canales", "agenda"]));

      // Grading, finalizing and everything that happens to the protocolo reload the other pages.
      seen.length = 0;
      await s.segui.api.put(`/api/ejecuciones/${s.ejecucionId}/resultados`, {
        grades: [{ alumnoId: s.a.id, seguimiento: 2 }],
      });
      expect(topicsFor(`canal:${s.ejecucionId}`)).toHaveLength(1);
      seen.length = 0;
      const moved = await s.admin.patch(`/api/admin/ejecuciones/${s.ejecucionId}`, {
        seguimientoId: s.outsider.id,
      });
      expect(moved.status).toBe(200);
      await events.idle();
      const proto = topicsFor(`protocolo:${s.prot.id}`);
      expect(proto.length).toBeGreaterThan(0);
      expect(proto[0]!.topics).toEqual(expect.arrayContaining(["protocolos", "grupos"]));
      expect(proto[0]!.recipients).toEqual(
        expect.arrayContaining([s.a.id, s.dir.id, s.titular.id]),
      );
    });
  });
  describe("personal's directory: accounts, alumnos, progress", () => {
    it("personal enables and disables profesores and alumnos, seeing their duties first", async () => {
      const s = await scene();
      const duties = (await s.admin.get(`/api/admin/users/${s.segui.id}/responsibilities`)).body
        .items;
      expect(duties).toEqual([
        expect.objectContaining({
          kind: "seguimiento",
          grupo: "7AM1",
          stage: "tt_i",
          ejecucionId: s.ejecucionId,
        }),
      ]);
      const kinds = async (id: string) =>
        (await s.admin.get(`/api/admin/users/${id}/responsibilities`)).body.items.map(
          (i: { kind: string }) => i.kind,
        );
      expect(await kinds(s.titular.id)).toEqual(["titular"]);
      expect(await kinds(s.dir.id)).toEqual(["director"]);
      expect(await kinds(s.sin.id)).toEqual(["sinodal"]);
      expect(await kinds(s.outsider.id)).toEqual([]);
      expect((await s.a.api.get(`/api/admin/users/${s.segui.id}/responsibilities`)).status).toBe(
        403,
      );

      const off = (id: string) =>
        s.admin.put(`/api/admin/users/${id}/status`, { status: "disabled" });
      const on = (id: string) => s.admin.put(`/api/admin/users/${id}/status`, { status: "active" });
      expect((await off(s.segui.id)).status).toBe(204);
      expect((await s.segui.api.get("/api/canal")).status).toBe(401);
      expect((await off(s.segui.id)).body.detail).toBe("invalid_transition");
      const list = (await s.admin.get("/api/admin/profesores")).body.items;
      expect(list.find((p: { userId: string }) => p.userId === s.segui.id).status).toBe("disabled");
      expect((await on(s.segui.id)).status).toBe(204);
      expect((await off(s.a.id)).status).toBe(204);
      expect((await on(s.a.id)).status).toBe(204);

      // Only profesores and alumnos, never yourself, and only personal.
      const rooty = (await s.admin.get("/api/auth/me")).body.id as string;
      expect((await off(rooty)).status).toBe(403);
      expect(
        (await s.a.api.put(`/api/admin/users/${s.b.id}/status`, { status: "disabled" })).status,
      ).toBe(403);
      expect(
        (await s.admin.put(`/api/admin/users/${s.b.id}/status`, { status: "gone" })).status,
      ).toBe(400);
    });

    it("the alumno list filters by name, boleta, state and track; the detail shows every attempt", async () => {
      const s = await scene();
      // c is a recovery student: a failed TT-II in the past.
      const c = await alumno("2020630200");
      await pastAttempt(c.id, "TT_II", false, s.p1, s.titular.id);
      const list = async (query = "") => (await s.admin.get(`/api/admin/alumnos${query}`)).body;
      const all = (await list()).items as { numeroBoleta: string; track: string }[];
      expect(all.map((x) => x.numeroBoleta).sort()).toEqual([
        "2020630100",
        "2020630101",
        "2020630102",
        "2020630200",
      ]);
      const names = async (query: string) =>
        ((await list(query)).items as { numeroBoleta: string }[]).map((x) => x.numeroBoleta).sort();
      expect(await names("?q=2020630101")).toEqual(["2020630101"]);
      expect(await names("?q=alumno2020630100")).toEqual(["2020630100"]);
      expect(await names("?q=alumna alumno20206301")).toEqual([
        "2020630100",
        "2020630101",
        "2020630102",
      ]);
      expect(await names("?track=recovery")).toEqual(["2020630200"]);
      expect(await names("?track=normal")).toEqual(["2020630100", "2020630101", "2020630102"]);
      expect(await names("?status=disabled")).toEqual([]);
      await s.admin.put(`/api/admin/users/${s.stranger.id}/status`, { status: "disabled" });
      expect(await names("?status=disabled")).toEqual(["2020630102"]);
      const paged = await list("?limit=2");
      expect(paged.items).toHaveLength(2);
      expect(paged.nextCursor).toBeTruthy();
      expect((await list(`?limit=2&after=${paged.nextCursor}`)).items).toHaveLength(2);

      const row = all.find((x) => x.numeroBoleta === "2020630100") as Record<string, unknown>;
      expect(row).toMatchObject({
        status: "active",
        track: "normal",
        stage: "tt_i",
        protocolo: { id: s.prot.id, state: "tt_i" },
      });
      expect(all.find((x) => x.numeroBoleta === "2020630200")).toMatchObject({
        track: "recovery",
        protocolo: null,
        stage: null,
      });

      // Progress: the running stage now, then its result after finalization.
      const before = (await s.admin.get(`/api/admin/alumnos/${s.a.id}`)).body;
      expect(before.attempts).toHaveLength(1);
      expect(before.attempts[0]).toMatchObject({
        stage: "tt_i",
        state: "in_progress",
        grupo: "7AM1",
        periodo: "2026/1",
        finalGrade: null,
      });
      await s.segui.api.put(`/api/ejecuciones/${s.ejecucionId}/resultados`, {
        grades: [
          { alumnoId: s.a.id, seguimiento: 2 },
          { alumnoId: s.b.id, seguimiento: 0 },
        ],
      });
      await s.dir.api.put(`/api/ejecuciones/${s.ejecucionId}/resultados`, {
        grades: [
          { alumnoId: s.a.id, presentation: 7 },
          { alumnoId: s.b.id, presentation: 2 },
        ],
      });
      await s.titular.api.post(`/api/ejecuciones/${s.ejecucionId}/finalize`);
      const after = (await s.admin.get(`/api/admin/alumnos/${s.a.id}`)).body;
      expect(after.attempts[0]).toMatchObject({
        state: "finalized",
        seguimiento: 2,
        presentation: 7,
        finalGrade: 9,
        passed: true,
        finalizedOn: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      });
      const failed = (await s.admin.get(`/api/admin/alumnos/${s.b.id}`)).body;
      expect(failed).toMatchObject({ protocolo: null, track: "normal" });
      expect(failed.attempts[0]).toMatchObject({ finalGrade: 2, passed: false });
      expect((await s.a.api.get("/api/admin/alumnos")).status).toBe(403);
      expect((await s.admin.get(`/api/admin/alumnos/${s.dir.id}`)).status).toBe(404);
    });
  });
  describe("reassigning people", () => {
    it("profiles are open to everyone signed in, inside the stage or not", async () => {
      const s = await scene();
      const profile = async (who: Browser, id: string) =>
        (await who.get(`/api/users/${id}/profile`)).status;
      for (const who of [s.segui, s.titular, s.dir, s.sin]) {
        expect(await profile(who.api, s.a.id)).toBe(200);
      }
      expect(await profile(s.a.api, s.b.id)).toBe(200);
      expect(await profile(s.outsider.api, s.a.id)).toBe(200);
      expect(await profile(s.stranger.api, s.a.id)).toBe(200);
      expect(await profile(s.admin, s.a.id)).toBe(200);
    });

    it("personal replaces the titular of a published group, with notices and an audit entry", async () => {
      const s = await scene();
      const put = (userId: string) =>
        s.admin.put(`/api/admin/grupos/${s.grupoId}/titular`, { titularId: userId });
      // The new titular cannot be someone who directs, evaluates or follows the protocolo.
      expect((await put(s.dir.id)).body.detail).toBe("titular_conflict");
      expect((await put(s.sin.id)).body.detail).toBe("titular_conflict");
      expect((await put(s.segui.id)).status).toBe(200);
      expect((await put(s.outsider.id)).status).toBe(200);

      const moved = await s.admin.get(`/api/admin/grupos/${s.grupoId}`);
      expect(moved.body.titular.userId).toBe(s.outsider.id);
      expect((await s.outsider.api.get(s.base)).body.roles).toEqual(["profesor_titular"]);
      expect((await s.titular.api.get(s.base)).status).toBe(404);
      await events.idle();
      const told = async (id: string, text: string) =>
        (await prisma.notification.findMany({ where: { userId: id } })).some((n) =>
          n.title.includes(text),
        );
      expect(await told(s.outsider.id, "Eres titular del grupo 7AM1")).toBe(true);
      expect(await told(s.titular.id, "Ya no eres titular del grupo 7AM1")).toBe(true);
      expect(
        await prisma.auditLog.count({ where: { action: "grupo.titular_replaced" } }),
      ).toBeGreaterThan(0);
      // Not a profesor, not personal, not once the stage is finalized.
      expect((await put(s.a.id)).status).toBeGreaterThanOrEqual(400);
      expect(
        (await s.a.api.put(`/api/admin/grupos/${s.grupoId}/titular`, { titularId: s.titular.id }))
          .status,
      ).toBe(403);
      await prisma.ejecucion.update({
        where: { id: s.ejecucionId },
        data: { state: "FINALIZED", finalizedAt: new Date() },
      });
      expect((await put(s.titular.id)).body.detail).toBe("finalized");
    });

    it("personal replaces a director until the protocolo closes", async () => {
      const s = await scene();
      const swap = (id: string, position = 1, userId = s.outsider.id) =>
        s.admin.put(`/api/protocolos/${id}/directores/${position}`, { type: "profesor", userId });
      // Not the titular, the seguimiento or a sinodal of this protocolo; not twice.
      expect((await swap(s.prot.id, 1, s.titular.id)).body.detail).toBe("director_conflict");
      expect((await swap(s.prot.id, 1, s.segui.id)).body.detail).toBe("director_conflict");
      expect((await swap(s.prot.id, 1, s.sin.id)).body.detail).toBe("director_conflict");
      expect((await swap(s.prot.id, 1, s.dir.id)).body.detail).toBe("director_duplicate");
      expect((await swap(s.prot.id, 2)).status).toBe(404);
      expect(
        (
          await s.a.api.put(`/api/protocolos/${s.prot.id}/directores/1`, {
            type: "profesor",
            userId: s.outsider.id,
          })
        ).status,
      ).toBe(403);

      expect((await swap(s.prot.id)).status).toBe(204);
      expect((await s.outsider.api.get(s.base)).body.roles).toEqual(["director"]);
      expect((await s.dir.api.get(s.base)).status).toBe(404);
      await events.idle();
      const told = async (id: string, text: string) =>
        (await prisma.notification.findMany({ where: { userId: id } })).some((n) =>
          n.title.includes(text),
        );
      expect(await told(s.outsider.id, "Te eligieron como director")).toBe(true);
      expect(await told(s.dir.id, "Ya no eres director")).toBe(true);
      expect(
        await prisma.auditLog.count({ where: { action: "protocolo.director_replaced" } }),
      ).toBe(1);

      await prisma.protocolo.update({ where: { id: s.prot.id }, data: { state: "CLOSED" } });
      expect((await swap(s.prot.id, 1, s.dir.id)).body.detail).toBe("not_replaceable");
    });
  });
});
