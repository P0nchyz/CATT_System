import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import type { App } from "supertest/types";
import { ARCHIVO_FIELD, CSRF_HEADER } from "@CATT_System/contracts";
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

describe("Propuestas and consultas (e2e)", () => {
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
    await prisma.$executeRaw`TRUNCATE users, archivos, conversations, propuestas_profesor, periodos, simulated_clock, audit_log, login_throttle, session, altcha_used_challenge RESTART IDENTITY CASCADE`;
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

  const text = "Quiero implementarla porque me interesa";

  it("a profesor manages proposals: only the title is required, public to alumnos, files, archive", async () => {
    const prof = await profesor("prof.uno");
    const other = await profesor("prof.dos");
    const ana = await alumno("2020630001");
    expect((await prof.api.post("/api/propuestas", { title: "  " })).status).toBe(400);
    expect((await ana.api.post("/api/propuestas", { title: "X" })).status).toBe(403);
    const made = await prof.api.post("/api/propuestas", { title: "Robot" });
    expect(made.status).toBe(201);
    expect(made.body).toMatchObject({
      title: "Robot",
      description: "",
      state: "open",
      isOwner: true,
    });
    const id = made.body.id as string;

    const edited = await prof.api.patch(`/api/propuestas/${id}`, { description: "Detalle" });
    expect(edited.body.description).toBe("Detalle");
    expect((await other.api.patch(`/api/propuestas/${id}`, { title: "Mía" })).body.detail).toBe(
      "not_owner",
    );

    // Files: only the owner's own PDFs, never an image, up to five.
    const pdfFile = await prof.api.upload(pdf("a"));
    const img = await prof.api.upload(png("i"), "?kind=image", "i.png");
    expect(
      (await prof.api.post(`/api/propuestas/${id}/archivos`, { archivoId: img.body.id })).body
        .detail,
    ).toBe("archivo_invalid");
    const foreign = await other.api.upload(pdf("f"));
    expect(
      (await prof.api.post(`/api/propuestas/${id}/archivos`, { archivoId: foreign.body.id })).body
        .detail,
    ).toBe("archivo_invalid");
    const withFile = await prof.api.post(`/api/propuestas/${id}/archivos`, {
      archivoId: pdfFile.body.id,
    });
    expect(withFile.body.archivos).toHaveLength(1);
    expect(
      (await prof.api.post(`/api/propuestas/${id}/archivos`, { archivoId: pdfFile.body.id })).body
        .detail,
    ).toBe("archivo_invalid");
    expect((await ana.api.get(`/api/archivos/${pdfFile.body.id}`)).status).toBe(200);
    for (let n = 0; n < 4; n++) {
      const f = await prof.api.upload(pdf(`n${n}`));
      expect(
        (await prof.api.post(`/api/propuestas/${id}/archivos`, { archivoId: f.body.id })).status,
      ).toBe(201);
    }
    const sixth = await prof.api.upload(pdf("six"));
    expect(
      (await prof.api.post(`/api/propuestas/${id}/archivos`, { archivoId: sixth.body.id })).body
        .detail,
    ).toBe("too_many_files");
    const removed = await prof.api.delete(`/api/propuestas/${id}/archivos/${pdfFile.body.id}`);
    expect(removed.body.archivos).toHaveLength(4);
    expect(await prisma.archivo.count({ where: { id: pdfFile.body.id } })).toBe(0);

    // Public list; archived ones hide from everyone but the owner and personal.
    expect((await ana.api.get("/api/propuestas")).body.items).toHaveLength(1);
    expect((await prof.api.get("/api/propuestas/mine")).body.items).toHaveLength(1);
    expect((await ana.api.get("/api/propuestas/mine")).status).toBe(403);
    expect((await ana.api.post(`/api/propuestas/${id}/archive`)).status).toBe(403);
    expect((await other.api.post(`/api/propuestas/${id}/archive`)).body.detail).toBe("not_owner");
    const archived = await prof.api.post(`/api/propuestas/${id}/archive`);
    expect(archived.body.state).toBe("archived");
    expect((await prof.api.post(`/api/propuestas/${id}/archive`)).body.detail).toBe(
      "invalid_transition",
    );
    expect((await ana.api.get("/api/propuestas")).body.items).toHaveLength(0);
    expect((await ana.api.get(`/api/propuestas/${id}`)).status).toBe(404);
    expect((await other.api.post(`/api/propuestas/${id}/unarchive`)).status).toBe(404);
    const staff = await loggedIn("rooty");
    expect((await staff.get(`/api/propuestas/${id}`)).status).toBe(200);
    expect((await prof.api.post(`/api/propuestas/${id}/unarchive`)).body.state).toBe("open");
  });

  it("inquiries: one per proposal, withdraw and ask again, accept, deny with a note, reverse a denial", async () => {
    const prof = await profesor("prof.uno");
    const ana = await alumno("2020630001");
    const beto = await alumno("2020630002", "Beto");
    const id = (await prof.api.post("/api/propuestas", { title: "Robot" })).body.id as string;

    expect((await prof.api.post(`/api/propuestas/${id}/consultas`, { message: text })).status).toBe(
      403,
    );
    expect((await ana.api.post(`/api/propuestas/${id}/consultas`, { message: " " })).status).toBe(
      400,
    );
    const sent = await ana.api.post(`/api/propuestas/${id}/consultas`, { message: text });
    expect(sent.status).toBe(201);
    expect(sent.body.myConsulta).toMatchObject({ state: "pending", message: text });
    expect(sent.body.canInquire).toBe(false);
    expect(sent.body.consultas).toEqual([]);
    expect(
      (await ana.api.post(`/api/propuestas/${id}/consultas`, { message: text })).body.detail,
    ).toBe("already_inquired");
    expect(((await ana.api.get("/api/consultas/mine")).body.items as unknown[]).length).toBe(1);
    expect((await prof.api.get("/api/propuestas/mine")).body.items[0].pendingConsultas).toBe(1);

    // The profesor sees the inquiries, and so the alumno's profile.
    const seen = (await prof.api.get(`/api/propuestas/${id}`)).body;
    expect(seen.consultas).toHaveLength(1);
    expect((await prof.api.get(`/api/users/${ana.id}/profile`)).status).toBe(200);
    expect((await prof.api.get(`/api/users/${beto.id}/profile`)).status).toBe(404);
    const cid = seen.consultas[0].id as string;

    // Withdraw and ask again; a withdrawn inquiry is invisible to the owner.
    expect(
      (await ana.api.post(`/api/propuestas/${id}/consultas/withdraw`)).body.myConsulta,
    ).toBeNull();
    expect((await prof.api.get(`/api/propuestas/${id}`)).body.consultas).toHaveLength(0);
    expect((await prof.api.post(`/api/propuestas/${id}/consultas/${cid}/accept`)).body.detail).toBe(
      "invalid_transition",
    );
    expect((await ana.api.post(`/api/propuestas/${id}/consultas/withdraw`)).body.detail).toBe(
      "consulta_not_found",
    );
    expect(
      (await ana.api.post(`/api/propuestas/${id}/consultas`, { message: "otra vez" })).body
        .myConsulta.message,
    ).toBe("otra vez");

    // Only the owner decides. Deny keeps the note; the student cannot ask again or withdraw it.
    expect((await beto.api.post(`/api/propuestas/${id}/consultas/${cid}/accept`)).status).toBe(403);
    const denied = await prof.api.post(`/api/propuestas/${id}/consultas/${cid}/deny`, {
      message: "Ya hay otro equipo",
    });
    expect(denied.body.consultas[0]).toMatchObject({
      state: "denied",
      response: "Ya hay otro equipo",
    });
    expect((await ana.api.get(`/api/propuestas/${id}`)).body.myConsulta).toMatchObject({
      state: "denied",
      response: "Ya hay otro equipo",
    });
    expect(
      (await ana.api.post(`/api/propuestas/${id}/consultas`, { message: text })).body.detail,
    ).toBe("already_inquired");
    expect((await ana.api.post(`/api/propuestas/${id}/consultas/withdraw`)).body.detail).toBe(
      "invalid_transition",
    );
    expect(
      (await prof.api.post(`/api/propuestas/${id}/consultas/${cid}/deny`, {})).body.detail,
    ).toBe("invalid_transition");

    // A denial can be reversed; an accepted inquiry can be closed with a note.
    const accepted = await prof.api.post(`/api/propuestas/${id}/consultas/${cid}/accept`);
    expect(accepted.body.consultas[0]).toMatchObject({ state: "accepted", response: null });
    const closed = await prof.api.post(`/api/propuestas/${id}/consultas/${cid}/close`, {
      message: "Gracias",
    });
    expect(closed.body.consultas[0]).toMatchObject({ state: "closed", response: "Gracias" });
    expect(
      (await prof.api.post(`/api/propuestas/${id}/consultas/${cid}/close`, {})).body.detail,
    ).toBe("invalid_transition");
    expect(
      (
        await prof.api.post(
          `/api/propuestas/${id}/consultas/0198f0a2-0000-7000-8000-000000000000/accept`,
        )
      ).body.detail,
    ).toBe("consulta_not_found");
  });

  it("limits: students in a protocolo cannot inquire, at most ten pending, and archiving closes inquiries", async () => {
    const prof = await profesor("prof.uno");
    const ana = await alumno("2020630001");
    const busy = await alumno("2020630002", "Beto");
    await busy.api.post("/api/protocolos", { title: "Mío" });
    const ids: string[] = [];
    for (let n = 0; n < 11; n++) {
      ids.push((await prof.api.post("/api/propuestas", { title: `P${n}` })).body.id as string);
    }
    const blocked = await busy.api.post(`/api/propuestas/${ids[0]}/consultas`, { message: text });
    expect(blocked.body.detail).toBe("alumno_busy");
    expect((await busy.api.get(`/api/propuestas/${ids[0]}`)).body.canInquire).toBe(false);

    for (const id of ids.slice(0, 10)) {
      expect(
        (await ana.api.post(`/api/propuestas/${id}/consultas`, { message: text })).status,
      ).toBe(201);
    }
    expect((await ana.api.get(`/api/propuestas/${ids[10]}`)).body.canInquire).toBe(false);
    const eleventh = await ana.api.post(`/api/propuestas/${ids[10]}/consultas`, { message: text });
    expect(eleventh.body.detail).toBe("too_many_pending");

    // Accepting one frees a slot; a student who joined a protocolo meanwhile cannot be accepted.
    const first = (await prof.api.get(`/api/propuestas/${ids[0]}`)).body.consultas[0].id;
    await prof.api.post(`/api/propuestas/${ids[0]}/consultas/${first}/accept`);
    expect(
      (await ana.api.post(`/api/propuestas/${ids[10]}/consultas`, { message: text })).status,
    ).toBe(201);
    const second = (await prof.api.get(`/api/propuestas/${ids[1]}`)).body.consultas[0].id;
    await ana.api.post("/api/protocolos", { title: "Mío" });
    expect(
      (await prof.api.post(`/api/propuestas/${ids[1]}/consultas/${second}/accept`)).body.detail,
    ).toBe("alumno_busy");

    // Archiving closes pending and accepted inquiries, and the proposal takes no more.
    const archived = await prof.api.post(`/api/propuestas/${ids[0]}/archive`);
    expect(archived.body.consultas[0].state).toBe("closed");
    expect((await ana.api.post(`/api/propuestas/${ids[0]}/consultas/withdraw`)).body.detail).toBe(
      "invalid_transition",
    );
    expect(
      (await ana.api.post(`/api/propuestas/${ids[0]}/consultas`, { message: text })).status,
    ).toBe(404);
  });

  // ---------------------------------------------------------------- step 4: implementation

  const day = (offset: number) =>
    new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
  /** A period around today, so directores can be picked. */
  async function period(maxDirectores = 5) {
    const admin = await loggedIn("rooty");
    const res = await admin.post("/api/admin/periodos", {
      year: 2026,
      term: 1,
      startsOn: day(-20),
      endsOn: day(60),
      maxDirectoresPorProfesor: maxDirectores,
      maxSinodalesPorProfesor: 3,
    });
    expect(res.status).toBe(201);
  }
  async function twoInquiries() {
    const prof = await profesor("prof.uno");
    const ana = await alumno("2020630001");
    const beto = await alumno("2020630002", "Beto");
    const p = (await prof.api.post("/api/propuestas", { title: "Robot", description: "Detalle" }))
      .body.id as string;
    const ids: Record<string, string> = {};
    for (const [name, who] of [
      ["ana", ana],
      ["beto", beto],
    ] as const) {
      await who.api.post(`/api/propuestas/${p}/consultas`, { message: text });
    }
    for (const c of (await prof.api.get(`/api/propuestas/${p}`)).body.consultas) {
      ids[c.alumno.userId === ana.id ? "ana" : "beto"] = c.id;
      await prof.api.post(`/api/propuestas/${p}/consultas/${c.id}/accept`);
    }
    return { prof, ana, beto, p, ids };
  }
  const state = async (api: Api, p: string) => (await api.get(`/api/propuestas/${p}`)).body.state;

  it("selecting an accepted inquiry puts the proposal in development; the student starts the draft from it", async () => {
    await period();
    const { prof, ana, beto, p, ids } = await twoInquiries();
    const other = (await prof.api.post("/api/propuestas", { title: "Otra" })).body.id as string;
    await ana.api.post(`/api/propuestas/${other}/consultas`, { message: text });

    // Only an accepted inquiry can be picked, and only by the owner.
    const pending = (await prof.api.get(`/api/propuestas/${other}`)).body.consultas[0].id;
    expect(
      (await prof.api.post(`/api/propuestas/${other}/consultas/${pending}/select`)).body.detail,
    ).toBe("invalid_transition");
    expect((await beto.api.post(`/api/propuestas/${p}/consultas/${ids.ana}/select`)).status).toBe(
      403,
    );
    const picked = await prof.api.post(`/api/propuestas/${p}/consultas/${ids.ana}/select`);
    expect(picked.status).toBe(200);
    expect(picked.body.state).toBe("in_development");
    expect(picked.body.consultas.find((c: { id: string }) => c.id === ids.ana).state).toBe(
      "selected",
    );
    // The student's other inquiry is gone; the other student cannot be picked meanwhile.
    expect(
      ((await ana.api.get("/api/consultas/mine")).body.items as { state: string }[]).map(
        (c) => c.state,
      ),
    ).toEqual(["selected"]);
    expect(
      (await prof.api.post(`/api/propuestas/${p}/consultas/${ids.beto}/select`)).body.detail,
    ).toBe("not_open");
    expect(
      (await ana.api.post(`/api/propuestas/${other}/consultas`, { message: text })).body.detail,
    ).toBe("alumno_busy");

    // Only the selected student may start the draft.
    expect((await ana.api.get(`/api/propuestas/${p}`)).body.canStartDraft).toBe(true);
    expect((await beto.api.get(`/api/propuestas/${p}`)).body.canStartDraft).toBe(false);
    expect((await beto.api.post("/api/protocolos", { propuestaId: p })).body.detail).toBe(
      "propuesta_invalid",
    );
    expect((await ana.api.post("/api/protocolos", {})).status).toBe(400);
    const made = await ana.api.post("/api/protocolos", {
      propuestaId: p,
      description: "Mi versión",
    });
    expect(made.status).toBe(201);
    expect(made.body).toMatchObject({
      title: "Robot",
      description: "Mi versión",
      state: "draft",
      propuesta: { id: p, title: "Robot" },
    });
    expect(made.body.directores.map((d: { userId: string }) => d.userId)).toEqual([prof.id]);
    const owner = (await prof.api.get(`/api/propuestas/${p}`)).body;
    expect(owner.state).toBe("in_development");
    expect(owner.protocoloId).toBe(made.body.id);
    expect((await ana.api.get(`/api/propuestas/${p}`)).body).toMatchObject({
      canStartDraft: false,
      protocoloId: null,
    });
    // The selection cannot be undone once the draft exists.
    expect(
      (await prof.api.post(`/api/propuestas/${p}/consultas/${ids.ana}/unselect`)).body.detail,
    ).toBe("draft_started");
    expect((await ana.api.post(`/api/propuestas/${p}/consultas/withdraw`)).body.detail).toBe(
      "draft_started",
    );
    // The profile of the student is visible to the director through the draft as well.
    expect((await prof.api.get(`/api/users/${ana.id}/profile`)).status).toBe(200);

    // Deleting the draft opens the proposal again; the other accepted inquiry can now be picked.
    const left = await ana.api.post(`/api/protocolos/${made.body.id}/leave`, { confirm: true });
    expect(left.body.deleted).toBe(true);
    expect(await state(prof.api, p)).toBe("open");
    const again = (await prof.api.get(`/api/propuestas/${p}`)).body;
    expect(again.protocoloId).toBeNull();
    expect(again.consultas.find((c: { id: string }) => c.id === ids.ana).state).toBe("accepted");
    expect((await prof.api.post(`/api/propuestas/${p}/consultas/${ids.beto}/select`)).status).toBe(
      200,
    );
  });

  it("a draft that gets its public id closes the proposal and ends the other inquiries", async () => {
    await period();
    const { prof, ana, beto, p, ids } = await twoInquiries();
    const staff = await loggedIn("rooty");
    await prof.api.post(`/api/propuestas/${p}/consultas/${ids.ana}/select`);
    const d = (await ana.api.post("/api/protocolos", { propuestaId: p })).body.id as string;
    // Rejected back to draft keeps it in development; approval closes it.
    await prisma.protocolo.update({ where: { id: d }, data: { state: "FORMAT_CHECK" } });
    await staff.post(`/api/protocolos/${d}/format/reject`, { reason: "Falta algo" });
    expect(await state(prof.api, p)).toBe("in_development");
    await prisma.protocolo.update({ where: { id: d }, data: { state: "FORMAT_CHECK" } });
    const ok = await staff.post(`/api/protocolos/${d}/format/approve`, { publicId: "2026-A001" });
    expect(ok.status).toBeLessThan(300);
    const closed = (await prof.api.get(`/api/propuestas/${p}`)).body;
    expect(closed.state).toBe("closed");
    const byId = (id: string) => closed.consultas.find((c: { id: string }) => c.id === id).state;
    expect(byId(ids.ana)).toBe("selected");
    expect(byId(ids.beto)).toBe("closed");
    expect(
      (await prisma.conversation.findFirstOrThrow({ where: { originId: ids.beto } })).state,
    ).toBe("CLOSED");
    expect(
      (await prisma.conversation.findFirstOrThrow({ where: { originId: ids.ana } })).state,
    ).toBe("OPEN");
    expect((await beto.api.post(`/api/propuestas/${p}/consultas/withdraw`)).body.detail).toBe(
      "invalid_transition",
    );
    expect(
      (await prof.api.post(`/api/propuestas/${p}/consultas/${ids.beto}/accept`)).body.detail,
    ).toBe("invalid_transition");
    expect((await ana.api.get(`/api/protocolos/${d}`)).body.propuesta.id).toBe(p);
  });

  it("the selection can be taken back or declined before the draft; archiving detaches the draft", async () => {
    await period();
    const { prof, ana, beto, p, ids } = await twoInquiries();
    await prof.api.post(`/api/propuestas/${p}/consultas/${ids.ana}/select`);
    const back = await prof.api.post(`/api/propuestas/${p}/consultas/${ids.ana}/unselect`);
    expect(back.body.state).toBe("open");
    expect(back.body.consultas.find((c: { id: string }) => c.id === ids.ana).state).toBe(
      "accepted",
    );
    expect(
      (await prof.api.post(`/api/propuestas/${p}/consultas/${ids.ana}/unselect`)).body.detail,
    ).toBe("invalid_transition");

    await prof.api.post(`/api/propuestas/${p}/consultas/${ids.beto}/select`);
    expect(
      (await beto.api.post(`/api/propuestas/${p}/consultas/withdraw`)).body.myConsulta,
    ).toBeNull();
    expect(await state(prof.api, p)).toBe("open");

    await prof.api.post(`/api/propuestas/${p}/consultas/${ids.ana}/select`);
    const d = (await ana.api.post("/api/protocolos", { propuestaId: p })).body.id as string;
    await ana.api.patch(`/api/protocolos/${d}`, { title: "Cambiado" });
    const archived = await prof.api.post(`/api/propuestas/${p}/archive`);
    expect(archived.body.state).toBe("archived");
    expect(archived.body.protocoloId).toBeNull();
    expect(archived.body.consultas.map((c: { state: string }) => c.state)).toEqual(["closed"]);
    const mine = (await ana.api.get(`/api/protocolos/${d}`)).body;
    expect(mine).toMatchObject({ title: "Cambiado", propuesta: null });
  });

  it("the profesor's director limit still applies when the student starts the draft", async () => {
    await period(1);
    const { prof, ana, p, ids } = await twoInquiries();
    const busy = await alumno("2020630003", "Carla");
    const first = await busy.api.post("/api/protocolos", { title: "Otro" });
    await prisma.protocoloDirector.create({
      data: { protocoloId: first.body.id, position: 1, profesorId: prof.id },
    });
    await prof.api.post(`/api/propuestas/${p}/consultas/${ids.ana}/select`);
    const blocked = await ana.api.post("/api/protocolos", { propuestaId: p });
    expect(blocked.status).toBe(409);
    expect(blocked.body.detail).toBe("profesor_at_limit");
    expect(await prisma.protocolo.count({ where: { propuestaId: p } })).toBe(0);
  });
});
