import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import type { App } from "supertest/types";
import { ARCHIVO_FIELD, CSRF_HEADER, MAX_ARCHIVO_BYTES } from "@CATT_System/contracts";
import { AppModule } from "../src/app.module.js";
import { configureApp } from "../src/app.setup.js";
import { IdentityService } from "../src/domain/identity/index.js";
import { DomainEvents } from "../src/shared/events/index.js";
import { PrismaService } from "../src/prisma/prisma.service.js";

const PASS = "purple turtle sandwich";
const NO_ID = "0198f0a2-0000-7000-8000-000000000000";
const pdf = (extra = "") => Buffer.from(`%PDF-1.7\n1 0 obj<<>>endobj\n${extra}\n%%EOF`);

describe("Archivos (e2e)", () => {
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
    await prisma.$executeRaw`TRUNCATE users, archivos, audit_log, login_throttle, session, altcha_used_challenge RESTART IDENTITY CASCADE`;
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
    token = login.body.csrfToken;
    return {
      upload: (content: Buffer, name = "formato.pdf") =>
        agent.post("/api/archivos").set(CSRF_HEADER, token).attach(ARCHIVO_FIELD, content, name),
      empty: () => agent.post("/api/archivos").set(CSRF_HEADER, token),
      download: (id: string) => agent.get(`/api/archivos/${id}`).buffer(true).parse(binary),
    };
  }
  const binary = (res: NodeJS.ReadableStream, cb: (e: Error | null, b: Buffer) => void) => {
    const chunks: Buffer[] = [];
    res.on("data", (c: Buffer) => chunks.push(c));
    res.on("end", () => cb(null, Buffer.concat(chunks)));
  };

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
    return loggedIn(boleta);
  }

  it("stores a PDF and returns it byte for byte to its uploader", async () => {
    const ana = await alumno("2020630001");
    const content = pdf("hello");
    const up = await ana.upload(content, "../../Mi protocolo.pdf");
    expect(up.status).toBe(201);
    expect(up.body).toMatchObject({ filename: "Mi protocolo.pdf", size: content.length });

    const down = await ana.download(up.body.id);
    expect(down.status).toBe(200);
    expect(down.headers["content-type"]).toBe("application/pdf");
    expect(down.headers["content-disposition"]).toContain("attachment");
    expect(down.headers["x-content-type-options"]).toBe("nosniff");
    expect(Buffer.compare(down.body as Buffer, content)).toBe(0);

    const row = await prisma.archivo.findFirstOrThrow();
    expect(row.sha256).toHaveLength(64);
    expect((await prisma.auditLog.findMany()).map((e) => e.action)).toContain("archivo.uploaded");
  });

  it("accepts only real PDFs, within the size limit", async () => {
    const ana = await alumno("2020630001");
    expect((await ana.empty()).status).toBe(400);
    expect((await ana.upload(Buffer.alloc(0))).status).toBe(400);
    // A PDF by name or by claimed type is not enough.
    expect((await ana.upload(Buffer.from("<html>not a pdf</html>"))).status).toBe(400);

    const big = Buffer.concat([pdf(), Buffer.alloc(MAX_ARCHIVO_BYTES)]);
    expect((await ana.upload(big)).status).toBe(413);
    expect(
      (await ana.upload(Buffer.concat([pdf(), Buffer.alloc(MAX_ARCHIVO_BYTES - 100)]))).status,
    ).toBe(201);
    expect(await prisma.archivo.count()).toBe(1);
  });

  it("only the uploader and personal_CATT can download; anonymous cannot", async () => {
    const ana = await alumno("2020630001");
    const beto = await alumno("2020630002");
    const admin = await loggedIn("rooty");
    const { id } = (await ana.upload(pdf())).body;

    expect((await ana.download(id)).status).toBe(200);
    expect((await admin.download(id)).status).toBe(200);
    expect((await beto.download(id)).status).toBe(404);
    expect((await ana.download(NO_ID)).status).toBe(404);

    const anon = request.agent(app.getHttpServer());
    expect((await anon.get(`/api/archivos/${id}`)).status).toBe(401);
  });
});
