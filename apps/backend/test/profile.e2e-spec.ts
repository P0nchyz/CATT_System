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

describe("Profiles (e2e)", () => {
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

  const first = (api: Api) => api.get("/api/profile");

  it("an alumno sees their profile, cannot change their name, and keeps their contact data", async () => {
    const ana = await alumno("2020630001");
    const profile = (await first(ana.api)).body;
    expect(profile).toMatchObject({
      type: "alumno",
      name: "Ana",
      numeroBoleta: "2020630001",
      username: "2020630001",
      isSelf: true,
      canEditName: false,
      avatar: null,
      emails: [{ email: "2020630001@example.com", isPrimary: true, isPublic: false }],
      phones: [{ phone: "5512345678", isPrimary: true }],
    });
    const locked = await ana.api.patch("/api/profile", { name: "Otra" });
    expect(locked.status).toBe(403);
    expect(locked.body.detail).toBe("name_locked");

    const emails = profile.emails as { id: string }[];
    const swapped = await ana.api.put("/api/profile/emails", {
      items: [
        {
          id: emails[0]!.id,
          email: "nuevo@example.com",
          label: "Principal",
          isPrimary: false,
          isPublic: true,
        },
        { email: "otro@example.com", label: "Casa", isPrimary: true, isPublic: false },
      ],
    });
    expect(swapped.status).toBe(200);
    expect(
      swapped.body.emails.map((e: { email: string; isPrimary: boolean }) => [e.email, e.isPrimary]),
    ).toEqual([
      ["nuevo@example.com", false],
      ["otro@example.com", true],
    ]);
    // Rules: one primary, no repeats, alumnos keep one, nobody takes another's address.
    const put = (items: object[]) => ana.api.put("/api/profile/emails", { items });
    const one = { label: "x", isPublic: false };
    expect((await put([])).body.detail).toBe("contact_invalid");
    expect((await put([{ ...one, email: "a@example.com", isPrimary: false }])).body.detail).toBe(
      "contact_invalid",
    );
    expect(
      (
        await put([
          { ...one, email: "a@example.com", isPrimary: true },
          { ...one, email: "A@example.com", isPrimary: false },
        ])
      ).body.detail,
    ).toBe("contact_invalid");
    expect(
      (
        await put([
          {
            ...one,
            id: "0198f0a2-0000-7000-8000-000000000000",
            email: "a@example.com",
            isPrimary: true,
          },
        ])
      ).body.detail,
    ).toBe("contact_invalid");
    const beto = await alumno("2020630002", "Beto");
    expect(
      (await put([{ ...one, email: "2020630002@example.com", isPrimary: true }])).body.detail,
    ).toBe("email_taken");
    // A failed replacement leaves everything as it was.
    expect((await first(ana.api)).body.emails).toHaveLength(2);
    expect((await first(beto.api)).body.emails).toHaveLength(1);

    const phones = await ana.api.put("/api/profile/phones", {
      items: [{ phone: "+52 55 1111 2222", label: "Móvil", isPrimary: true, isPublic: true }],
    });
    expect(phones.body.phones).toHaveLength(1);
    expect((await ana.api.put("/api/profile/phones", { items: [] })).body.detail).toBe(
      "contact_invalid",
    );
    expect(
      (
        await ana.api.put("/api/profile/phones", {
          items: [{ phone: "abc", label: "x", isPrimary: true, isPublic: false }],
        })
      ).status,
    ).toBe(400);
  });

  it("a profesor edits their names and social links; social links must be web links", async () => {
    const p = await profesor("prof.uno");
    const res = await p.api.patch("/api/profile", { name: "Laura", secondLastName: null });
    expect(res.body).toMatchObject({
      name: "Laura",
      secondLastName: null,
      canEditName: true,
      type: "profesor",
    });
    expect((await p.api.patch("/api/profile", {})).status).toBe(400);
    const socials = await p.api.put("/api/profile/socials", {
      items: [{ url: "https://example.com/laura", label: "Web", isPublic: true }],
    });
    expect(socials.body.socials).toHaveLength(1);
    expect(
      (
        await p.api.put("/api/profile/socials", {
          items: [{ url: "javascript:alert(1)", label: "x", isPublic: true }],
        })
      ).status,
    ).toBe(400);
    expect((await p.api.put("/api/profile/socials", { items: [] })).body.socials).toEqual([]);
  });

  it("others see a profile only when allowed, and only what is public", async () => {
    const ana = await alumno("2020630001");
    const beto = await alumno("2020630002", "Beto");
    const prof = await profesor("prof.uno");
    const other = await profesor("prof.dos");
    const staff = await loggedIn("rooty");
    await prof.api.put("/api/profile/socials", {
      items: [
        { url: "https://example.com/a", label: "Web", isPublic: true },
        { url: "https://example.com/b", label: "Privado", isPublic: false },
      ],
    });
    await prof.api.put("/api/profile/emails", {
      items: [{ email: "prof@example.com", label: "Trabajo", isPrimary: true, isPublic: true }],
    });

    // Alumnos see profesores (public items only); profesores see profesores; personal sees all.
    const seen = (await ana.api.get(`/api/users/${prof.id}/profile`)).body;
    expect(seen).toMatchObject({ name: "prof.uno", username: null, isSelf: false });
    expect(seen.socials).toHaveLength(1);
    expect(seen.emails).toHaveLength(1);
    expect((await other.api.get(`/api/users/${prof.id}/profile`)).status).toBe(200);
    expect((await staff.get(`/api/users/${prof.id}/profile`)).body.socials).toHaveLength(2);
    expect((await staff.get(`/api/users/${prof.id}/profile`)).body.username).toBe("prof.uno");

    // Alumnos are hidden from strangers...
    expect((await beto.api.get(`/api/users/${ana.id}/profile`)).status).toBe(404);
    expect((await prof.api.get(`/api/users/${ana.id}/profile`)).status).toBe(404);
    expect((await staff.get(`/api/users/${ana.id}/profile`)).body.emails).toHaveLength(1);
    expect((await ana.api.get(`/api/users/${ana.id}/profile`)).body.isSelf).toBe(true);
    // ...unless they share a protocolo (team, director).
    const p = await prisma.protocolo.create({
      data: {
        title: "T",
        description: "x",
        authorId: ana.id,
        miembros: { create: [{ alumnoId: ana.id }, { alumnoId: beto.id }] },
        directores: { create: { position: 1, profesorId: prof.id } },
      },
    });
    expect(p.id).toBeTruthy();
    const teammate = (await beto.api.get(`/api/users/${ana.id}/profile`)).body;
    expect(teammate).toMatchObject({ numeroBoleta: "2020630001", username: null, emails: [] });
    expect((await prof.api.get(`/api/users/${ana.id}/profile`)).status).toBe(200);
    expect((await other.api.get(`/api/users/${ana.id}/profile`)).status).toBe(404);
    expect(
      (await ana.api.get("/api/users/0198f0a2-0000-7000-8000-000000000000/profile")).status,
    ).toBe(404);
  });

  it("avatars: images only, readable by whoever may see the profile, replaced and cleared cleanly", async () => {
    const ana = await alumno("2020630001");
    const prof = await profesor("prof.uno");
    const stranger = await alumno("2020630002", "Beto");

    // The default upload still wants a PDF; an image upload checks the bytes.
    expect((await prof.api.upload(png("x"), "", "a.png")).status).toBe(400);
    expect((await prof.api.upload(pdf("x"), "?kind=image", "a.png")).status).toBe(400);
    const img = await prof.api.upload(png("one"), "?kind=image", "a.png");
    expect(img.status).toBe(201);
    expect(img.body.contentType).toBe("image/png");
    const pdfFile = await prof.api.upload(pdf("p"));
    expect(
      (await prof.api.put("/api/profile/avatar", { archivoId: pdfFile.body.id })).body.detail,
    ).toBe("avatar_invalid");
    expect((await ana.api.put("/api/profile/avatar", { archivoId: img.body.id })).body.detail).toBe(
      "avatar_invalid",
    );

    const set = await prof.api.put("/api/profile/avatar", { archivoId: img.body.id });
    expect(set.body.avatar).toMatchObject({ id: img.body.id, contentType: "image/png" });
    const shown = await ana.api.get(`/api/archivos/${img.body.id}`);
    expect(shown.status).toBe(200);
    expect(shown.headers["content-type"]).toBe("image/png");
    expect(shown.headers["content-disposition"]).toMatch(/^inline/);
    // A stranger cannot read an alumno's avatar.
    const mine = await ana.api.upload(png("ana"), "?kind=image", "ana.png");
    await ana.api.put("/api/profile/avatar", { archivoId: mine.body.id });
    expect((await stranger.api.get(`/api/archivos/${mine.body.id}`)).status).toBe(404);
    expect((await prof.api.get(`/api/archivos/${mine.body.id}`)).status).toBe(404);

    // Replacing deletes the old file; clearing removes the avatar.
    const next = await prof.api.upload(png("two"), "?kind=image", "b.png");
    await prof.api.put("/api/profile/avatar", { archivoId: next.body.id });
    expect(await prisma.archivo.findUnique({ where: { id: img.body.id } })).toBeNull();
    const cleared = await prof.api.put("/api/profile/avatar", { archivoId: null });
    expect(cleared.body.avatar).toBeNull();
    expect(await prisma.archivo.count({ where: { id: next.body.id } })).toBe(0);
  });

  it("an image is never accepted where a PDF is required", async () => {
    const ana = await alumno("2020630001");
    const d = await ana.api.post("/api/protocolos", { title: "T" });
    const img = await ana.api.upload(png("z"), "?kind=image", "z.png");
    const res = await ana.api.put(`/api/protocolos/${d.body.id}/formato`, {
      archivoId: img.body.id,
    });
    expect(res.status).toBe(400);
    expect(res.body.detail).toBe("archivo_invalid");
  });
});
