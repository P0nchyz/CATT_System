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
import type { TtStage } from "../src/generated/prisma/client.js";

const PASS = "purple turtle sandwich";
const NO_ID = "0198f0a2-0000-7000-8000-000000000000";

describe("Seguimiento: groups, placement and the track rule (e2e)", () => {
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

  const group = (periodoId: string, titularId: string, over: object = {}) => ({
    code: "7AM1",
    stage: "tt_i",
    periodoId,
    startsOn: "2026-02-01",
    endsOn: "2026-05-30",
    titularId,
    ...over,
  });

  describe("groups", () => {
    it("personal creates, edits and deletes draft groups; the code is unique ignoring case", async () => {
      const p1 = await periodo(2026, 1, "2026-01-19", "2026-06-12");
      const titular = await profesor("titular");
      const admin = await loggedIn("rooty");

      const created = await admin.post("/api/admin/grupos", group(p1, titular.id));
      expect(created.status).toBe(201);
      expect(created.body).toMatchObject({
        code: "7AM1",
        stage: "tt_i",
        state: "draft",
        protocolos: 0,
        periodo: { label: "2026/1" },
        titular: { userId: titular.id },
      });
      const id = created.body.id as string;

      // Unique ignoring case, and trimmed.
      const dup = await admin.post("/api/admin/grupos", group(p1, titular.id, { code: " 7am1 " }));
      expect(dup.status).toBe(409);
      expect(dup.body.detail).toBe("code_taken");

      // The same code is fine in another period (and a draft can move there, but not into a clash).
      const p2 = await periodo(2026, 2, "2026-08-03", "2026-12-18");
      const later = await admin.post(
        "/api/admin/grupos",
        group(p2, titular.id, { startsOn: "2026-08-10", endsOn: "2026-12-01" }),
      );
      expect(later.status).toBe(201);
      expect(later.body.code).toBe("7AM1");
      const clash = await admin.post(
        "/api/admin/grupos",
        group(p2, titular.id, { startsOn: "2026-08-10", endsOn: "2026-12-01", code: "7am1" }),
      );
      expect(clash.body.detail).toBe("code_taken");
      await admin.del(`/api/admin/grupos/${later.body.id}`);

      // Dates must lie inside the period; the titular must be an active profesor.
      const outside = await admin.post(
        "/api/admin/grupos",
        group(p1, titular.id, { code: "X1", startsOn: "2026-01-01" }),
      );
      expect(outside.status).toBe(400);
      expect(outside.body.detail).toBe("dates_invalid");
      const student = await alumno("2020630001");
      const notProf = await admin.post("/api/admin/grupos", group(p1, student.id, { code: "X2" }));
      expect(notProf.status).toBe(404);
      expect(notProf.body.detail).toBe("profesor_not_found");
      expect(
        (await admin.post("/api/admin/grupos", group(NO_ID, titular.id, { code: "X3" }))).status,
      ).toBe(404);

      // Edit anything while it is a draft with nothing placed.
      const other = await profesor("otro");
      const edited = await admin.patch(`/api/admin/grupos/${id}`, {
        code: "7AM2",
        stage: "tt_ii",
        titularId: other.id,
      });
      expect(edited.status).toBe(200);
      expect(edited.body).toMatchObject({
        code: "7AM2",
        stage: "tt_ii",
        titular: { userId: other.id },
      });

      const list = await admin.get(`/api/admin/grupos?periodoId=${p1}`);
      expect(list.body.items.map((g: { code: string }) => g.code)).toEqual(["7AM2"]);

      expect((await admin.del(`/api/admin/grupos/${id}`)).status).toBe(204);
      expect((await admin.get(`/api/admin/grupos/${id}`)).status).toBe(404);
    });

    it("only personal manages groups; a profesor sees the ones they head", async () => {
      const p1 = await periodo(2026, 1, "2026-01-19", "2026-06-12");
      const titular = await profesor("titular");
      const admin = await loggedIn("rooty");
      const g = await admin.post("/api/admin/grupos", group(p1, titular.id));

      expect((await titular.api.get("/api/admin/grupos")).status).toBe(403);
      expect((await titular.api.post("/api/admin/grupos", group(p1, titular.id))).status).toBe(403);
      const student = await alumno("2020630002");
      expect((await student.api.get("/api/admin/grupos")).status).toBe(403);

      const mine = await titular.api.get("/api/grupos/mine");
      expect(mine.status).toBe(200);
      expect(mine.body.titular.map((x: { id: string }) => x.id)).toEqual([g.body.id]);
      expect(mine.body.seguimiento).toEqual([]);
      expect((await student.api.get("/api/grupos/mine")).status).toBe(403);
    });
  });

  describe("placing protocolos", () => {
    async function scene() {
      const p1 = await periodo(2026, 1, "2026-01-19", "2026-06-12");
      const titular = await profesor("titular");
      const segui = await profesor("segui");
      const dir = await profesor("dir");
      const sin = await profesor("sin");
      const a = await alumno("2020630010");
      const b = await alumno("2020630011");
      const prot = await approved({
        members: [a.id, b.id],
        directores: [dir.id],
        sinodales: [sin.id],
        periodoId: p1,
      });
      const admin = await loggedIn("rooty");
      return { p1, titular, segui, dir, sin, a, b, prot, admin };
    }

    it("lists what waits for a group with the stage it needs, and places it in a draft group", async () => {
      const s = await scene();
      const pending = await s.admin.get("/api/admin/grupos/pendientes");
      expect(pending.body.items).toHaveLength(1);
      expect(pending.body.items[0]).toMatchObject({
        id: s.prot.id,
        track: "normal",
        nextStage: "tt_i",
        publicId: s.prot.publicId,
      });
      expect(pending.body.items[0].miembros).toHaveLength(2);

      const g = await s.admin.post("/api/admin/grupos", group(s.p1, s.titular.id));
      const placed = await s.admin.post(`/api/admin/grupos/${g.body.id}/protocolos`, {
        protocoloId: s.prot.id,
        seguimientoId: s.segui.id,
      });
      expect(placed.status).toBe(201);
      expect(placed.body.protocolos).toBe(1);
      expect(placed.body.ejecuciones[0]).toMatchObject({
        state: "assigned",
        seguimiento: { userId: s.segui.id },
        protocolo: { id: s.prot.id, track: "normal" },
      });
      expect((await prisma.protocolo.findUniqueOrThrow({ where: { id: s.prot.id } })).state).toBe(
        "GROUP_ASSIGNED",
      );
      // One attempt per student.
      expect(await prisma.intento.count()).toBe(2);
      expect((await s.admin.get("/api/admin/grupos/pendientes")).body.items).toEqual([]);

      // Told: the team, the director, the seguimiento and the titular, each in their words.
      const [mine] = await told(s.a.id, "protocolo.group_assigned");
      expect(mine!.title).toContain("7AM1");
      await told(s.dir.id, "protocolo.group_assigned");
      expect((await told(s.segui.id, "protocolo.group_assigned"))[0]!.title).toContain(
        "seguimiento",
      );
      expect((await told(s.titular.id, "protocolo.group_assigned"))[0]!.title).toContain(
        "tu grupo",
      );
      await notTold(s.sin.id, "protocolo.group_assigned");

      // The team sees where it is placed; titular and seguimiento can open the protocolo.
      const detail = await s.a.api.get("/api/protocolos/mine");
      expect(detail.body.protocolo).toMatchObject({
        state: "group_assigned",
        track: "normal",
        ejecuciones: [
          {
            stage: "tt_i",
            state: "assigned",
            grupo: { code: "7AM1", published: false },
            titular: { userId: s.titular.id },
            seguimiento: { userId: s.segui.id },
          },
        ],
      });
      expect((await s.titular.api.get(`/api/protocolos/${s.prot.id}`)).status).toBe(200);
      expect((await s.segui.api.get(`/api/protocolos/${s.prot.id}`)).status).toBe(200);
      const follows = await s.segui.api.get("/api/grupos/mine");
      expect(follows.body.seguimiento).toMatchObject([
        { grupo: { code: "7AM1" }, protocolo: { id: s.prot.id } },
      ]);
    });

    it("refuses a titular or seguimiento tied to the protocolo, the wrong stage and a second placement", async () => {
      const s = await scene();
      const g = await s.admin.post("/api/admin/grupos", group(s.p1, s.titular.id));
      const place = (groupId: string, protocoloId: string, seguimientoId: string) =>
        s.admin.post(`/api/admin/grupos/${groupId}/protocolos`, { protocoloId, seguimientoId });

      // The seguimiento is not a director or a sinodal of the protocolo.
      const byDirector = await place(g.body.id, s.prot.id, s.dir.id);
      expect(byDirector.status).toBe(409);
      expect(byDirector.body.detail).toBe("seguimiento_conflict");
      expect((await place(g.body.id, s.prot.id, s.sin.id)).body.detail).toBe(
        "seguimiento_conflict",
      );
      expect((await place(g.body.id, s.prot.id, s.a.id)).body.detail).toBe("profesor_not_found");

      // The titular is not a director or a sinodal of it either.
      const heads = await s.admin.post(
        "/api/admin/grupos",
        group(s.p1, s.dir.id, { code: "7AM9" }),
      );
      const byTitular = await place(heads.body.id, s.prot.id, s.segui.id);
      expect(byTitular.status).toBe(409);
      expect(byTitular.body.detail).toBe("titular_conflict");
      const sinHeads = await s.admin.post(
        "/api/admin/grupos",
        group(s.p1, s.sin.id, { code: "7AM8" }),
      );
      expect((await place(sinHeads.body.id, s.prot.id, s.segui.id)).body.detail).toBe(
        "titular_conflict",
      );

      // The titular may follow the protocolo too.
      // The stage must be the one it needs.
      const tt2 = await s.admin.post(
        "/api/admin/grupos",
        group(s.p1, s.titular.id, { code: "8AM1", stage: "tt_ii" }),
      );
      const wrong = await place(tt2.body.id, s.prot.id, s.segui.id);
      expect(wrong.status).toBe(409);
      expect(wrong.body.detail).toBe("wrong_stage");
      expect(wrong.body.title).toContain("TT-I");

      expect((await place(g.body.id, NO_ID, s.segui.id)).status).toBe(404);
      // Placed once, it is no longer waiting.
      expect((await place(g.body.id, s.prot.id, s.titular.id)).status).toBe(201);
      const again = await place(g.body.id, s.prot.id, s.segui.id);
      expect(again.status).toBe(409);
      expect(again.body.detail).toBe("not_awaiting_start");
    });

    it("publishing starts the stage of the placed protocolo; later placements start at once", async () => {
      const s = await scene();
      const g = await s.admin.post("/api/admin/grupos", group(s.p1, s.titular.id));
      await s.admin.post(`/api/admin/grupos/${g.body.id}/protocolos`, {
        protocoloId: s.prot.id,
        seguimientoId: s.segui.id,
      });

      const published = await s.admin.post(`/api/admin/grupos/${g.body.id}/publish`);
      expect(published.status).toBe(200);
      expect(published.body).toMatchObject({ state: "published" });
      expect(published.body.ejecuciones[0].state).toBe("in_progress");
      expect((await prisma.protocolo.findUniqueOrThrow({ where: { id: s.prot.id } })).state).toBe(
        "TT_I",
      );
      expect((await s.a.api.get("/api/protocolos/mine")).body.protocolo).toMatchObject({
        state: "tt_i",
        ejecuciones: [{ state: "in_progress", grupo: { published: true } }],
      });
      await told(s.a.id, "protocolo.stage_started");
      await told(s.sin.id, "protocolo.stage_started");
      await told(s.segui.id, "protocolo.stage_started");

      // Published: fixed and permanent; publishing twice is refused.
      expect((await s.admin.post(`/api/admin/grupos/${g.body.id}/publish`)).body.detail).toBe(
        "group_not_draft",
      );
      expect((await s.admin.del(`/api/admin/grupos/${g.body.id}`)).body.detail).toBe(
        "group_not_draft",
      );
      const locked = await s.admin.patch(`/api/admin/grupos/${g.body.id}`, { stage: "tt_r" });
      expect(locked.body.detail).toBe("group_locked");
      expect(
        (await s.admin.patch(`/api/admin/grupos/${g.body.id}`, { endsOn: "2026-06-01" })).status,
      ).toBe(200);

      // A protocolo placed in a published group starts immediately.
      const c = await alumno("2020630012");
      const second = await approved({
        members: [c.id],
        directores: [s.dir.id],
        periodoId: s.p1,
      });
      const placed = await s.admin.post(`/api/admin/grupos/${g.body.id}/protocolos`, {
        protocoloId: second.id,
        seguimientoId: s.segui.id,
      });
      expect(placed.status).toBe(201);
      expect((await prisma.protocolo.findUniqueOrThrow({ where: { id: second.id } })).state).toBe(
        "TT_I",
      );
      expect(await prisma.ejecucion.count({ where: { state: "IN_PROGRESS" } })).toBe(2);
    });

    it("takes a protocolo out before the start, moves it between groups and changes its seguimiento", async () => {
      const s = await scene();
      const g1 = await s.admin.post("/api/admin/grupos", group(s.p1, s.titular.id));
      const g2 = await s.admin.post(
        "/api/admin/grupos",
        group(s.p1, s.titular.id, { code: "7AM2" }),
      );
      const placed = await s.admin.post(`/api/admin/grupos/${g1.body.id}/protocolos`, {
        protocoloId: s.prot.id,
        seguimientoId: s.segui.id,
      });
      const ejecucionId = placed.body.ejecuciones[0].id as string;

      // Group in use cannot be deleted; taking the protocolo out frees it.
      expect((await s.admin.del(`/api/admin/grupos/${g1.body.id}`)).body.detail).toBe(
        "group_in_use",
      );
      expect(
        (await s.admin.patch(`/api/admin/grupos/${g1.body.id}`, { code: "7AM1B" })).status,
      ).toBe(200);
      expect(
        (await s.admin.patch(`/api/admin/grupos/${g1.body.id}`, { stage: "tt_r" })).body.detail,
      ).toBe("group_locked");

      // Move to another group of the same stage; change the seguimiento.
      const moved = await s.admin.patch(`/api/admin/ejecuciones/${ejecucionId}`, {
        grupoId: g2.body.id,
      });
      expect(moved.status).toBe(200);
      expect(moved.body.code).toBe("7AM2");
      expect(moved.body.ejecuciones).toHaveLength(1);
      await told(s.a.id, "protocolo.group_changed");

      const other = await profesor("segui2");
      const changed = await s.admin.patch(`/api/admin/ejecuciones/${ejecucionId}`, {
        seguimientoId: other.id,
      });
      expect(changed.body.ejecuciones[0].seguimiento.userId).toBe(other.id);
      await told(other.id, "protocolo.seguimiento_named");
      await told(s.segui.id, "protocolo.seguimiento_removed");
      const tied = await s.admin.patch(`/api/admin/ejecuciones/${ejecucionId}`, {
        seguimientoId: s.dir.id,
      });
      expect(tied.body.detail).toBe("seguimiento_conflict");
      const stage2 = await s.admin.post(
        "/api/admin/grupos",
        group(s.p1, s.titular.id, { code: "8AM1", stage: "tt_ii" }),
      );
      expect(
        (await s.admin.patch(`/api/admin/ejecuciones/${ejecucionId}`, { grupoId: stage2.body.id }))
          .body.detail,
      ).toBe("wrong_stage");

      // Out again: back to waiting.
      const out = await s.admin.del(`/api/admin/ejecuciones/${ejecucionId}`);
      expect(out.status).toBe(200);
      expect(out.body.ejecuciones).toEqual([]);
      expect((await prisma.protocolo.findUniqueOrThrow({ where: { id: s.prot.id } })).state).toBe(
        "AWAITING_START",
      );
      expect(await prisma.intento.count()).toBe(0);
      await told(s.a.id, "protocolo.group_removed");

      // Once started, it cannot be taken out, and only moves to a published group.
      await s.admin.post(`/api/admin/grupos/${g1.body.id}/protocolos`, {
        protocoloId: s.prot.id,
        seguimientoId: s.segui.id,
      });
      const running = (await s.admin.get(`/api/admin/grupos/${g1.body.id}`)).body.ejecuciones[0]
        .id as string;
      await s.admin.post(`/api/admin/grupos/${g1.body.id}/publish`);
      expect((await s.admin.del(`/api/admin/ejecuciones/${running}`)).body.detail).toBe(
        "ejecucion_started",
      );
      expect(
        (await s.admin.patch(`/api/admin/ejecuciones/${running}`, { grupoId: g2.body.id })).body
          .detail,
      ).toBe("group_not_published");
      await s.admin.post(`/api/admin/grupos/${g2.body.id}/publish`);
      const away = await s.admin.patch(`/api/admin/ejecuciones/${running}`, {
        grupoId: g2.body.id,
      });
      expect(away.status).toBe(200);
      expect((await prisma.protocolo.findUniqueOrThrow({ where: { id: s.prot.id } })).state).toBe(
        "TT_I",
      );
    });

    it("the next stage after a passed TT-I is TT-II, in a later period", async () => {
      const s = await scene();
      const p2 = await periodo(2026, 2, "2026-08-03", "2026-12-18");
      const g1 = await s.admin.post("/api/admin/grupos", group(s.p1, s.titular.id));
      await s.admin.post(`/api/admin/grupos/${g1.body.id}/protocolos`, {
        protocoloId: s.prot.id,
        seguimientoId: s.segui.id,
      });
      // What the finalization will leave: TT-I finalized, everyone passed, waiting again.
      await prisma.ejecucion.updateMany({
        data: { state: "FINALIZED", finalizedAt: new Date() },
      });
      await prisma.intento.updateMany({ data: { finalGrade: 9, passed: true } });
      await prisma.protocolo.update({
        where: { id: s.prot.id },
        data: { state: "AWAITING_START" },
      });

      expect((await s.admin.get("/api/admin/grupos/pendientes")).body.items[0]).toMatchObject({
        nextStage: "tt_ii",
        track: "normal",
      });
      const sameTerm = await s.admin.post(
        "/api/admin/grupos",
        group(s.p1, s.titular.id, { code: "8AM1", stage: "tt_ii" }),
      );
      const early = await s.admin.post(`/api/admin/grupos/${sameTerm.body.id}/protocolos`, {
        protocoloId: s.prot.id,
        seguimientoId: s.segui.id,
      });
      expect(early.status).toBe(409);
      expect(early.body.detail).toBe("period_invalid");

      const later = await s.admin.post(
        "/api/admin/grupos",
        group(p2, s.titular.id, {
          code: "8AM2",
          stage: "tt_ii",
          startsOn: "2026-08-10",
          endsOn: "2026-12-10",
        }),
      );
      const ok = await s.admin.post(`/api/admin/grupos/${later.body.id}/protocolos`, {
        protocoloId: s.prot.id,
        seguimientoId: s.segui.id,
      });
      expect(ok.status).toBe(201);
      // The protocolo keeps both stages in its history.
      const detail = await s.admin.get(`/api/protocolos/${s.prot.id}`);
      expect(detail.body.ejecuciones.map((e: { stage: string }) => e.stage)).toEqual([
        "tt_i",
        "tt_ii",
      ]);
    });
  });

  describe("the track rule", () => {
    it("recovery students cannot team up with normal ones; a recovery protocolo is marked and waits for TT-R", async () => {
      const p1 = await periodo(2026, 1, "2026-01-19", "2026-06-12");
      const titular = await profesor("titular");
      const dir = await profesor("dir");
      const failed = await alumno("2020630020");
      const fresh = await alumno("2020630021");
      const failedToo = await alumno("2020630022");
      await pastAttempt(failed.id, "TT_II", false, p1, titular.id);
      await pastAttempt(failedToo.id, "TT_R", false, p1, titular.id);
      // A failed TT-I does not make a recovery student; a passed attempt neither.
      const first = await alumno("2020630023");
      await pastAttempt(first.id, "TT_I", false, p1, titular.id);

      // The search offers only students of the searcher's own track.
      const search = (b: Browser, q: string) => b.get(`/api/protocolos/alumnos?q=${q}`);
      const names = async (b: Browser) =>
        ((await search(b, "Alumno202063")).body.items as { numeroBoleta: string }[])
          .map((x) => x.numeroBoleta)
          .sort();
      expect(await names(failed.api)).toEqual(["2020630022"]);
      expect(await names(fresh.api)).toEqual(["2020630023"]);

      // A recovery draft is marked, and refuses a normal student's invitation and acceptance.
      const draft = await failed.api.post("/api/protocolos", { title: "Rescate" });
      expect(draft.body.track).toBe("recovery");
      const refused = await failed.api.post(`/api/protocolos/${draft.body.id}/invitations`, {
        alumnoId: fresh.id,
      });
      expect(refused.status).toBe(409);
      expect(refused.body.detail).toBe("track_mismatch");
      expect(
        (
          await failed.api.post(`/api/protocolos/${draft.body.id}/invitations`, {
            alumnoId: failedToo.id,
          })
        ).status,
      ).toBe(204);
      // Forced in by the database (stale invitation): accepting is checked again.
      await prisma.protocoloInvitacion.create({
        data: { protocoloId: draft.body.id, alumnoId: fresh.id, invitedById: failed.id },
      });
      const accept = await fresh.api.post(`/api/protocolos/${draft.body.id}/invitations/accept`);
      expect(accept.status).toBe(409);
      expect(accept.body.detail).toBe("track_mismatch");
      expect(
        (await failedToo.api.post(`/api/protocolos/${draft.body.id}/invitations/accept`)).status,
      ).toBe(204);

      // The list marks recovery protocolos too.
      const listed = await (await loggedIn("rooty")).get("/api/protocolos");
      expect(listed.body.items[0]).toMatchObject({ track: "recovery" });

      // Approved, it waits for a TT-R group, not a TT-I one.
      await prisma.protocolo.update({
        where: { id: draft.body.id },
        data: { state: "AWAITING_START", periodoId: p1 },
      });
      await prisma.protocoloDirector.create({
        data: { protocoloId: draft.body.id, position: 1, profesorId: dir.id },
      });
      const admin = await loggedIn("rooty");
      expect((await admin.get("/api/admin/grupos/pendientes")).body.items[0]).toMatchObject({
        track: "recovery",
        nextStage: "tt_r",
      });
      const g1 = await admin.post("/api/admin/grupos", group(p1, titular.id));
      expect(
        (
          await admin.post(`/api/admin/grupos/${g1.body.id}/protocolos`, {
            protocoloId: draft.body.id,
            seguimientoId: titular.id,
          })
        ).body.detail,
      ).toBe("wrong_stage");
      const g2 = await admin.post(
        "/api/admin/grupos",
        group(p1, titular.id, { code: "9RM1", stage: "tt_r" }),
      );
      const ok = await admin.post(`/api/admin/grupos/${g2.body.id}/protocolos`, {
        protocoloId: draft.body.id,
        seguimientoId: titular.id,
      });
      expect(ok.status).toBe(201);
      expect(ok.body.ejecuciones[0].protocolo.track).toBe("recovery");
    });

    it("submit re-checks that every member shares the track", async () => {
      await periodo(2026, 1, "2026-01-19", "2026-06-12");
      const titular = await profesor("titular");
      const p = (await prisma.periodo.findFirstOrThrow()).id;
      const failed = await alumno("2020630030");
      const fresh = await alumno("2020630031");
      await pastAttempt(failed.id, "TT_R", false, p, titular.id);
      const draft = await fresh.api.post("/api/protocolos", { title: "Mixto" });
      // A member who became recovery after joining (a result changed): the submit refuses.
      await prisma.protocoloMiembro.create({
        data: { protocoloId: draft.body.id, alumnoId: failed.id },
      });
      const res = await fresh.api.post(`/api/protocolos/${draft.body.id}/submit`);
      expect(res.status).toBe(409);
      expect(res.body.detail).toBe("track_mismatch");
    });
  });
});
