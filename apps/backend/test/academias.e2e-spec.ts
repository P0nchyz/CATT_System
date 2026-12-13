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

describe("Academias (e2e)", () => {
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
      put: (url: string, body: object = {}) => agent.put(url).set(CSRF_HEADER, token).send(body),
      patch: (url: string, body: object = {}) =>
        agent.patch(url).set(CSRF_HEADER, token).send(body),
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

  /** A profesor with an account (invitation accepted), plus a session for them. */
  async function profesor(username: string) {
    const admin = await asAdmin();
    const invited = await admin.post("/api/admin/profesores", { name: username, lastName: "Prof" });
    const anon = browser();
    await anon.csrf();
    const accepted = await anon.post("/api/invitations/accept", {
      token: invited.body.token,
      username,
      password: PASS,
    });
    expect(accepted.status).toBeLessThan(300);
    return { id: invited.body.userId as string, session: () => loggedIn(username) };
  }

  async function createAcademia(admin: Browser, nombre = "Sistemas", jefeId?: string) {
    const res = await admin.post("/api/admin/academias", { nombre, jefeId });
    expect(res.status).toBe(201);
    return res.body as { id: string };
  }

  const memberIds = async (academiaId: string) =>
    (await prisma.academiaMiembro.findMany({ where: { academiaId } }))
      .map((m) => m.profesorId)
      .sort();
  const actions = async () => (await prisma.auditLog.findMany()).map((e) => e.action);

  describe("administration (personal_CATT)", () => {
    it("creates, renames and deletes; names are not unique", async () => {
      const admin = await asAdmin();
      const a = await createAcademia(admin, "Sistemas");
      const b = await createAcademia(admin, "Sistemas");
      expect(b.id).not.toBe(a.id);

      const renamed = await admin.patch(`/api/admin/academias/${a.id}`, { nombre: "Cómputo" });
      expect(renamed.status).toBe(200);
      expect(renamed.body).toMatchObject({ nombre: "Cómputo", jefe: null, miembrosCount: 0 });

      expect((await admin.del(`/api/admin/academias/${a.id}`)).status).toBe(204);
      expect(await prisma.academia.count()).toBe(1);
      expect((await admin.del(`/api/admin/academias/${a.id}`)).status).toBe(404);
      expect((await admin.patch(`/api/admin/academias/${NO_ID}`, { nombre: "X" })).status).toBe(
        404,
      );
      expect((await admin.post("/api/admin/academias", { nombre: "  " })).status).toBe(400);
      expect(await actions()).toEqual(
        expect.arrayContaining(["academia.created", "academia.renamed", "academia.deleted"]),
      );
    });

    it("assigning a jefe makes them a member; creating with a jefe does too", async () => {
      const admin = await asAdmin();
      const ana = await profesor("ana");
      const luis = await profesor("luis");
      const a = await createAcademia(admin, "Sistemas", ana.id);
      expect(await memberIds(a.id)).toEqual([ana.id]);

      const b = await createAcademia(admin, "Redes");
      expect(
        (await admin.put(`/api/admin/academias/${b.id}/jefe`, { profesorId: luis.id })).status,
      ).toBe(204);
      expect(await memberIds(b.id)).toEqual([luis.id]);
      expect(await prisma.academia.findUniqueOrThrow({ where: { id: b.id } })).toMatchObject({
        jefeId: luis.id,
      });
      expect(await actions()).toEqual(
        expect.arrayContaining(["academia.jefe_assigned", "academia.member_added"]),
      );
    });

    it("a profesor can head at most one academia", async () => {
      const admin = await asAdmin();
      const ana = await profesor("ana");
      await createAcademia(admin, "Sistemas", ana.id);
      const b = await createAcademia(admin, "Redes");
      const res = await admin.put(`/api/admin/academias/${b.id}/jefe`, { profesorId: ana.id });
      expect(res.status).toBe(409);
      expect(res.body.detail).toBe("already_jefe_elsewhere");
      // Creating with a taken jefe rolls the academia back too.
      const created = await admin.post("/api/admin/academias", { nombre: "Z", jefeId: ana.id });
      expect(created.status).toBe(409);
      expect(await prisma.academia.count()).toBe(2);
    });

    it("only profesores can be jefe", async () => {
      const admin = await asAdmin();
      const a = await createAcademia(admin);
      const alumno = await identity.registerAlumno({
        numeroBoleta: "2020000001",
        name: "Al",
        lastName: "Umno",
        email: "a@example.com",
        phone: "5555555555",
        password: PASS,
      });
      for (const profesorId of [alumno.id, NO_ID]) {
        const res = await admin.put(`/api/admin/academias/${a.id}/jefe`, { profesorId });
        expect(res.status).toBe(404);
        expect(res.body.detail).toBe("profesor_not_found");
      }
    });

    it("replacing or clearing the jefe leaves the former one a member", async () => {
      const admin = await asAdmin();
      const ana = await profesor("ana");
      const luis = await profesor("luis");
      const a = await createAcademia(admin, "Sistemas", ana.id);

      await admin.put(`/api/admin/academias/${a.id}/jefe`, { profesorId: luis.id });
      expect(await memberIds(a.id)).toEqual([ana.id, luis.id].sort());

      expect((await admin.del(`/api/admin/academias/${a.id}/jefe`)).status).toBe(204);
      expect((await admin.del(`/api/admin/academias/${a.id}/jefe`)).status).toBe(204); // idempotent
      expect(await memberIds(a.id)).toEqual([ana.id, luis.id].sort());
      expect((await prisma.academia.findUniqueOrThrow({ where: { id: a.id } })).jefeId).toBeNull();
      // The former jefe is free to head another academia.
      const b = await createAcademia(admin, "Redes", ana.id);
      expect(b.id).toBeDefined();
    });

    it("deleting cascades to memberships and leaves profesores alone", async () => {
      const admin = await asAdmin();
      const ana = await profesor("ana");
      const a = await createAcademia(admin, "Sistemas", ana.id);
      await admin.del(`/api/admin/academias/${a.id}`);
      expect(await prisma.academiaMiembro.count()).toBe(0);
      expect(await prisma.profesor.count()).toBe(1);
    });

    it("is closed to everyone but personal_CATT", async () => {
      const anon = browser();
      await anon.csrf();
      expect((await anon.post("/api/admin/academias", { nombre: "X" })).status).toBe(401);
      const ana = await profesor("ana");
      const session = await ana.session();
      expect((await session.post("/api/admin/academias", { nombre: "X" })).status).toBe(403);
      expect((await session.patch(`/api/admin/academias/${NO_ID}`, { nombre: "X" })).status).toBe(
        403,
      );
      expect(
        (await session.put(`/api/admin/academias/${NO_ID}/jefe`, { profesorId: ana.id })).status,
      ).toBe(403);
      expect((await session.del(`/api/admin/academias/${NO_ID}`)).status).toBe(403);
    });
  });

  describe("members (the jefe)", () => {
    it("the jefe adds and removes members; nobody else can", async () => {
      const admin = await asAdmin();
      const ana = await profesor("ana");
      const luis = await profesor("luis");
      const eva = await profesor("eva");
      const a = await createAcademia(admin, "Sistemas", ana.id);
      const otra = await createAcademia(admin, "Redes", luis.id);
      const jefe = await ana.session();

      expect(
        (await jefe.post(`/api/academias/${a.id}/miembros`, { profesorId: eva.id })).status,
      ).toBe(204);
      expect(await memberIds(a.id)).toEqual([ana.id, eva.id].sort());
      const dup = await jefe.post(`/api/academias/${a.id}/miembros`, { profesorId: eva.id });
      expect(dup.status).toBe(409);
      expect(dup.body.detail).toBe("already_member");

      // A profesor can belong to several academias.
      const luisSession = await luis.session();
      expect(
        (await luisSession.post(`/api/academias/${otra.id}/miembros`, { profesorId: eva.id }))
          .status,
      ).toBe(204);

      // Not the jefe of THIS academia: neither another jefe, a plain member, nor personal_CATT.
      for (const who of [luisSession, await eva.session(), admin]) {
        const res = await who.post(`/api/academias/${a.id}/miembros`, { profesorId: luis.id });
        expect(res.status).toBe(403);
        expect((await who.del(`/api/academias/${a.id}/miembros/${eva.id}`)).status).toBe(403);
      }
      expect(await memberIds(a.id)).toEqual([ana.id, eva.id].sort());

      expect((await jefe.del(`/api/academias/${a.id}/miembros/${eva.id}`)).status).toBe(204);
      const gone = await jefe.del(`/api/academias/${a.id}/miembros/${eva.id}`);
      expect(gone.status).toBe(404);
      expect(gone.body.detail).toBe("not_member");
      expect(
        (await jefe.post(`/api/academias/${a.id}/miembros`, { profesorId: NO_ID })).status,
      ).toBe(404);
    });

    it("the jefe cannot be removed as member until personal_CATT unassigns them", async () => {
      const admin = await asAdmin();
      const ana = await profesor("ana");
      const luis = await profesor("luis");
      const a = await createAcademia(admin, "Sistemas", ana.id);
      const jefe = await ana.session();

      const res = await jefe.del(`/api/academias/${a.id}/miembros/${ana.id}`);
      expect(res.status).toBe(409);
      expect(res.body.detail).toBe("is_jefe");

      await admin.put(`/api/admin/academias/${a.id}/jefe`, { profesorId: luis.id });
      const next = await luis.session();
      expect((await next.del(`/api/academias/${a.id}/miembros/${ana.id}`)).status).toBe(204);
      // The former jefe lost the power along with the role.
      expect(
        (await jefe.post(`/api/academias/${a.id}/miembros`, { profesorId: ana.id })).status,
      ).toBe(403);
    });

    it("an academia without a jefe has nobody managing members", async () => {
      const admin = await asAdmin();
      const ana = await profesor("ana");
      const a = await createAcademia(admin);
      const session = await ana.session();
      expect(
        (await session.post(`/api/academias/${a.id}/miembros`, { profesorId: ana.id })).status,
      ).toBe(403);
      expect(
        (await admin.post(`/api/academias/${a.id}/miembros`, { profesorId: ana.id })).status,
      ).toBe(403);
    });

    it("audits every change with the acting user", async () => {
      const admin = await asAdmin();
      const ana = await profesor("ana");
      const eva = await profesor("eva");
      const a = await createAcademia(admin, "Sistemas", ana.id);
      const jefe = await ana.session();
      await jefe.post(`/api/academias/${a.id}/miembros`, { profesorId: eva.id });
      await jefe.del(`/api/academias/${a.id}/miembros/${eva.id}`);
      const log = await prisma.auditLog.findMany({
        where: { entityType: "academia" },
        orderBy: { seq: "asc" },
      });
      expect(log.map((e) => e.action)).toEqual([
        "academia.created",
        "academia.jefe_assigned",
        "academia.member_added",
        "academia.member_added",
        "academia.member_removed",
      ]);
      expect(log.at(-1)).toMatchObject({ actorId: ana.id, entityId: a.id });
    });
  });

  describe("reading", () => {
    it("any logged-in user lists academias, sees members and the profesor directory", async () => {
      const admin = await asAdmin();
      const ana = await profesor("ana");
      const eva = await profesor("eva");
      const a = await createAcademia(admin, "Sistemas", ana.id);
      await (await ana.session()).post(`/api/academias/${a.id}/miembros`, { profesorId: eva.id });
      await identity.registerAlumno({
        numeroBoleta: "2020000001",
        name: "Al",
        lastName: "Umno",
        email: "a@example.com",
        phone: "5555555555",
        password: PASS,
      });
      await prisma.account.updateMany({
        where: { username: "2020000001" },
        data: { status: "ACTIVE" },
      });
      const alumno = await loggedIn("2020000001");

      const list = await alumno.get("/api/academias");
      expect(list.status).toBe(200);
      expect(list.body.items).toEqual([
        expect.objectContaining({
          nombre: "Sistemas",
          miembrosCount: 2,
          jefe: expect.objectContaining({ userId: ana.id, status: "active" }),
        }),
      ]);
      const detail = await alumno.get(`/api/academias/${a.id}`);
      expect(detail.body.miembros.map((m: { userId: string }) => m.userId).sort()).toEqual(
        [ana.id, eva.id].sort(),
      );
      expect(detail.body.canManageMembers).toBe(false);
      expect(
        (await (await ana.session()).get(`/api/academias/${a.id}`)).body.canManageMembers,
      ).toBe(true);
      expect((await alumno.get(`/api/academias/${NO_ID}`)).status).toBe(404);

      const dir = await alumno.get("/api/profesores");
      expect(dir.body.items).toHaveLength(2);
      expect(JSON.stringify(dir.body)).not.toContain("username");

      const anon = browser();
      await anon.csrf();
      expect((await anon.get("/api/academias")).status).toBe(401);
      expect((await anon.get("/api/profesores")).status).toBe(401);
    });

    it("flags a jefe whose account was disabled, without blocking anything", async () => {
      const admin = await asAdmin();
      const ana = await profesor("ana");
      const a = await createAcademia(admin, "Sistemas", ana.id);
      await prisma.account.updateMany({ where: { username: "ana" }, data: { status: "DISABLED" } });
      const detail = await admin.get(`/api/academias/${a.id}`);
      expect(detail.body.jefe.status).toBe("disabled");
      const luis = await profesor("luis");
      expect(
        (await admin.put(`/api/admin/academias/${a.id}/jefe`, { profesorId: luis.id })).status,
      ).toBe(204);
    });

    it("pending (invited) profesores can be members and jefe", async () => {
      const admin = await asAdmin();
      const invited = await admin.post("/api/admin/profesores", { name: "Pen", lastName: "Ding" });
      const a = await createAcademia(admin, "Sistemas", invited.body.userId);
      const detail = await admin.get(`/api/academias/${a.id}`);
      expect(detail.body.jefe).toMatchObject({ status: "invited" });
    });
  });
});
