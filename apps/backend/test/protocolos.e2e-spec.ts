import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import type { App } from "supertest/types";
import { ARCHIVO_FIELD, CSRF_HEADER } from "@CATT_System/contracts";
import { AppModule } from "../src/app.module.js";
import { configureApp } from "../src/app.setup.js";
import { IdentityService } from "../src/domain/identity/index.js";
import { DomainEvents } from "../src/shared/events/index.js";
import { SchedulerService } from "../src/shared/scheduler/index.js";
import { PrismaService } from "../src/prisma/prisma.service.js";

const PASS = "purple turtle sandwich";
const NO_ID = "0198f0a2-0000-7000-8000-000000000000";
const pdf = (extra = "") => Buffer.from(`%PDF-1.7\n${extra}\n%%EOF`);

// 2026/1 runs Jan 19 - Jun 12 with its registration window on Feb 16-27.
const IN_WINDOW = "2026-02-20";
const OUT_OF_WINDOW = "2026-04-01";
const IN_GAP = "2026-07-01";

describe("Protocolos: drafts, members, directores, submit (e2e)", () => {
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
    await prisma.$executeRaw`TRUNCATE users, archivos, periodos, simulated_clock, audit_log, login_throttle, session, altcha_used_challenge RESTART IDENTITY CASCADE`;
    await identity.createPersonalCatt("cli:test", {
      name: "Root",
      lastName: "Admin",
      username: "rooty",
      password: PASS,
    });
  });

  /** Notifications are written by event handlers right after the response: wait for them. */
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
  /** Nothing else arrives: give late handlers a moment, then look. */
  async function notTold(userId: string, type: string) {
    await new Promise((r) => setTimeout(r, 150));
    expect((await notifications(userId)).filter((x) => x.type === type)).toHaveLength(0);
  }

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
      patch: (url: string, body: object = {}) =>
        agent.patch(url).set(CSRF_HEADER, token).send(body),
      del: (url: string) => agent.delete(url).set(CSRF_HEADER, token),
      upload: (content: Buffer, name = "formato.pdf", query = "") =>
        agent
          .post(`/api/archivos${query}`)
          .set(CSRF_HEADER, token)
          .attach(ARCHIVO_FIELD, content, name),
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
    const admin = await asAdmin();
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

  /** A director_externo with an active account (as if approved earlier). */
  async function externo(username: string, cedula = "1234567") {
    const user = await prisma.user.create({
      data: {
        name: "Eva",
        lastName: "Externa",
        type: "DIRECTOR_EXTERNO",
        emails: {
          create: { email: `${username}@example.com`, isPrimary: true, label: "Principal" },
        },
        account: { create: { username, status: "ACTIVE" } },
      },
    });
    const file = (n: string) =>
      prisma.archivo.create({
        data: {
          key: `test/${username}-${n}`,
          filename: `${n}.pdf`,
          size: 10,
          sha256: "0",
          uploadedById: user.id,
        },
      });
    await prisma.directorExterno.create({
      data: {
        userId: user.id,
        cedula,
        cvId: (await file("cv")).id,
        cedulaFileId: (await file("cedula")).id,
      },
    });
    return user.id;
  }

  /** 2026/1 with its registration window; limits as given. */
  async function calendar(maxDirectores = 5, maxSinodales = 3) {
    const admin = await asAdmin();
    const p = await admin.post("/api/admin/periodos", {
      year: 2026,
      term: 1,
      startsOn: "2026-01-19",
      endsOn: "2026-06-12",
      maxDirectoresPorProfesor: maxDirectores,
      maxSinodalesPorProfesor: maxSinodales,
    });
    expect(p.status).toBe(201);
    await admin.post(`/api/admin/periodos/${p.body.id}/events`, {
      title: "Registro",
      kind: "registration",
      startsOn: "2026-02-16",
      endsOn: "2026-02-27",
    });
    return {
      periodoId: p.body.id as string,
      at: (date: string) => admin.put("/api/admin/clock", { date }),
    };
  }

  const draft = async (b: Browser, title = "Sistema de riego") => {
    const res = await b.post("/api/protocolos", { title });
    expect(res.status).toBe(201);
    return res.body as { id: string };
  };

  /** A draft that satisfies every submit guard. */
  async function readyDraft(owner: Browser, director: string) {
    const d = await draft(owner);
    await owner.patch(`/api/protocolos/${d.id}`, { description: "Riego con sensores" });
    const file = await owner.upload(pdf("proposal"));
    expect(
      (await owner.put(`/api/protocolos/${d.id}/formato`, { archivoId: file.body.id })).status,
    ).toBe(200);
    const set = await owner.put(`/api/protocolos/${d.id}/directores`, {
      directores: [{ type: "profesor", userId: director }],
    });
    expect(set.status).toBe(200);
    return d;
  }

  describe("drafts", () => {
    it("a student starts one draft, becomes its member, and cannot start another", async () => {
      const ana = await alumno("2020630001");
      const d = await draft(ana.api);

      const mine = await ana.api.get("/api/protocolos/mine");
      expect(mine.body.protocolo).toMatchObject({
        id: d.id,
        state: "draft",
        isMember: true,
        canEdit: true,
        miembros: [{ numeroBoleta: "2020630001" }],
      });
      const second = await ana.api.post("/api/protocolos", { title: "Otro" });
      expect(second.status).toBe(409);
      expect(second.body.detail).toBe("already_in_protocolo");
      expect((await ana.api.post("/api/protocolos", { title: "  " })).status).toBe(400);
      expect(await prisma.protocolo.count()).toBe(1);
    });

    it("two simultaneous drafts by one student: exactly one is created", async () => {
      const ana = await alumno("2020630001");
      const [a, b] = await Promise.all([
        ana.api.post("/api/protocolos", { title: "Uno" }),
        ana.api.post("/api/protocolos", { title: "Dos" }),
      ]);
      expect([a.status, b.status].sort()).toEqual([201, 409]);
      expect(await prisma.protocoloMiembro.count()).toBe(1);
    });

    it("only alumnos start drafts; mine is empty without one", async () => {
      const prof = await profesor("prof.uno");
      expect((await prof.api.post("/api/protocolos", { title: "X" })).status).toBe(403);
      const ana = await alumno("2020630001");
      expect((await ana.api.get("/api/protocolos/mine")).body).toEqual({ protocolo: null });
    });

    it("edits title and description; strangers see nothing, personal sees everything", async () => {
      const ana = await alumno("2020630001");
      const beto = await alumno("2020630002", "Beto");
      const d = await draft(ana.api);

      const res = await ana.api.patch(`/api/protocolos/${d.id}`, {
        title: "Nuevo",
        description: "  Texto  ",
      });
      expect(res.body).toMatchObject({ title: "Nuevo", description: "Texto" });
      expect((await ana.api.patch(`/api/protocolos/${d.id}`, {})).status).toBe(400);

      expect((await beto.api.get(`/api/protocolos/${d.id}`)).status).toBe(404);
      expect((await beto.api.patch(`/api/protocolos/${d.id}`, { title: "Hack" })).status).toBe(404);
      expect((await (await asAdmin()).get(`/api/protocolos/${d.id}`)).status).toBe(200);
      expect((await ana.api.get(`/api/protocolos/${NO_ID}`)).status).toBe(404);
    });
  });

  describe("members and invitations", () => {
    it("people carry their photo: everyone signed in may see it", async () => {
      const png = Buffer.concat([
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        Buffer.from("photo"),
      ]);
      const photo = async (who: { api: Browser }, extra: string) => {
        const up = await who.api.upload(
          Buffer.concat([png, Buffer.from(extra)]),
          "f.png",
          "?kind=image",
        );
        expect((await who.api.put("/api/profile/avatar", { archivoId: up.body.id })).status).toBe(
          200,
        );
        return up.body.id as string;
      };
      const ana = await alumno("2020630001");
      await alumno("2020630003", "Carla").then((c) => photo(c, "c"));
      const dir = await profesor("prof.dir");
      const anaPhoto = await photo(ana, "a");
      const dirPhoto = await photo(dir, "d");
      const d = await readyDraft(ana.api, dir.id);

      const detail = (await ana.api.get(`/api/protocolos/${d.id}`)).body;
      expect(detail.miembros[0].avatarId).toBe(anaPhoto);
      expect(detail.directores[0].avatarId).toBe(dirPhoto);
      // Profiles are open to everyone signed in, so an alumno outside the team shows theirs too.
      const found = (await ana.api.get("/api/protocolos/alumnos?q=2020630003")).body.items;
      expect(found).toHaveLength(1);
      expect(found[0].avatarId).toBeTruthy();
      // Personal sees every photo.
      const staff = await asAdmin();
      expect((await staff.get(`/api/protocolos/${d.id}`)).body.miembros[0].avatarId).toBe(anaPhoto);
      expect((await staff.get("/api/protocolos")).body.items[0].miembros[0].avatarId).toBe(
        anaPhoto,
      );
    });

    it("finds students by boleta or name, hiding the ones already in a protocolo", async () => {
      const ana = await alumno("2020630001");
      const beto = await alumno("2020630002", "Beto");
      await alumno("2020630003", "Carla");
      await draft(beto.api);

      const byBoleta = await ana.api.get("/api/protocolos/alumnos?q=2020630");
      expect(byBoleta.body.items.map((a: { numeroBoleta: string }) => a.numeroBoleta)).toEqual([
        "2020630003",
      ]);
      const byName = await ana.api.get("/api/protocolos/alumnos?q=carla alu");
      expect(byName.body.items).toHaveLength(1);
      expect((await ana.api.get("/api/protocolos/alumnos?q=ab")).status).toBe(400);
    });

    it("an invitation must be accepted; accepting joins the team", async () => {
      const ana = await alumno("2020630001");
      const beto = await alumno("2020630002", "Beto");
      const d = await draft(ana.api);

      expect(
        (await ana.api.post(`/api/protocolos/${d.id}/invitations`, { alumnoId: beto.id })).status,
      ).toBe(204);
      const again = await ana.api.post(`/api/protocolos/${d.id}/invitations`, {
        alumnoId: beto.id,
      });
      expect(again.body.detail).toBe("already_invited");
      expect((await ana.api.get(`/api/protocolos/${d.id}`)).body.invitaciones).toHaveLength(1);

      const received = await beto.api.get("/api/protocolos/invitations");
      expect(received.body.items).toMatchObject([{ protocoloId: d.id, title: "Sistema de riego" }]);
      // Not a member yet: cannot see the draft.
      expect((await beto.api.get(`/api/protocolos/${d.id}`)).status).toBe(404);

      expect((await beto.api.post(`/api/protocolos/${d.id}/invitations/accept`)).status).toBe(204);
      const team = await ana.api.get(`/api/protocolos/${d.id}`);
      expect(team.body.miembros).toHaveLength(2);
      expect(team.body.invitaciones).toHaveLength(0);
      expect((await beto.api.get("/api/protocolos/mine")).body.protocolo.id).toBe(d.id);
    });

    it("any member can cancel an invitation; the invitee can reject one", async () => {
      const ana = await alumno("2020630001");
      const beto = await alumno("2020630002", "Beto");
      const carla = await alumno("2020630003", "Carla");
      const d = await draft(ana.api);
      await ana.api.post(`/api/protocolos/${d.id}/invitations`, { alumnoId: beto.id });
      await ana.api.post(`/api/protocolos/${d.id}/invitations`, { alumnoId: carla.id });
      await beto.api.post(`/api/protocolos/${d.id}/invitations/accept`);

      // Beto (now a member) cancels Carla's invitation.
      expect((await beto.api.del(`/api/protocolos/${d.id}/invitations/${carla.id}`)).status).toBe(
        204,
      );
      expect((await carla.api.get("/api/protocolos/invitations")).body.items).toHaveLength(0);
      expect(
        (await beto.api.del(`/api/protocolos/${d.id}/invitations/${carla.id}`)).body.detail,
      ).toBe("no_invitation");

      await ana.api.post(`/api/protocolos/${d.id}/invitations`, { alumnoId: carla.id });
      expect((await carla.api.post(`/api/protocolos/${d.id}/invitations/reject`)).status).toBe(204);
      expect((await carla.api.post(`/api/protocolos/${d.id}/invitations/reject`)).status).toBe(404);
    });

    it("being in a protocolo rejects the student's other invitations and blocks new ones", async () => {
      const ana = await alumno("2020630001");
      const luis = await alumno("2020630004", "Luis");
      const beto = await alumno("2020630002", "Beto");
      const carla = await alumno("2020630003", "Carla");
      const first = await draft(ana.api, "Uno");
      const second = await draft(luis.api, "Dos");
      await ana.api.post(`/api/protocolos/${first.id}/invitations`, { alumnoId: beto.id });
      await luis.api.post(`/api/protocolos/${second.id}/invitations`, { alumnoId: beto.id });
      await ana.api.post(`/api/protocolos/${first.id}/invitations`, { alumnoId: carla.id });

      // Beto accepts the first one: the second invitation disappears.
      await beto.api.post(`/api/protocolos/${first.id}/invitations/accept`);
      expect((await beto.api.get("/api/protocolos/invitations")).body.items).toHaveLength(0);
      expect((await luis.api.get(`/api/protocolos/${second.id}`)).body.invitaciones).toHaveLength(
        0,
      );

      // Carla starts her own draft: Ana's invitation disappears, and she cannot be invited again.
      await draft(carla.api, "Tres");
      expect((await ana.api.get(`/api/protocolos/${first.id}`)).body.invitaciones).toHaveLength(0);
      const blocked = await luis.api.post(`/api/protocolos/${second.id}/invitations`, {
        alumnoId: carla.id,
      });
      expect(blocked.body.detail).toBe("target_in_protocolo");
      const unknown = await luis.api.post(`/api/protocolos/${second.id}/invitations`, {
        alumnoId: NO_ID,
      });
      expect(unknown.body.detail).toBe("target_not_found");
    });

    it("members leave drafts; the last one confirms and the draft is deleted with its file", async () => {
      const ana = await alumno("2020630001");
      const beto = await alumno("2020630002", "Beto");
      const d = await draft(ana.api);
      await ana.api.post(`/api/protocolos/${d.id}/invitations`, { alumnoId: beto.id });
      await beto.api.post(`/api/protocolos/${d.id}/invitations/accept`);
      const file = await ana.api.upload(pdf("x"));
      await ana.api.put(`/api/protocolos/${d.id}/formato`, { archivoId: file.body.id });

      // The original proposer leaves: the draft stays with Beto.
      expect((await ana.api.post(`/api/protocolos/${d.id}/leave`)).body).toEqual({
        deleted: false,
      });
      expect((await ana.api.get(`/api/protocolos/${d.id}`)).status).toBe(404);
      expect((await beto.api.get(`/api/protocolos/${d.id}`)).body.miembros).toHaveLength(1);
      // Ana is free to start another one.
      await draft(ana.api, "Nuevo");

      const warned = await beto.api.post(`/api/protocolos/${d.id}/leave`);
      expect(warned.status).toBe(409);
      expect(warned.body.detail).toBe("last_member");
      expect(await prisma.protocolo.count({ where: { id: d.id } })).toBe(1);

      const gone = await beto.api.post(`/api/protocolos/${d.id}/leave`, { confirm: true });
      expect(gone.body).toEqual({ deleted: true });
      expect(await prisma.protocolo.count({ where: { id: d.id } })).toBe(0);
      expect(await prisma.archivo.count()).toBe(0);
    });
  });

  describe("formato", () => {
    it("members attach a PDF; replacing it deletes the old one; files of others are refused", async () => {
      const ana = await alumno("2020630001");
      const beto = await alumno("2020630002", "Beto");
      const prof = await profesor("prof.uno");
      const d = await draft(ana.api);

      const first = await ana.api.upload(pdf("one"));
      const set = await ana.api.put(`/api/protocolos/${d.id}/formato`, {
        archivoId: first.body.id,
      });
      expect(set.body.formato).toMatchObject({ id: first.body.id });

      const foreign = await beto.api.upload(pdf("beto"));
      const refused = await ana.api.put(`/api/protocolos/${d.id}/formato`, {
        archivoId: foreign.body.id,
      });
      expect(refused.body.detail).toBe("archivo_invalid");
      expect(
        (await ana.api.put(`/api/protocolos/${d.id}/formato`, { archivoId: NO_ID })).status,
      ).toBe(400);

      const second = await ana.api.upload(pdf("two"));
      await ana.api.put(`/api/protocolos/${d.id}/formato`, { archivoId: second.body.id });
      expect(await prisma.archivo.findUnique({ where: { id: first.body.id } })).toBeNull();
      expect((await ana.api.get(`/api/archivos/${first.body.id}`)).status).toBe(404);

      // Teammates and directores can download it; strangers cannot.
      await ana.api.put(`/api/protocolos/${d.id}/directores`, { directores: [] });
      expect((await beto.api.get(`/api/archivos/${second.body.id}`)).status).toBe(404);
      await (await calendar()).at(IN_WINDOW);
      await ana.api.put(`/api/protocolos/${d.id}/directores`, {
        directores: [{ type: "profesor", userId: prof.id }],
      });
      expect((await prof.api.get(`/api/archivos/${second.body.id}`)).status).toBe(200);
    });
  });

  describe("directores", () => {
    it("picks one or two profesores; an externo needs a profesor; no repeats; replaces the list", async () => {
      const cal = await calendar();
      await cal.at(IN_WINDOW);
      const ana = await alumno("2020630001");
      const p1 = await profesor("prof.uno");
      const p2 = await profesor("prof.dos");
      const ext = await externo("ext.uno");
      const d = await draft(ana.api);
      const put = (directores: object[]) =>
        ana.api.put(`/api/protocolos/${d.id}/directores`, { directores });

      const two = await put([
        { type: "profesor", userId: p1.id },
        { type: "profesor", userId: p2.id },
      ]);
      expect(two.body.directores.map((x: { userId: string }) => x.userId)).toEqual([p1.id, p2.id]);

      expect(
        (
          await put([
            { type: "profesor", userId: p1.id },
            { type: "profesor", userId: p1.id },
          ])
        ).body.detail,
      ).toBe("directores_invalid");
      expect((await put([{ type: "externo", userId: ext }])).body.detail).toBe(
        "directores_invalid",
      );
      expect(
        (
          await put([
            { type: "externo", userId: ext },
            { type: "externo", userId: ext },
          ])
        ).status,
      ).toBe(400);
      expect(
        (
          await put([
            { type: "profesor", userId: p1.id },
            { type: "profesor", userId: p2.id },
            { type: "externo", userId: ext },
          ])
        ).status,
      ).toBe(400);

      const mixed = await put([
        { type: "externo", userId: ext },
        { type: "profesor", userId: p2.id },
      ]);
      expect(mixed.status).toBe(200);
      expect(mixed.body.directores.map((x: { type: string }) => x.type)).toEqual([
        "externo",
        "profesor",
      ]);
      // A user of the wrong kind or without an account is not a director.
      expect((await put([{ type: "profesor", userId: ana.id }])).body.detail).toBe(
        "director_not_found",
      );
      expect((await put([{ type: "profesor", userId: NO_ID }])).status).toBe(404);
      expect((await put([])).body.directores).toEqual([]);
    });

    it("directores can be picked at any time; the limit is only a hint, checked at submission and counting submitted protocolos", async () => {
      const cal = await calendar(1);
      await cal.at(IN_WINDOW);
      const ana = await alumno("2020630001");
      const beto = await alumno("2020630002", "Beto");
      const popular = await profesor("prof.popular");
      const a = await readyDraft(ana.api, popular.id);
      const b = await readyDraft(beto.api, popular.id);

      // Drafts do not count: nobody is "full" and both picked the same profesor.
      const choices = await beto.api.get("/api/protocolos/directores/profesores");
      expect(choices.body.periodoLabel).toBe("2026/1");
      expect(choices.body.items.map((p: { atLimit: boolean }) => p.atLimit)).toEqual([false]);

      // The first to submit takes the only place; the second is refused and stays a draft.
      expect((await ana.api.post(`/api/protocolos/${a.id}/submit`)).status).toBe(201);
      const refused = await beto.api.post(`/api/protocolos/${b.id}/submit`);
      expect(refused.status).toBe(409);
      expect(refused.body.detail).toBe("profesor_at_limit");
      expect(
        (await beto.api.get("/api/protocolos/directores/profesores")).body.items[0].atLimit,
      ).toBe(true);

      // Beto can change the director and submit.
      const other = await profesor("prof.libre");
      expect(
        (
          await beto.api.put(`/api/protocolos/${b.id}/directores`, {
            directores: [{ type: "profesor", userId: other.id }],
          })
        ).status,
      ).toBe(200);
      expect((await beto.api.post(`/api/protocolos/${b.id}/submit`)).status).toBe(201);

      // A finished protocolo frees the place.
      await prisma.protocolo.update({ where: { id: a.id }, data: { state: "CLOSED" } });
      expect(
        (await beto.api.get("/api/protocolos/directores/profesores")).body.items.map(
          (p: { atLimit: boolean }) => p.atLimit,
        ),
      ).toEqual([false, false]);
    });

    it("directores can be picked with no current period; submitting still needs one", async () => {
      const cal = await calendar();
      await cal.at(IN_GAP);
      const ana = await alumno("2020630001");
      const prof = await profesor("prof.uno");
      const d = await draft(ana.api);

      const choices = await ana.api.get("/api/protocolos/directores/profesores");
      expect(choices.body.periodoLabel).toBeNull();
      const res = await ana.api.put(`/api/protocolos/${d.id}/directores`, {
        directores: [{ type: "profesor", userId: prof.id }],
      });
      expect(res.status).toBe(200);
    });
  });

  describe("submit", () => {
    it("checks everything in turn, then sends the protocolo to the format check", async () => {
      const cal = await calendar();
      const ana = await alumno("2020630001");
      const beto = await alumno("2020630002", "Beto");
      const prof = await profesor("prof.uno");
      const d = await draft(ana.api);
      const submit = () => ana.api.post(`/api/protocolos/${d.id}/submit`);

      // Outside the registration window, and in a gap.
      await cal.at(OUT_OF_WINDOW);
      expect((await submit()).body.detail).toBe("outside_window");
      await cal.at(IN_GAP);
      expect((await submit()).body.detail).toBe("outside_window");

      await cal.at(IN_WINDOW);
      expect((await submit()).body).toMatchObject({ detail: "incomplete" });
      await ana.api.patch(`/api/protocolos/${d.id}`, { description: "Riego" });
      expect((await submit()).body.title).toContain("PDF");
      const file = await ana.api.upload(pdf("p"));
      await ana.api.put(`/api/protocolos/${d.id}/formato`, { archivoId: file.body.id });
      expect((await submit()).body.title).toContain("director");
      await ana.api.put(`/api/protocolos/${d.id}/directores`, {
        directores: [{ type: "profesor", userId: prof.id }],
      });

      await ana.api.post(`/api/protocolos/${d.id}/invitations`, { alumnoId: beto.id });
      expect((await submit()).body.detail).toBe("pending_invites");
      await ana.api.del(`/api/protocolos/${d.id}/invitations/${beto.id}`);

      const done = await submit();
      expect(done.status).toBe(201);
      expect(done.body).toMatchObject({
        state: "format_check",
        periodo: { label: "2026/1" },
        canEdit: false,
      });
      expect(done.body.timeline.map((e: { kind: string }) => e.kind)).toEqual([
        "created",
        "member_invited",
        "invitation_cancelled",
        "submitted",
      ]);

      // Locked from now on.
      expect((await submit()).body.detail).toBe("not_draft");
      expect((await ana.api.patch(`/api/protocolos/${d.id}`, { title: "X" })).body.detail).toBe(
        "not_draft",
      );
      expect((await ana.api.post(`/api/protocolos/${d.id}/leave`)).body.detail).toBe("not_draft");
      expect(
        (await ana.api.post(`/api/protocolos/${d.id}/invitations`, { alumnoId: beto.id })).body
          .detail,
      ).toBe("not_draft");

      // The director sees it, and so does personal.
      const directed = await prof.api.get("/api/protocolos/directed");
      expect(directed.body.items).toMatchObject([{ id: d.id, state: "format_check" }]);
      expect((await prof.api.get(`/api/protocolos/${d.id}`)).body.timeline).toEqual([]);
      expect((await prisma.auditLog.findMany()).map((e) => e.action)).toEqual(
        expect.arrayContaining(["protocolo.created", "protocolo.submitted"]),
      );
    });

    it("re-checks the director limit at submit time (stale data)", async () => {
      const cal = await calendar(1);
      await cal.at(IN_WINDOW);
      const ana = await alumno("2020630001");
      const beto = await alumno("2020630002", "Beto");
      const prof = await profesor("prof.uno");
      const a = await readyDraft(ana.api, prof.id);

      // The limit drops after the pick, and another protocolo also names the profesor.
      const admin = await asAdmin();
      await admin.put(`/api/admin/periodos/${cal.periodoId}`, {
        year: 2026,
        term: 1,
        startsOn: "2026-01-19",
        endsOn: "2026-06-12",
        maxDirectoresPorProfesor: 1,
      });
      const b = await draft(beto.api, "Dos");
      await prisma.protocoloDirector.create({
        data: { protocoloId: b.id, position: 1, profesorId: prof.id },
      });
      // (A draft does not count; a submitted protocolo does.)
      await prisma.protocolo.update({ where: { id: b.id }, data: { state: "FORMAT_CHECK" } });

      const res = await ana.api.post(`/api/protocolos/${a.id}/submit`);
      expect(res.status).toBe(409);
      expect(res.body.detail).toBe("profesor_at_limit");
      expect((await prisma.protocolo.findUniqueOrThrow({ where: { id: a.id } })).state).toBe(
        "DRAFT",
      );
    });

    it("an externo needs a profesor at submit too, and must still have an active account", async () => {
      const cal = await calendar();
      await cal.at(IN_WINDOW);
      const ana = await alumno("2020630001");
      const prof = await profesor("prof.uno");
      const ext = await externo("ext.uno");
      const d = await readyDraft(ana.api, prof.id);
      await ana.api.put(`/api/protocolos/${d.id}/directores`, {
        directores: [
          { type: "profesor", userId: prof.id },
          { type: "externo", userId: ext },
        ],
      });
      await prisma.account.updateMany({
        where: { username: "ext.uno" },
        data: { status: "DISABLED" },
      });
      const res = await ana.api.post(`/api/protocolos/${d.id}/submit`);
      expect(res.body.detail).toBe("director_not_found");
    });
  });

  describe("director externo requests and the format check", () => {
    const person = {
      type: "solicitud",
      name: "Rosa",
      lastName: "Pérez",
      email: "rosa@empresa.example",
      phone: "5598765432",
      cedula: "7654321",
    };
    /** Uploads the request's two PDFs and returns the request input. */
    async function request(b: Browser, overrides: Record<string, unknown> = {}) {
      const cv = await b.upload(pdf(`cv-${Math.random()}`), "cv.pdf");
      const ced = await b.upload(pdf(`ced-${Math.random()}`), "cedula.pdf");
      return { ...person, cvArchivoId: cv.body.id, cedulaArchivoId: ced.body.id, ...overrides };
    }

    it("a request lives in the draft; lookups, clashes and file clean-up", async () => {
      const cal = await calendar();
      await cal.at(IN_WINDOW);
      const ana = await alumno("2020630001");
      const prof = await profesor("prof.uno");
      const known = await externo("ext.uno", "1111111");
      const d = await draft(ana.api);
      const put = (directores: object[]) =>
        ana.api.put(`/api/protocolos/${d.id}/directores`, { directores });
      const profDir = { type: "profesor", userId: prof.id };

      // Registered externos can be listed and found by cédula, showing name and email only.
      const list = await ana.api.get("/api/protocolos/directores/externos");
      expect(list.body.items).toMatchObject([{ userId: known, email: "ext.uno@example.com" }]);
      const found = await ana.api.get("/api/protocolos/directores/externos/lookup?cedula=1111111");
      expect(found.body.externo).toMatchObject({ userId: known, name: "Eva" });
      expect(Object.keys(found.body.externo).sort()).toEqual([
        "email",
        "lastName",
        "name",
        "secondLastName",
        "userId",
      ]);
      expect(
        (await ana.api.get("/api/protocolos/directores/externos/lookup?cedula=2222222")).body,
      ).toEqual({ externo: null });
      expect(
        (await ana.api.get("/api/protocolos/directores/externos/lookup?cedula=12")).status,
      ).toBe(400);

      // A request needs a profesor, and its data is checked.
      const first = await request(ana.api);
      expect((await put([first])).body.detail).toBe("directores_invalid");
      expect((await put([profDir, { ...first, cedula: "123" }])).status).toBe(400);
      expect((await put([profDir, { ...first, cedula: "1111111" }])).body.detail).toBe(
        "cedula_registered",
      );
      expect((await put([profDir, { ...first, email: "EXT.UNO@example.com" }])).body.detail).toBe(
        "email_taken",
      );
      expect(
        (await put([profDir, { ...first, cvArchivoId: first.cedulaArchivoId }])).body.detail,
      ).toBe("archivo_invalid");
      expect((await put([profDir, { ...first, cvArchivoId: NO_ID }])).body.detail).toBe(
        "archivo_invalid",
      );

      const ok = await put([profDir, first]);
      expect(ok.status).toBe(200);
      expect(ok.body.directores[1]).toMatchObject({
        type: "solicitud",
        userId: null,
        name: "Rosa",
        solicitud: {
          cedula: "7654321",
          email: "rosa@empresa.example",
          cv: { id: first.cvArchivoId },
        },
      });
      // The same files cannot back a second request, nor the formato.
      expect(
        (await ana.api.put(`/api/protocolos/${d.id}/formato`, { archivoId: first.cvArchivoId }))
          .body.detail,
      ).toBe("archivo_invalid");

      // Saving the same list again keeps the files; changing it discards the old ones.
      expect((await put([profDir, first])).status).toBe(200);
      expect(await prisma.archivo.count()).toBe(2 + 2); // two externo files + this request's
      const second = await request(ana.api, { cedula: "7654322", email: "otra@empresa.example" });
      await put([profDir, second]);
      expect(await prisma.archivo.findUnique({ where: { id: first.cvArchivoId } })).toBeNull();
      await put([profDir]);
      expect(await prisma.archivo.count()).toBe(2);

      // Leaving as the last member deletes the draft and the files of its request.
      await put([profDir, await request(ana.api)]);
      expect(await prisma.archivo.count()).toBe(4);
      await ana.api.post(`/api/protocolos/${d.id}/leave`, { confirm: true });
      expect(await prisma.archivo.count()).toBe(2);
      expect(await prisma.solicitudDirectorExterno.count()).toBe(0);
    });

    /** A submitted protocolo with a profesor and an externo request. */
    async function submitted(boleta: string, over: Record<string, unknown> = {}, profId?: string) {
      const ana = await alumno(boleta);
      const prof = profId ? { id: profId } : await profesor(`prof.${boleta}`);
      const d = await draft(ana.api, `P ${boleta}`);
      await ana.api.patch(`/api/protocolos/${d.id}`, { description: "Texto" });
      const f = await ana.api.upload(pdf(`f${boleta}`));
      await ana.api.put(`/api/protocolos/${d.id}/formato`, { archivoId: f.body.id });
      const r = await request(ana.api, over);
      const set = await ana.api.put(`/api/protocolos/${d.id}/directores`, {
        directores: [{ type: "profesor", userId: prof.id }, r],
      });
      expect(set.status).toBe(200);
      const sub = await ana.api.post(`/api/protocolos/${d.id}/submit`);
      expect(sub.status).toBe(201);
      return { ana, id: d.id, prof };
    }

    it("personal approves the externo, then the format; the externo gets an invitation and sees only their protocolo", async () => {
      const cal = await calendar();
      await cal.at(IN_WINDOW);
      const { ana, id, prof } = await submitted("2020630001");
      const staff = await asAdmin();

      // Students cannot do personal's work, and can't edit a submitted request.
      expect(
        (await ana.api.post(`/api/protocolos/${id}/format/approve`, { publicId: "2026-A001" }))
          .status,
      ).toBe(403);
      expect(
        (await ana.api.put(`/api/protocolos/${id}/directores`, { directores: [] })).body.detail,
      ).toBe("not_draft");

      const queue = await staff.get("/api/protocolos?state=format_check");
      expect(queue.body.items).toMatchObject([{ id, state: "format_check" }]);
      expect((await staff.get("/api/protocolos?state=draft")).body.items).toEqual([]);
      const detail = (await staff.get(`/api/protocolos/${id}`)).body;
      expect(detail.suggestedPublicId).toBe("2026-A001");
      expect((await ana.api.get(`/api/protocolos/${id}`)).body.suggestedPublicId).toBeNull();

      // The format cannot pass before the request is approved.
      const early = await staff.post(`/api/protocolos/${id}/format/approve`, {
        publicId: "2026-A001",
      });
      expect(early.body.detail).toBe("requests_pending");
      expect((await staff.post(`/api/protocolos/${id}/externos/1/approve`)).body.detail).toBe(
        "request_not_found",
      );

      const approved = await staff.post(`/api/protocolos/${id}/externos/2/approve`);
      expect(approved.status).toBe(201);
      expect(approved.body.link).toContain("/invitacion#");
      const after = (await staff.get(`/api/protocolos/${id}`)).body;
      expect(after.directores[1]).toMatchObject({ type: "externo", name: "Rosa", solicitud: null });
      const user = await prisma.user.findUniqueOrThrow({
        where: { id: approved.body.userId },
        include: { emails: true, phones: true, directorExterno: true, account: true },
      });
      expect(user).toMatchObject({ type: "DIRECTOR_EXTERNO", account: null });
      expect(user.emails[0]).toMatchObject({ email: "rosa@empresa.example", isPrimary: true });
      expect(user.directorExterno?.cedula).toBe("7654321");

      // Public ID: pattern, then taken, then accepted.
      expect(
        (await staff.post(`/api/protocolos/${id}/format/approve`, { publicId: "26-A1" })).status,
      ).toBe(400);
      const ok = await staff.post(`/api/protocolos/${id}/format/approve`, {
        publicId: "2026-A001",
      });
      expect(ok.body).toMatchObject({ state: "academy_approved", publicId: "2026-A001" });
      expect(ok.body.timeline.map((e: { kind: string }) => e.kind)).toEqual([
        "created",
        "submitted",
        "externo_approved",
        "format_approved",
      ]);
      expect(
        (await staff.post(`/api/protocolos/${id}/format/approve`, { publicId: "2026-A002" })).body
          .detail,
      ).toBe("not_format_check");

      // The externo accepts the invitation and sees the protocolo they direct, and only it.
      const anon = browser();
      await anon.csrf();
      expect(
        (
          await anon.post("/api/invitations/accept", {
            token: approved.body.token,
            username: "rosa.perez",
            password: PASS,
          })
        ).status,
      ).toBe(204);
      const rosa = await loggedIn("rosa.perez");
      expect((await rosa.get("/api/protocolos/directed")).body.items).toMatchObject([
        { id, publicId: "2026-A001" },
      ]);
      expect((await rosa.get(`/api/protocolos/${id}`)).body.timeline).toEqual([]);
      expect((await rosa.get("/api/protocolos")).status).toBe(403);
      // She can read the files of the protocolo she directs; the profesor too.
      expect((await rosa.get(`/api/archivos/${after.formato.id}`)).status).toBe(200);
      expect((await prof.api.get(`/api/archivos/${after.formato.id}`)).status).toBe(200);
      // The next suggestion follows the highest number.
      const second = await submitted(
        "2020630002",
        { cedula: "7000001", email: "x@e.example" },
        prof.id,
      );
      expect((await staff.get(`/api/protocolos/${second.id}`)).body.suggestedPublicId).toBe(
        "2026-A002",
      );
      expect((await staff.post(`/api/protocolos/${second.id}/externos/2/approve`)).status).toBe(
        201,
      );
      expect(
        (await staff.post(`/api/protocolos/${second.id}/format/approve`, { publicId: "2026-A001" }))
          .body.detail,
      ).toBe("public_id_taken");
    });

    it("the second request with the same cédula cannot be approved; rejecting returns it to the draft", async () => {
      const cal = await calendar();
      await cal.at(IN_WINDOW);
      const prof = await profesor("prof.uno");
      const a = await submitted("2020630001", {}, prof.id);
      const b = await submitted("2020630002", { email: "otro@empresa.example" }, prof.id);
      const staff = await asAdmin();

      expect((await staff.post(`/api/protocolos/${a.id}/externos/2/approve`)).status).toBe(201);
      const clash = await staff.post(`/api/protocolos/${b.id}/externos/2/approve`);
      expect(clash.status).toBe(409);
      expect(clash.body.detail).toBe("cedula_registered");

      const rejected = await staff.post(`/api/protocolos/${b.id}/format/reject`, {
        reason: "Usen al externo ya registrado",
      });
      expect(rejected.body).toMatchObject({ state: "draft", periodo: null });
      expect(rejected.body.timeline.at(-1)).toMatchObject({
        kind: "format_rejected",
        fromState: "format_check",
        toState: "draft",
        reason: "Usen al externo ya registrado",
      });
      expect(
        (await staff.post(`/api/protocolos/${b.id}/format/reject`, { reason: "x" })).body.detail,
      ).toBe("not_format_check");
      expect(
        (await staff.post(`/api/protocolos/${b.id}/format/reject`, { reason: " " })).status,
      ).toBe(400);

      // The students resubmit choosing the existing account.
      const ext = (await staff.get(`/api/protocolos/${a.id}`)).body.directores[1].userId;
      const fix = await b.ana.api.put(`/api/protocolos/${b.id}/directores`, {
        directores: [
          { type: "profesor", userId: prof.id },
          { type: "externo", userId: ext },
        ],
      });
      expect(fix.status).toBe(200);
      expect(await prisma.solicitudDirectorExterno.count({ where: { protocoloId: b.id } })).toBe(0);
      expect((await b.ana.api.post(`/api/protocolos/${b.id}/submit`)).status).toBe(201);
    });

    it("submit re-checks a request whose cédula was registered meanwhile", async () => {
      const cal = await calendar();
      await cal.at(IN_WINDOW);
      const prof = await profesor("prof.uno");
      const a = await submitted("2020630001", {}, prof.id);
      const staff = await asAdmin();
      const ana = await alumno("2020630003", "Carla");
      const d = await draft(ana.api);
      await ana.api.patch(`/api/protocolos/${d.id}`, { description: "x" });
      const f = await ana.api.upload(pdf("zz"));
      await ana.api.put(`/api/protocolos/${d.id}/formato`, { archivoId: f.body.id });
      await ana.api.put(`/api/protocolos/${d.id}/directores`, {
        directores: [
          { type: "profesor", userId: prof.id },
          await request(ana.api, { email: "c@e.example" }),
        ],
      });
      await staff.post(`/api/protocolos/${a.id}/externos/2/approve`);
      const res = await ana.api.post(`/api/protocolos/${d.id}/submit`);
      expect(res.status).toBe(409);
      expect(res.body.detail).toBe("cedula_registered");
    });
  });

  describe("sinodal slots", () => {
    /** An academia headed by `jefe`, with these profesores as members. */
    async function academia(nombre: string, jefe: { id: string }, members: { id: string }[] = []) {
      const admin = await asAdmin();
      const created = await admin.post("/api/admin/academias", { nombre, jefeId: jefe.id });
      expect(created.status).toBe(201);
      const j = await loggedInById(jefe);
      for (const m of members) {
        expect(
          (await j.post(`/api/academias/${created.body.id}/miembros`, { profesorId: m.id })).status,
        ).toBe(204);
      }
      return created.body.id as string;
    }
    const names = new Map<string, string>();
    async function prof(username: string) {
      const p = await profesor(username);
      names.set(p.id, username);
      return p;
    }
    const loggedInById = (p: { id: string }) => loggedIn(names.get(p.id)!);

    /** A protocolo at ACADEMY_APPROVED, directed by `director`, written straight to the database. */
    async function approved(boleta: string, director: { id: string }) {
      const a = await alumno(boleta);
      const p = await prisma.protocolo.create({
        data: {
          title: `P ${boleta}`,
          description: "x",
          state: "ACADEMY_APPROVED",
          publicId: `2026-A${boleta.slice(-3)}`,
          authorId: a.id,
          miembros: { create: { alumnoId: a.id } },
          directores: { create: { position: 1, profesorId: director.id } },
        },
      });
      return { ...a, id: p.id, alumnoId: a.id };
    }
    const slot = (id: string, n: number, what: string) =>
      `/api/protocolos/${id}/sinodales/${n}/${what}`;

    /** Personal fills the three academias and confirms. */
    async function confirmed(id: string, [a1, a2, a3]: string[]) {
      const staff = await asAdmin();
      for (const [i, a] of [a1, a2, a3].entries()) {
        const res = await staff.put(slot(id, i + 1, "academia"), { academiaId: a });
        expect(res.status).toBe(200);
      }
      const res = await staff.post(`/api/protocolos/${id}/sinodales/confirm`);
      expect(res.status).toBe(201);
      return staff;
    }

    it("personal pre-assigns privately, then confirms all three at once", async () => {
      const cal = await calendar();
      await cal.at(IN_WINDOW);
      const dir = await prof("dir.uno");
      const jefe = await prof("jefe.uno");
      const ac = await academia("Software", jefe);
      const p = await approved("2020630001", dir);
      const staff = await asAdmin();

      expect((await staff.post(`/api/protocolos/${p.id}/sinodales/confirm`)).body.detail).toBe(
        "slots_incomplete",
      );
      expect((await staff.put(slot(p.id, 4, "academia"), { academiaId: ac })).status).toBe(400);
      expect((await staff.put(slot(p.id, 1, "academia"), { academiaId: NO_ID })).body.detail).toBe(
        "academia_not_found",
      );
      await staff.put(slot(p.id, 1, "academia"), { academiaId: ac });
      await staff.put(slot(p.id, 2, "academia"), { academiaId: ac });
      expect((await staff.post(`/api/protocolos/${p.id}/sinodales/confirm`)).body.detail).toBe(
        "slots_incomplete",
      );

      // Private: the jefe sees nothing yet, and neither do the students.
      const j = await loggedInById(jefe);
      expect((await j.get(`/api/protocolos/${p.id}`)).status).toBe(404);
      expect((await j.get("/api/protocolos/sinodales/queue")).body.items).toEqual([]);
      expect((await p.api.get(`/api/protocolos/${p.id}`)).body.sinodales).toEqual([]);
      expect((await staff.get(`/api/protocolos/${p.id}`)).body.sinodales).toHaveLength(2);

      await staff.put(slot(p.id, 3, "academia"), { academiaId: ac });
      const done = await staff.post(`/api/protocolos/${p.id}/sinodales/confirm`);
      expect(done.body.state).toBe("sinodal_selection");
      expect(
        done.body.sinodales.map((s: { academia: { nombre: string } }) => s.academia.nombre),
      ).toEqual(["Software", "Software", "Software"]);
      expect((await staff.post(`/api/protocolos/${p.id}/sinodales/confirm`)).body.detail).toBe(
        "not_sinodal_stage",
      );

      // Now the jefe sees it, with its files; the students still do not see the sinodales.
      expect((await j.get(`/api/protocolos/${p.id}`)).status).toBe(200);
      expect((await j.get("/api/protocolos/sinodales/queue")).body.items).toHaveLength(3);
      expect((await p.api.get(`/api/protocolos/${p.id}`)).body.sinodales).toEqual([]);
    });

    it("the jefe assigns members; eligibility and the limit are enforced", async () => {
      const cal = await calendar(5, 1);
      await cal.at(IN_WINDOW);
      const dir = await prof("dir.uno");
      const jefe = await prof("jefe.uno");
      const m1 = await prof("miembro.uno");
      const outsider = await prof("fuera.uno");
      const ac = await academia("Software", jefe, [m1, dir]);
      const other = await prof("jefe.dos");
      const ac2 = await academia("Redes", other);
      const p = await approved("2020630001", dir);
      const q = await approved("2020630002", dir);
      await confirmed(p.id, [ac, ac, ac2]);
      const staff = await confirmed(q.id, [ac, ac, ac]);
      const j = await loggedInById(jefe);
      const body = (x: { id: string }) => ({ profesorId: x.id });

      // Only the jefe of the slot's academia.
      expect(
        (await (await loggedInById(m1)).post(slot(p.id, 1, "assign"), body(m1))).body.detail,
      ).toBe("not_jefe");
      expect((await j.post(slot(p.id, 3, "assign"), body(m1))).body.detail).toBe("not_jefe");
      // Eligible: a member, not a director, one slot per protocolo.
      expect((await j.post(slot(p.id, 1, "assign"), body(outsider))).body.detail).toBe(
        "sinodal_invalid",
      );
      expect((await j.post(slot(p.id, 1, "assign"), body(dir))).body.detail).toBe(
        "sinodal_invalid",
      );
      expect((await j.post(slot(p.id, 1, "assign"), { profesorId: NO_ID })).body.detail).toBe(
        "sinodal_invalid",
      );
      expect((await j.post(slot(p.id, 1, "assign"), body(m1))).status).toBe(204);
      expect((await j.post(slot(p.id, 2, "assign"), body(m1))).body.detail).toBe("already_sinodal");
      expect((await j.post(slot(p.id, 1, "assign"), body(jefe))).body.detail).toBe("slot_filled");
      expect((await j.post(slot(p.id, 2, "assign"), body(jefe))).status).toBe(204);

      // Limit 1 per period: the jefe already holds one slot, m1 too.
      expect((await j.post(slot(q.id, 1, "assign"), body(m1))).body.detail).toBe(
        "profesor_at_limit",
      );
      expect((await j.post(slot(q.id, 1, "assign"), body(jefe))).body.detail).toBe(
        "profesor_at_limit",
      );

      // The assignment is visible to personal and to the sinodal, not to students.
      const view = (await staff.get(`/api/protocolos/${p.id}`)).body.sinodales;
      expect(view[0].sinodal.userId).toBe(m1.id);
      expect((await (await loggedInById(m1)).get(`/api/protocolos/${p.id}`)).status).toBe(200);
      expect(
        (await p.api.get(`/api/protocolos/${p.id}`)).body.timeline.map(
          (e: { kind: string }) => e.kind,
        ),
      ).toContain("sinodal_assigned");

      // Unassigning frees them (jefe or personal), and not once evaluation has started.
      expect((await j.post(slot(p.id, 1, "unassign"))).status).toBe(204);
      expect((await j.post(slot(p.id, 1, "unassign"))).body.detail).toBe("not_volunteer");
      expect((await j.post(slot(q.id, 1, "assign"), body(m1))).status).toBe(204);
      expect((await staff.post(slot(q.id, 1, "unassign"))).status).toBe(204);
    });

    it("volunteering: published slots only, members only, the jefe chooses", async () => {
      const cal = await calendar();
      await cal.at(IN_WINDOW);
      const dir = await prof("dir.uno");
      const jefe = await prof("jefe.uno");
      const m1 = await prof("miembro.uno");
      const m2 = await prof("miembro.dos");
      const outsider = await prof("fuera.uno");
      const ac = await academia("Software", jefe, [m1, m2, dir]);
      const p = await approved("2020630001", dir);
      await confirmed(p.id, [ac, ac, ac]);
      const j = await loggedInById(jefe);
      const a1 = await loggedInById(m1);
      const a2 = await loggedInById(m2);

      expect((await a1.post(slot(p.id, 1, "volunteer"))).body.detail).toBe("slot_not_open");
      expect((await a1.post(slot(p.id, 1, "publish"))).body.detail).toBe("not_jefe");
      expect((await j.post(slot(p.id, 1, "publish"))).status).toBe(204);
      expect((await j.post(slot(p.id, 2, "publish"))).status).toBe(204);

      // Members see what they can take; outsiders and directores cannot.
      const queue = (await a1.get("/api/protocolos/sinodales/queue")).body.items;
      expect(queue.filter((i: { canVolunteer: boolean }) => i.canVolunteer)).toHaveLength(2);
      expect(
        (await (await loggedInById(outsider)).get("/api/protocolos/sinodales/queue")).body.items,
      ).toEqual([]);
      expect((await (await loggedInById(dir)).post(slot(p.id, 1, "volunteer"))).body.detail).toBe(
        "sinodal_invalid",
      );
      expect(
        (await (await loggedInById(outsider)).post(slot(p.id, 1, "volunteer"))).body.detail,
      ).toBe("sinodal_invalid");

      // Members of the academia can read the protocolo of an open slot before offering (to judge
      // whether they fit); outsiders cannot, and neither can members once nothing is open.
      expect((await a1.get(`/api/protocolos/${p.id}`)).status).toBe(200);
      expect((await a2.get(`/api/protocolos/${p.id}`)).status).toBe(200);
      expect((await (await loggedInById(outsider)).get(`/api/protocolos/${p.id}`)).status).toBe(
        404,
      );

      // Several slots at once; a volunteer sees the whole protocolo.
      expect((await a1.post(slot(p.id, 1, "volunteer"))).status).toBe(204);
      expect((await a1.post(slot(p.id, 2, "volunteer"))).status).toBe(204);
      expect((await a1.post(slot(p.id, 2, "volunteer"))).body.detail).toBe("already_volunteer");
      expect((await a2.post(slot(p.id, 1, "volunteer"))).status).toBe(204);
      expect((await a1.get(`/api/protocolos/${p.id}`)).status).toBe(200);
      expect((await a1.get(`/api/protocolos/${p.id}`)).body.sinodales[0].volunteers).toEqual([]);

      // The jefe sees the volunteers; withdrawing removes access.
      const seen = (await j.get(`/api/protocolos/${p.id}`)).body.sinodales[0].volunteers;
      expect(seen.map((v: { userId: string }) => v.userId).sort()).toEqual([m1.id, m2.id].sort());
      expect((await a2.del(slot(p.id, 1, "volunteer"))).status).toBe(204);
      expect((await a2.del(slot(p.id, 1, "volunteer"))).body.detail).toBe("not_volunteer");
      expect((await a2.get(`/api/protocolos/${p.id}`)).status).toBe(200); // slot 2 is still open

      // Choosing m1 for slot 1 closes it and drops their offer for slot 2 (one slot each).
      expect((await j.post(slot(p.id, 1, "assign"), { profesorId: m1.id })).status).toBe(204);
      const after = (await j.get(`/api/protocolos/${p.id}`)).body.sinodales;
      expect(after[0]).toMatchObject({
        published: false,
        sinodal: { userId: m1.id },
        volunteers: [],
      });
      expect(after[1].volunteers).toEqual([]);

      // Closing a slot drops its volunteers.
      expect((await a2.post(slot(p.id, 2, "volunteer"))).status).toBe(204);
      await j.post(slot(p.id, 2, "unpublish"));
      expect((await j.get(`/api/protocolos/${p.id}`)).body.sinodales[1]).toMatchObject({
        published: false,
        volunteers: [],
      });
      expect((await a2.post(slot(p.id, 2, "volunteer"))).body.detail).toBe("slot_not_open");
      // Nothing open any more: the member who did not get a slot no longer sees the protocolo.
      expect((await a2.get(`/api/protocolos/${p.id}`)).status).toBe(404);
    });

    it("volunteers are refused at the limit, and the review starts only with three sinodales", async () => {
      const cal = await calendar(5, 1);
      await cal.at(IN_WINDOW);
      const dir = await prof("dir.uno");
      const jefe = await prof("jefe.uno");
      const m1 = await prof("miembro.uno");
      const m2 = await prof("miembro.dos");
      const ac = await academia("Software", jefe, [m1, m2, dir]);
      const p = await approved("2020630001", dir);
      const q = await approved("2020630002", dir);
      const staff = await confirmed(p.id, [ac, ac, ac]);
      await confirmed(q.id, [ac, ac, ac]);
      const j = await loggedInById(jefe);
      const a1 = await loggedInById(m1);

      expect((await staff.post(`/api/protocolos/${p.id}/sinodales/start`)).body.detail).toBe(
        "slots_incomplete",
      );
      await j.post(slot(p.id, 1, "assign"), { profesorId: m1.id });
      await j.post(slot(q.id, 1, "publish"));
      const item = (await a1.get("/api/protocolos/sinodales/queue")).body.items.find(
        (i: { protocoloId: string; slot: number }) => i.protocoloId === q.id && i.slot === 1,
      );
      expect(item).toMatchObject({ atLimit: true, canVolunteer: false });
      expect((await a1.post(slot(q.id, 1, "volunteer"))).body.detail).toBe("profesor_at_limit");

      await j.post(slot(p.id, 2, "assign"), { profesorId: m2.id });
      await j.post(slot(p.id, 3, "assign"), { profesorId: jefe.id });
      const started = await staff.post(`/api/protocolos/${p.id}/sinodales/start`);
      expect(started.body.state).toBe("in_evaluation");
      expect(started.body.timeline.at(-1)).toMatchObject({
        kind: "review_started",
        toState: "in_evaluation",
      });
      expect((await staff.post(`/api/protocolos/${p.id}/sinodales/start`)).body.detail).toBe(
        "not_sinodal_stage",
      );
      expect((await staff.put(slot(p.id, 3, "academia"), { academiaId: ac })).body.detail).toBe(
        "not_sinodal_stage",
      );
    });

    it("an academia can change while its slot is empty, never with a sinodal, and is kept while in use", async () => {
      const cal = await calendar();
      await cal.at(IN_WINDOW);
      const dir = await prof("dir.uno");
      const jefe = await prof("jefe.uno");
      const jefe2 = await prof("jefe.dos");
      const m1 = await prof("miembro.uno");
      const ac = await academia("Software", jefe, [m1, dir]);
      const ac2 = await academia("Redes", jefe2);
      const p = await approved("2020630001", dir);
      const staff = await confirmed(p.id, [ac, ac, ac]);
      const j = await loggedInById(jefe);
      const a1 = await loggedInById(m1);

      await j.post(slot(p.id, 1, "publish"));
      await a1.post(slot(p.id, 1, "volunteer"));
      await j.post(slot(p.id, 2, "assign"), { profesorId: m1.id });
      expect((await staff.put(slot(p.id, 2, "academia"), { academiaId: ac2 })).body.detail).toBe(
        "slot_filled",
      );
      const changed = await staff.put(slot(p.id, 1, "academia"), { academiaId: ac2 });
      expect(changed.body.sinodales[0]).toMatchObject({
        academia: { nombre: "Redes" },
        published: false,
        volunteers: [],
      });
      expect((await a1.get(`/api/protocolos/${p.id}`)).status).toBe(200); // still the sinodal of slot 2

      const del = await staff.del(`/api/admin/academias/${ac2}`);
      expect(del.status).toBe(409);
      expect(del.body.detail).toBe("in_use");
    });
  });

  describe("notifications: drafts and the format check", () => {
    it("tells the right people about invitations, the team, directores and the format check", async () => {
      const cal = await calendar();
      await cal.at(IN_WINDOW);
      const ana = await alumno("2020630001");
      const beto = await alumno("2020630002", "Beto");
      const carla = await alumno("2020630003", "Carla");
      const prof = await profesor("prof.uno");
      const staff = await asAdmin();
      const staffId = (await prisma.user.findFirstOrThrow({ where: { type: "PERSONAL_CATT" } })).id;
      const d = await draft(ana.api);

      // Invitations: the invited person is told, not the one who invited.
      await ana.api.post(`/api/protocolos/${d.id}/invitations`, { alumnoId: carla.id });
      const [invited] = await told(carla.id, "protocolo.member_invited");
      expect(invited).toMatchObject({
        category: "protocolo",
        title: "Te invitaron a un protocolo",
        body: "Sistema de riego",
        url: "/protocolo",
      });
      await ana.api.del(`/api/protocolos/${d.id}/invitations/${carla.id}`);
      await told(carla.id, "protocolo.invitation_cancelled");
      await notTold(ana.id, "protocolo.member_invited");

      // The team hears about joining and leaving, naming the person.
      await ana.api.post(`/api/protocolos/${d.id}/invitations`, { alumnoId: beto.id });
      await beto.api.post(`/api/protocolos/${d.id}/invitations/accept`);
      const [joined] = await told(ana.id, "protocolo.member_joined");
      expect(joined!.title).toBe("Beto Alumna se unió al protocolo");
      await notTold(beto.id, "protocolo.member_joined");
      await beto.api.post(`/api/protocolos/${d.id}/leave`, { confirm: false });
      await told(ana.id, "protocolo.member_left");

      // A named director is told, with a link to the protocolo.
      await ana.api.patch(`/api/protocolos/${d.id}`, { description: "Riego" });
      const file = await ana.api.upload(pdf("p"));
      await ana.api.put(`/api/protocolos/${d.id}/formato`, { archivoId: file.body.id });
      await ana.api.put(`/api/protocolos/${d.id}/directores`, {
        directores: [{ type: "profesor", userId: prof.id }],
      });
      const [named] = await told(prof.id, "protocolo.director_named");
      expect(named!.url).toBe(`/protocolos/${d.id}`);
      // Putting the same director again does not repeat it.
      await ana.api.put(`/api/protocolos/${d.id}/directores`, {
        directores: [{ type: "profesor", userId: prof.id }],
      });

      // Submitting tells personal; a rejection tells team and directores, with the reason.
      expect((await ana.api.post(`/api/protocolos/${d.id}/submit`)).status).toBe(201);
      const [submitted] = await told(staffId, "protocolo.submitted");
      expect(submitted).toMatchObject({ url: `/protocolos/${d.id}` });
      await staff.post(`/api/protocolos/${d.id}/format/reject`, { reason: "Falta la portada" });
      const [rejected] = await told(ana.id, "protocolo.format_rejected");
      expect(rejected).toMatchObject({
        title: "Se rechazó el formato del protocolo",
        body: "Sistema de riego. Motivo: Falta la portada",
        url: "/protocolo",
      });
      expect((await told(prof.id, "protocolo.format_rejected"))[0]!.url).toBe(
        `/protocolos/${d.id}`,
      );
      await notTold(staffId, "protocolo.format_rejected");

      await ana.api.post(`/api/protocolos/${d.id}/submit`);
      await told(staffId, "protocolo.submitted", 2);
      await staff.post(`/api/protocolos/${d.id}/format/approve`, { publicId: "2026-A001" });
      await told(ana.id, "protocolo.format_approved");
      await told(prof.id, "protocolo.format_approved");
      // Joined and left earlier: Beto is no longer on the team.
      await notTold(beto.id, "protocolo.format_approved");
      // The only one who did not act and is not involved is told nothing about the draft.
      expect(await notifications(carla.id)).toHaveLength(2);
    });
  });

  describe("evaluation, dictamen and the second round", () => {
    const names = new Map<string, string>();
    async function prof(username: string) {
      const p = await profesor(username);
      names.set(p.id, username);
      return { ...p, name: username };
    }
    const asProf = (p: { id: string }) => loggedIn(names.get(p.id)!);
    const slot = (id: string, n: number, what: string) =>
      `/api/protocolos/${id}/sinodales/${n}/${what}`;
    let seq = 0;
    const file = (b: Browser, tag = "f") => b.upload(pdf(`${tag}-${seq++}`));

    /** A protocolo whose review has started: three sinodales, personal and the jefe logged in. */
    async function reviewing() {
      const cal = await calendar();
      await cal.at(IN_WINDOW);
      const dir = await prof("dir.uno");
      const jefe = await prof("jefe.uno");
      const sinodales = [await prof("sin.uno"), await prof("sin.dos"), await prof("sin.tres")];
      const spare = await prof("sin.extra");
      const staff = await asAdmin();
      const created = await staff.post("/api/admin/academias", {
        nombre: "Software",
        jefeId: jefe.id,
      });
      const ac = created.body.id as string;
      const j = await asProf(jefe);
      for (const m of [...sinodales, spare]) {
        await j.post(`/api/academias/${ac}/miembros`, { profesorId: m.id });
      }
      const ana = await alumno("2020630001");
      const f = await ana.api.upload(pdf("formato-1"));
      const p = await prisma.protocolo.create({
        data: {
          title: "Original",
          description: "x",
          state: "ACADEMY_APPROVED",
          publicId: "2026-A001",
          formatoId: f.body.id,
          authorId: ana.id,
          miembros: { create: { alumnoId: ana.id } },
          directores: { create: { position: 1, profesorId: dir.id } },
        },
      });
      for (const n of [1, 2, 3]) await staff.put(slot(p.id, n, "academia"), { academiaId: ac });
      await staff.post(`/api/protocolos/${p.id}/sinodales/confirm`);
      for (const [i, m] of sinodales.entries()) {
        expect((await j.post(slot(p.id, i + 1, "assign"), { profesorId: m.id })).status).toBe(204);
      }
      const started = await staff.post(`/api/protocolos/${p.id}/sinodales/start`);
      expect(started.body.state).toBe("in_evaluation");
      const apis = await Promise.all(sinodales.map(asProf));
      return {
        cal,
        ana,
        staff,
        j,
        id: p.id,
        dir,
        jefe,
        sinodales,
        spare,
        apis,
        ac,
        f: f.body.id as string,
      };
    }
    const evaluate = async (b: Browser, id: string, verdict: string) => {
      const up = await file(b, "eval");
      return b.post(`/api/protocolos/${id}/evaluacion`, { archivoId: up.body.id, verdict });
    };
    const dictamen = async (staff: Browser, id: string, reason?: string) => {
      const up = await file(staff, "dictamen");
      return staff.post(`/api/protocolos/${id}/dictamen`, { archivoId: up.body.id, reason });
    };

    it("the clock is five working days after the start, skipping weekends and holidays", async () => {
      const t = await reviewing();
      // Fri 20 Feb 2026: 23, 24, 25, 26, 27 Feb.
      const view = (await t.staff.get(`/api/protocolos/${t.id}`)).body;
      expect(view.sinodales.map((s: { dueDate: string }) => s.dueDate)).toEqual([
        "2026-02-27",
        "2026-02-27",
        "2026-02-27",
      ]);
      expect(view.sinodales.every((s: { overdue: boolean }) => !s.overdue)).toBe(true);
    });

    it("holidays do not count", async () => {
      const cal = await calendar();
      await cal.at(IN_WINDOW);
      const admin = await asAdmin();
      await admin.post(`/api/admin/periodos/${cal.periodoId}/events`, {
        title: "Feriado",
        kind: "holiday",
        startsOn: "2026-02-25",
        endsOn: "2026-02-25",
      });
      const { CalendarService } = await import("../src/domain/calendar/index.js");
      expect(await app.get(CalendarService).addWorkingDays("2026-02-20", 5)).toBe("2026-03-02");
      expect(await app.get(CalendarService).addWorkingDays("2026-02-21", 1)).toBe("2026-02-23");
    });

    it("a plain member finds the protocolo they hold in their queue and can evaluate it", async () => {
      const t = await reviewing();
      const queue = (await t.apis[0]!.get("/api/protocolos/sinodales/queue")).body.items;
      expect(queue).toMatchObject([
        {
          protocoloId: t.id,
          slot: 1,
          isSinodal: true,
          isJefe: false,
          canEvaluate: true,
          state: "in_evaluation",
        },
      ]);
      expect((await t.apis[0]!.get(`/api/protocolos/${t.id}`)).body.canEvaluate).toBe(true);
      await evaluate(t.apis[0]!, t.id, "approve");
      expect((await t.apis[0]!.get("/api/protocolos/sinodales/queue")).body.items[0]).toMatchObject(
        { canEvaluate: false, evaluated: true },
      );
    });

    it("evaluations are final, only for the sinodales, and visible once you uploaded yours", async () => {
      const t = await reviewing();
      const [a, b, c] = t.apis as [Browser, Browser, Browser];
      expect((await evaluate(t.ana.api, t.id, "approve")).status).toBe(403);
      expect((await evaluate(await asProf(t.spare), t.id, "approve")).status).toBe(404);

      const first = await evaluate(a, t.id, "approve");
      expect(first.status).toBe(201);
      expect(first.body.canEvaluate).toBe(false);
      expect(first.body.sinodales[0].evaluated).toBe(true);
      expect((await evaluate(a, t.id, "reject")).body.detail).toBe("already_evaluated");
      // A file somebody else uploaded, or one already in use, is not accepted.
      const foreign = await file(t.ana.api);
      expect(
        (
          await b.post(`/api/protocolos/${t.id}/evaluacion`, {
            archivoId: foreign.body.id,
            verdict: "approve",
          })
        ).body.detail,
      ).toBe("archivo_invalid");

      // B has not uploaded: sees none; after uploading sees A's too. Students never see them.
      expect((await b.get(`/api/protocolos/${t.id}`)).body.evaluaciones).toEqual([]);
      const second = await evaluate(b, t.id, "reject");
      expect(second.body.evaluaciones.map((e: { slot: number }) => e.slot).sort()).toEqual([1, 2]);
      expect((await c.get(`/api/protocolos/${t.id}`)).body.evaluaciones).toEqual([]);
      expect((await t.ana.api.get(`/api/protocolos/${t.id}`)).body.evaluaciones).toEqual([]);
      expect((await t.staff.get(`/api/protocolos/${t.id}`)).body.evaluaciones).toHaveLength(2);
      const fileA = first.body.evaluaciones[0].archivo.id;
      expect((await b.get(`/api/archivos/${fileA}`)).status).toBe(200);
      expect((await c.get(`/api/archivos/${fileA}`)).status).toBe(404);
      expect((await t.ana.api.get(`/api/archivos/${fileA}`)).status).toBe(404);
      expect((await t.staff.get(`/api/archivos/${fileA}`)).status).toBe(200);

      // The third completes the round.
      const third = await evaluate(c, t.id, "approve");
      expect(third.body.state).toBe("awaiting_dictamen");
      expect((await evaluate(c, t.id, "approve")).body.detail).toBe("not_evaluating");
    });

    it("an approved dictamen sends the protocolo to await its start; students download it", async () => {
      const t = await reviewing();
      // Until the dictamen, the students do not see who the sinodales are.
      expect((await t.ana.api.get(`/api/protocolos/${t.id}`)).body.sinodales).toEqual([]);
      for (const b of t.apis) await evaluate(b, t.id, "approve");
      expect((await t.ana.api.get(`/api/protocolos/${t.id}`)).body.sinodales).toEqual([]);
      expect((await dictamen(t.ana.api, t.id)).status).toBe(403);
      const done = await dictamen(t.staff, t.id);
      expect(done.body.state).toBe("awaiting_start");
      expect(done.body.dictamenes).toMatchObject([{ round: 1, approved: true, reason: null }]);
      const student = (await t.ana.api.get(`/api/protocolos/${t.id}`)).body;
      expect(student.dictamenes).toHaveLength(1);
      // After the dictamen everyone who sees the protocolo sees its sinodales (not the volunteers).
      const names = student.sinodales.map((s: { sinodal: { userId: string } }) => s.sinodal.userId);
      expect(names.sort()).toEqual(t.sinodales.map((m: { id: string }) => m.id).sort());
      expect(
        student.sinodales.every((s: { volunteers: unknown[] }) => s.volunteers.length === 0),
      ).toBe(true);
      expect(
        (await t.ana.api.get(`/api/archivos/${student.dictamenes[0].archivo.id}`)).status,
      ).toBe(200);
      expect((await dictamen(t.staff, t.id)).body.detail).toBe("not_awaiting_dictamen");
    });

    it("one rejection rejects the round: reason required, then restructuring and a second round that can cancel", async () => {
      const t = await reviewing();
      await evaluate(t.apis[0]!, t.id, "approve");
      await evaluate(t.apis[1]!, t.id, "reject");
      expect((await dictamen(t.staff, t.id)).body.detail).toBe("not_awaiting_dictamen");
      await evaluate(t.apis[2]!, t.id, "approve");
      expect((await dictamen(t.staff, t.id)).body.detail).toBe("reason_required");
      expect((await dictamen(t.staff, t.id, "  ")).body.detail).toBe("reason_required");
      const rejected = await dictamen(t.staff, t.id, "Falta metodología");
      expect(rejected.body.state).toBe("restructuring");
      expect(rejected.body.dictamenes[0]).toMatchObject({
        approved: false,
        reason: "Falta metodología",
      });
      const student = (await t.ana.api.get(`/api/protocolos/${t.id}`)).body;
      expect(student).toMatchObject({ canRestructure: true, canEdit: false });
      expect(student.timeline.at(-1)).toMatchObject({
        kind: "dictamen_rejected",
        reason: "Falta metodología",
      });

      // Round 2 needs a change; the old formato is kept for the sinodales.
      const restructure = () => t.ana.api.post(`/api/protocolos/${t.id}/restructure`);
      expect((await restructure()).body.detail).toBe("no_changes");
      const fresh = await file(t.ana.api, "formato2");
      const put = await t.ana.api.put(`/api/protocolos/${t.id}/formato`, {
        archivoId: fresh.body.id,
      });
      expect(put.status).toBe(200);
      expect(await prisma.archivo.findUnique({ where: { id: t.f } })).not.toBeNull();
      expect((await t.apis[0]!.get(`/api/archivos/${t.f}`)).status).toBe(200);
      await t.ana.api.patch(`/api/protocolos/${t.id}`, { title: "Nuevo nombre" });
      // Replacing again drops the intermediate file but keeps the evaluated one.
      const again = await file(t.ana.api, "formato3");
      await t.ana.api.put(`/api/protocolos/${t.id}/formato`, { archivoId: again.body.id });
      expect(await prisma.archivo.findUnique({ where: { id: fresh.body.id } })).toBeNull();
      expect(await prisma.archivo.findUnique({ where: { id: t.f } })).not.toBeNull();
      expect(
        (await t.ana.api.put(`/api/protocolos/${t.id}/directores`, { directores: [] })).body.detail,
      ).toBe("not_draft");

      await t.cal.at("2026-03-02"); // a Monday: due Monday 9 March
      const second = await restructure();
      expect(second.body).toMatchObject({
        state: "in_evaluation",
        round: 2,
        title: "Nuevo nombre",
      });
      expect(second.body.dictamenes).toHaveLength(1);
      expect(
        (await t.staff.get(`/api/protocolos/${t.id}`)).body.sinodales.map(
          (s: { dueDate: string; evaluated: boolean }) => [s.dueDate, s.evaluated],
        ),
      ).toEqual([
        ["2026-03-09", false],
        ["2026-03-09", false],
        ["2026-03-09", false],
      ]);
      expect((await restructure()).body.detail).toBe("not_restructuring");

      // Round 2: the same sinodales; rejecting again cancels and frees the students.
      for (const b of t.apis) await evaluate(b, t.id, "reject");
      const view = (await t.apis[0]!.get(`/api/protocolos/${t.id}`)).body;
      expect(view.evaluaciones).toHaveLength(6); // both rounds, nothing was thrown away
      const end = await dictamen(t.staff, t.id, "Sigue sin cumplir");
      expect(end.body.state).toBe("canceled");
      expect(await prisma.protocoloMiembro.count({ where: { endedAt: null } })).toBe(0);
      expect((await t.ana.api.get("/api/protocolos/mine")).body.protocolo).toBeNull();
      expect((await t.ana.api.post("/api/protocolos", { title: "Otro intento" })).status).toBe(201);
    });

    it("late sinodales are flagged to the academia, removed by the jefe, and the review resumes when the slot refills", async () => {
      const t = await reviewing();
      await evaluate(t.apis[0]!, t.id, "approve");
      await t.cal.at("2026-03-05"); // past 27 Feb
      const queue = (await t.j.get("/api/protocolos/sinodales/queue")).body.items;
      expect(
        queue.map((i: { slot: number; overdue: boolean; evaluated: boolean }) => [
          i.slot,
          i.overdue,
          i.evaluated,
        ]),
      ).toEqual([
        [1, false, true],
        [2, true, false],
        [3, true, false],
      ]);
      expect(queue[1].state).toBe("in_evaluation");

      // Someone who has uploaded cannot be removed; a late one can, by the jefe or personal.
      expect((await t.j.post(slot(t.id, 1, "unassign"))).body.detail).toBe("already_evaluated");
      expect((await t.j.post(slot(t.id, 2, "unassign"))).status).toBe(204);
      const mid = (await t.staff.get(`/api/protocolos/${t.id}`)).body;
      expect(mid.state).toBe("sinodal_selection");
      expect(mid.sinodales[1]).toMatchObject({ sinodal: null, dueDate: null });
      // The others keep evaluating.
      const late = await evaluate(t.apis[2]!, t.id, "approve");
      expect(late.status).toBe(201);
      expect(late.body.state).toBe("sinodal_selection");
      expect((await staffUnassignCheck(t)).status).toBe(409);

      // A replacement refills the slot: the review resumes by itself, with a fresh clock for them only.
      const back = await t.j.post(slot(t.id, 2, "assign"), { profesorId: t.spare.id });
      expect(back.status).toBe(204);
      const view = (await t.staff.get(`/api/protocolos/${t.id}`)).body;
      expect(view.state).toBe("in_evaluation");
      expect(view.sinodales.map((s: { dueDate: string }) => s.dueDate)).toEqual([
        "2026-02-27",
        "2026-03-12",
        "2026-02-27",
      ]);
      expect(view.timeline.map((e: { kind: string }) => e.kind)).toEqual(
        expect.arrayContaining(["sinodal_removed", "review_resumed"]),
      );
      const replaced = await evaluate(await asProf(t.spare), t.id, "approve");
      expect(replaced.body.state).toBe("awaiting_dictamen");
      // The removed one is out of the protocolo.
      expect((await t.apis[1]!.get(`/api/protocolos/${t.id}`)).status).toBe(404);
    });

    it("tells jefes, sinodales, the team and personal at each step, with links that fit each reader", async () => {
      const t = await reviewing();
      const staffId = (await prisma.user.findFirstOrThrow({ where: { type: "PERSONAL_CATT" } })).id;
      // Personal confirmed the academias: the jefe (not personal) is told; each sinodal was named.
      const [slotOpen] = await told(t.jefe.id, "protocolo.academias_confirmed", 1);
      expect(slotOpen).toMatchObject({ url: "/sinodales" });
      for (const m of t.sinodales) {
        const [named] = await told(m.id, "protocolo.sinodal_assigned");
        expect(named!.url).toBe("/sinodales");
        await told(m.id, "protocolo.review_started");
      }
      // The student never learns who the sinodales are.
      await notTold(t.ana.id, "protocolo.sinodal_assigned");
      expect((await told(t.ana.id, "protocolo.review_started"))[0]!.url).toBe("/protocolo");
      await told(t.dir.id, "protocolo.review_started");
      // Personal started it themselves: not told.
      await notTold(staffId, "protocolo.review_started");

      // Evaluations: personal hears each one, and that all three are in.
      await evaluate(t.apis[0]!, t.id, "approve");
      await evaluate(t.apis[1]!, t.id, "reject");
      await evaluate(t.apis[2]!, t.id, "approve");
      await told(staffId, "protocolo.evaluation_uploaded", 3);
      await told(staffId, "protocolo.evaluations_complete");
      await notTold(t.ana.id, "protocolo.evaluation_uploaded");
      await notTold(t.sinodales[0]!.id, "protocolo.evaluation_uploaded");

      // The dictamen goes to students, directores and sinodales; the actor (personal) is excluded.
      await dictamen(t.staff, t.id, "Falta metodología");
      const [rejected] = await told(t.ana.id, "protocolo.dictamen_rejected");
      expect(rejected).toMatchObject({
        title: "Dictamen: el protocolo debe reestructurarse",
        body: "Original. Motivo: Falta metodología",
        url: "/protocolo",
      });
      await told(t.dir.id, "protocolo.dictamen_rejected");
      await told(t.sinodales[1]!.id, "protocolo.dictamen_rejected");
      await notTold(staffId, "protocolo.dictamen_rejected");

      // Second round: restructuring sends it back to the sinodales, directores and personal.
      const fresh = await file(t.ana.api, "formato2");
      await t.ana.api.put(`/api/protocolos/${t.id}/formato`, { archivoId: fresh.body.id });
      expect((await t.ana.api.post(`/api/protocolos/${t.id}/restructure`)).status).toBe(201);
      await told(t.dir.id, "protocolo.restructured");
      await told(staffId, "protocolo.restructured");
      await told(t.sinodales[0]!.id, "protocolo.restructured");
      await notTold(t.ana.id, "protocolo.restructured");

      // Removing a sinodal tells only them.
      await t.j.post(slot(t.id, 3, "unassign"));
      expect((await told(t.sinodales[2]!.id, "protocolo.sinodal_removed"))[0]!.title).toBe(
        "Ya no eres sinodal de un protocolo",
      );
    });

    it("reminds sinodales the day before the due date and, with personal, once it is overdue", async () => {
      const t = await reviewing(); // started Fri 20 Feb 2026: due Fri 27 Feb
      const staffId = (await prisma.user.findFirstOrThrow({ where: { type: "PERSONAL_CATT" } })).id;
      const scan = () => app.get(SchedulerService).run("protocolo.review-deadlines");
      await scan(); // nothing is due yet
      await notTold(t.sinodales[0]!.id, "protocolo.review_due");

      // The first sinodal already evaluated: only the other two are reminded.
      await evaluate(t.apis[0]!, t.id, "approve");
      await t.cal.at("2026-02-26"); // the day before
      await scan();
      await told(t.sinodales[1]!.id, "protocolo.review_due");
      await told(t.sinodales[2]!.id, "protocolo.review_due");
      await notTold(t.sinodales[0]!.id, "protocolo.review_due");
      await notTold(staffId, "protocolo.review_due");
      await notTold(t.ana.id, "protocolo.review_due");
      expect((await told(t.sinodales[1]!.id, "protocolo.review_due"))[0]).toMatchObject({
        title: "Mañana vence tu evaluación de un protocolo",
        url: "/sinodales",
      });
      // Running again the same day changes nothing.
      await scan();
      await scan();
      await told(t.sinodales[1]!.id, "protocolo.review_due");

      // Overdue: the two sinodales and personal (one entry per late slot), once.
      await t.cal.at("2026-03-02");
      await scan();
      await scan();
      await told(t.sinodales[2]!.id, "protocolo.review_overdue");
      await notTold(t.sinodales[0]!.id, "protocolo.review_overdue");
      const late = await told(staffId, "protocolo.review_overdue", 2);
      expect(late[0]!.title).toBe("Una evaluación de sinodal está vencida");
      expect((await told(t.sinodales[1]!.id, "protocolo.review_overdue"))[0]!.title).toBe(
        "Tu evaluación de un protocolo está vencida",
      );
    });

    it("moving the demo clock runs the scanners without waiting for the schedule", async () => {
      const t = await reviewing();
      await t.cal.at("2026-02-26");
      // The queue hands the job to the API shortly (polling); wait longer than for plain events.
      for (let n = 0; n < 300; n++) {
        if (
          (await notifications(t.sinodales[0]!.id)).some((x) => x.type === "protocolo.review_due")
        )
          break;
        await new Promise((r) => setTimeout(r, 50));
      }
      await told(t.sinodales[0]!.id, "protocolo.review_due");
    }, 30_000);

    /** Personal can also remove, but not someone who already uploaded. */
    async function staffUnassignCheck(t: { staff: Browser; id: string }) {
      return t.staff.post(slot(t.id, 3, "unassign"));
    }
  });
});
