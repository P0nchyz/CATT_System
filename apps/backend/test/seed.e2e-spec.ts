import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import type { App } from "supertest/types";
import { CSRF_HEADER } from "@CATT_System/contracts";
import { AppModule } from "../src/app.module.js";
import { configureApp } from "../src/app.setup.js";
import { AcademiaService } from "../src/domain/academia/index.js";
import { CalendarService } from "../src/domain/calendar/index.js";
import { IdentityService, InvitationService } from "../src/domain/identity/index.js";
import { DomainEvents } from "../src/shared/events/index.js";
import { PrismaService } from "../src/prisma/prisma.service.js";
import { MessagingService } from "../src/domain/messaging/index.js";
import { PropuestaService } from "../src/domain/propuesta/index.js";
import { ProtocoloService } from "../src/domain/protocolo/index.js";
import { AlreadySeededError, runSeed, SEED_ADMIN, SEED_PASSWORD } from "../src/seed.run.js";

describe("Seed (e2e)", () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const lines: string[] = [];

  const seed = () => {
    lines.length = 0;
    return runSeed({
      identity: app.get(IdentityService),
      invitations: app.get(InvitationService),
      academias: app.get(AcademiaService),
      calendar: app.get(CalendarService),
      protocolos: app.get(ProtocoloService),
      propuestas: app.get(PropuestaService),
      messaging: app.get(MessagingService),
      year: 2026,
      out: (l) => lines.push(l),
    });
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await prisma.$executeRaw`TRUNCATE users, academias, conversations, periodos, simulated_clock, audit_log, login_throttle, session, altcha_used_challenge RESTART IDENTITY CASCADE`;
  });

  it("creates a coherent data set and refuses to run twice", async () => {
    const result = await seed();
    expect(result.accounts).toBeGreaterThan(10);

    const byStatus = (status: "PENDING_REVIEW" | "ACTIVE" | "DENIED" | "DISABLED") =>
      prisma.account.count({ where: { status } });
    expect(await byStatus("PENDING_REVIEW")).toBe(2);
    expect(await byStatus("DENIED")).toBe(1);
    expect(await byStatus("DISABLED")).toBe(1);

    // Every academia has a jefe who is also a member; the disabled profesor still belongs.
    const academias = await prisma.academia.findMany({ include: { miembros: true } });
    expect(academias).toHaveLength(3);
    for (const a of academias) {
      expect(a.jefeId).not.toBeNull();
      expect(a.miembros.map((m) => m.profesorId)).toContain(a.jefeId);
    }
    expect(await prisma.periodo.count()).toBe(4);
    expect(await prisma.calendarEvent.count()).toBe(18);

    // One draft: two members, one pending invitation.
    const draft = await prisma.protocolo.findFirstOrThrow({
      include: { miembros: true, invitaciones: true },
    });
    expect(draft.state).toBe("DRAFT");
    expect(draft.miembros).toHaveLength(2);
    expect(draft.invitaciones).toHaveLength(1);

    // Two proposals, one with an accepted inquiry and a conversation.
    expect(await prisma.propuestaProfesor.count()).toBe(2);
    expect(await prisma.consulta.count({ where: { state: "ACCEPTED" } })).toBe(1);
    expect(await prisma.conversation.count()).toBe(1);
    expect(await prisma.message.count()).toBe(2);

    // The events of those steps left notifications: six registrations (to personal), two draft
    // invitations and a joined member, the inquiry (profesor), its acceptance and one grouped entry
    // of messages for each side of the conversation. (A named director only with a current period.)
    await app.get(DomainEvents).idle();
    expect(await prisma.notification.count()).toBe(13);
    expect(await prisma.notification.count({ where: { type: "alumno.registered" } })).toBe(6);

    // A profesor still waiting for an invitation, whose link works.
    expect(lines.join("\n")).toContain("/invitation#");
    await expect(seed()).rejects.toBeInstanceOf(AlreadySeededError);
  });

  it("the sample accounts can log in with the printed password", async () => {
    await seed();
    for (const username of [SEED_ADMIN, "prof.ruiz", "2021630101"]) {
      const agent = request.agent(app.getHttpServer());
      const csrf = (await agent.get("/api/csrf")).body.token;
      const res = await agent
        .post("/api/auth/login")
        .set(CSRF_HEADER, csrf)
        .send({ username, password: SEED_PASSWORD });
      expect(res.status).toBe(200);
    }
  });
});
