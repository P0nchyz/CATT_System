import { ConfigModule } from "@nestjs/config";
import { Test } from "@nestjs/testing";
import { IdentityError, IdentityModule, IdentityService } from "../src/domain/identity/index.js";
import { PrismaModule } from "../src/prisma/prisma.module.js";
import { DomainEvents } from "../src/shared/events/index.js";
import { PrismaService } from "../src/prisma/prisma.service.js";
import { AuditService } from "../src/shared/audit/index.js";

describe("IdentityService (integration)", () => {
  let prisma: PrismaService;
  let events: DomainEvents;
  let identity: IdentityService;
  let audit: AuditService;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
        PrismaModule,
        IdentityModule,
      ],
    }).compile();
    await moduleRef.init();
    prisma = moduleRef.get(PrismaService);
    events = moduleRef.get(DomainEvents);
    identity = moduleRef.get(IdentityService);
    audit = moduleRef.get(AuditService);
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  beforeEach(async () => {
    // Handlers of the previous test may still be writing notifications.
    await events.idle();
    await prisma.$executeRaw`TRUNCATE users, academias, audit_log RESTART IDENTITY CASCADE`;
  });

  const CLI = "cli:tester";
  const alumno = (n = 1, over: object = {}) => ({
    numeroBoleta: String(2020000000 + n),
    name: "Ana",
    lastName: "Pérez",
    email: `ana${n}@example.com`,
    phone: "+52 55 1234 5678",
    password: "correct horse battery",
    ...over,
  });
  const rejects = (p: Promise<unknown>, code: string) =>
    expect(p).rejects.toMatchObject({ name: "IdentityError", code });

  describe("personal_CATT", () => {
    it("creates an active account with a hashed password and no profile row", async () => {
      const user = await identity.createPersonalCatt(CLI, {
        name: "Root",
        lastName: "Admin",
        username: "Jose.V",
        password: "a long enough passphrase",
      });
      expect(user.type).toBe("PERSONAL_CATT");
      expect(user.account).toMatchObject({ username: "jose.v", status: "ACTIVE" });

      const full = await prisma.user.findUniqueOrThrow({
        where: { id: user.id },
        include: { account: { include: { credential: true } }, alumno: true, profesor: true },
      });
      expect(full.alumno).toBeNull();
      expect(full.profesor).toBeNull();
      expect(full.account?.credential?.passwordHash).toMatch(/^\$argon2id\$/);
      expect(full.account?.credential?.passwordHash).not.toContain("passphrase");
    });

    it("audits the creation under the CLI actor, never with the password", async () => {
      await identity.createPersonalCatt(CLI, {
        name: "Root",
        lastName: "Admin",
        username: "rooty",
        password: "a long enough passphrase",
      });
      const [entry] = await prisma.auditLog.findMany();
      expect(entry).toMatchObject({ actorId: CLI, action: "user.created" });
      expect(JSON.stringify(entry?.metadata)).not.toContain("passphrase");
      expect(await audit.verify()).toMatchObject({ ok: true, checked: 1 });
    });

    it.each([
      ["boleta-like", "2020000001"],
      ["reserved", "admin"],
      ["too short", "ab"],
      ["trailing separator", "jose-"],
    ])("rejects a %s username", async (_label, username) => {
      await rejects(
        identity.createPersonalCatt(CLI, {
          name: "A",
          lastName: "B",
          username,
          password: "a long enough passphrase",
        }),
        "invalid_input",
      );
    });

    it("rejects short passwords and passwords containing the username or name", async () => {
      const base = { name: "Josefina", lastName: "Vergara", username: "jvergara" };
      await rejects(
        identity.createPersonalCatt(CLI, { ...base, password: "short" }),
        "invalid_input",
      );
      await rejects(
        identity.createPersonalCatt(CLI, { ...base, password: "my-JVERGARA-password" }),
        "invalid_input",
      );
      await rejects(
        identity.createPersonalCatt(CLI, { ...base, password: "hello josefina 123" }),
        "invalid_input",
      );
      expect(await prisma.user.count()).toBe(0);
    });

    it("keeps usernames unique, case-insensitively", async () => {
      const input = { name: "A", lastName: "B", password: "a long enough passphrase" };
      await identity.createPersonalCatt(CLI, { ...input, username: "rooty" });
      await rejects(
        identity.createPersonalCatt(CLI, { ...input, username: "ROOTY" }),
        "username_taken",
      );
      expect(await prisma.user.count()).toBe(1); // the failed attempt rolled back
    });
  });

  describe("profesor", () => {
    it("is created without an account, with a profesor profile", async () => {
      const user = await identity.createProfesor("some-user-id", {
        name: "Luis",
        lastName: "Gómez",
      });
      const full = await prisma.user.findUniqueOrThrow({
        where: { id: user.id },
        include: { account: true, profesor: { include: { membresias: true } } },
      });
      expect(full.type).toBe("PROFESOR");
      expect(full.account).toBeNull();
      expect(full.profesor?.membresias).toEqual([]);
    });
  });

  describe("alumno registration", () => {
    it("creates a pending account whose username is the boleta", async () => {
      const user = await identity.registerAlumno(alumno(1));
      expect(user.account).toMatchObject({ username: "2020000001", status: "PENDING_REVIEW" });
      const full = await prisma.user.findUniqueOrThrow({
        where: { id: user.id },
        include: { emails: true, phones: true, alumno: true },
      });
      expect(full.alumno?.numeroBoleta).toBe("2020000001");
      expect(full.emails).toHaveLength(1);
      expect(full.emails[0]).toMatchObject({ email: "ana1@example.com", isPrimary: true });
      expect(full.phones[0]).toMatchObject({ isPrimary: true });
    });

    it("rejects malformed boletas and taken boletas or emails", async () => {
      await rejects(identity.registerAlumno(alumno(1, { numeroBoleta: "123" })), "invalid_input");
      await identity.registerAlumno(alumno(1));
      await rejects(identity.registerAlumno(alumno(1, { email: "x@example.com" })), "boleta_taken");
      await rejects(
        identity.registerAlumno(alumno(2, { email: "ANA1@example.com" })),
        "email_taken",
      );
    });
  });

  describe("review", () => {
    it("approves a pending alumno, recording the reviewer", async () => {
      const reviewer = await identity.createPersonalCatt(CLI, {
        name: "R",
        lastName: "V",
        username: "reviewer",
        password: "a long enough passphrase",
      });
      const user = await identity.registerAlumno(alumno(1));
      await identity.approveAlumno(reviewer.id, user.id);
      const account = await prisma.account.findUniqueOrThrow({ where: { userId: user.id } });
      expect(account).toMatchObject({ status: "ACTIVE", reviewedById: reviewer.id });
      expect(account.reviewedAt).toBeInstanceOf(Date);
    });

    it("denies with a reason, lets the applicant re-apply and clears the review", async () => {
      const user = await identity.registerAlumno(alumno(1));
      await identity.denyAlumno(CLI, user.id, "  Boleta no encontrada  ");
      expect(await prisma.account.findUniqueOrThrow({ where: { userId: user.id } })).toMatchObject({
        status: "DENIED",
        denialReason: "Boleta no encontrada",
      });

      await identity.reapplyAlumno(user.id);
      expect(await prisma.account.findUniqueOrThrow({ where: { userId: user.id } })).toMatchObject({
        status: "PENDING_REVIEW",
        denialReason: null,
        reviewedAt: null,
      });
    });

    it("lists the pending queue oldest first", async () => {
      const a = await identity.registerAlumno(alumno(1));
      const b = await identity.registerAlumno(alumno(2));
      const c = await identity.registerAlumno(alumno(3));
      await identity.approveAlumno(CLI, b.id);
      const queue = await identity.listApplications({ status: "PENDING_REVIEW", limit: 50 });
      expect(queue.items.map((q) => q.userId)).toEqual([a.id, c.id]);
      expect(queue.items[0]).toMatchObject({
        numeroBoleta: "2020000001",
        email: "ana1@example.com",
      });

      const first = await identity.listApplications({ status: "PENDING_REVIEW", limit: 1 });
      expect(first.items.map((q) => q.userId)).toEqual([a.id]);
      const second = await identity.listApplications({
        status: "PENDING_REVIEW",
        limit: 1,
        after: first.nextCursor!,
      });
      expect(second.items.map((q) => q.userId)).toEqual([c.id]);
      expect(second.nextCursor).toBeNull();
    });

    it("refuses invalid transitions", async () => {
      const user = await identity.registerAlumno(alumno(1));
      await identity.approveAlumno(CLI, user.id);
      await rejects(identity.approveAlumno(CLI, user.id), "invalid_transition");
      await rejects(identity.denyAlumno(CLI, user.id), "invalid_transition");
      await rejects(identity.reapplyAlumno(user.id), "invalid_transition");
    });

    it("only reviews alumnos", async () => {
      const admin = await identity.createPersonalCatt(CLI, {
        name: "A",
        lastName: "B",
        username: "rooty",
        password: "a long enough passphrase",
      });
      await rejects(identity.approveAlumno(CLI, admin.id), "wrong_user_type");
      await rejects(
        identity.approveAlumno(CLI, "0198f0a2-0000-7000-8000-000000000000"),
        "not_found",
      );
    });

    it("lets two concurrent reviews resolve to a single winner", async () => {
      const user = await identity.registerAlumno(alumno(1));
      const results = await Promise.allSettled([
        identity.approveAlumno(CLI, user.id),
        identity.denyAlumno(CLI, user.id),
      ]);
      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      const rejected = results.find((r) => r.status === "rejected");
      expect((rejected as PromiseRejectedResult).reason).toBeInstanceOf(IdentityError);
    });
  });

  describe("release", () => {
    it("deletes a never-approved registration and frees the boleta and email", async () => {
      const user = await identity.registerAlumno(alumno(1));
      await identity.releaseAlumno(CLI, user.id);
      expect(await prisma.user.count()).toBe(0);
      expect(await prisma.account.count()).toBe(0);
      expect(await prisma.credential.count()).toBe(0);
      expect(await prisma.userEmail.count()).toBe(0);
      await identity.registerAlumno(alumno(1)); // the real student can register now
      const entry = await prisma.auditLog.findFirst({ where: { action: "alumno.released" } });
      expect(entry?.metadata).toMatchObject({ numeroBoleta: "2020000001" });
    });

    it("also releases denied ones, but never approved ones", async () => {
      const denied = await identity.registerAlumno(alumno(1));
      await identity.denyAlumno(CLI, denied.id);
      await identity.releaseAlumno(CLI, denied.id);

      const approved = await identity.registerAlumno(alumno(2));
      await identity.approveAlumno(CLI, approved.id);
      await rejects(identity.releaseAlumno(CLI, approved.id), "invalid_transition");
      expect(await prisma.user.count()).toBe(1);
    });
  });

  describe("disable / enable", () => {
    it("moves active accounts back and forth, and refuses pending ones", async () => {
      const admin = await identity.createPersonalCatt(CLI, {
        name: "A",
        lastName: "B",
        username: "rooty",
        password: "a long enough passphrase",
      });
      await identity.disable(CLI, admin.id);
      expect((await prisma.account.findUniqueOrThrow({ where: { userId: admin.id } })).status).toBe(
        "DISABLED",
      );
      await rejects(identity.disable(CLI, admin.id), "invalid_transition");
      await identity.enable(CLI, admin.id);
      expect((await prisma.account.findUniqueOrThrow({ where: { userId: admin.id } })).status).toBe(
        "ACTIVE",
      );

      const pending = await identity.registerAlumno(alumno(1));
      await rejects(identity.disable(CLI, pending.id), "invalid_transition");
    });
  });

  it("keeps the audit chain valid across all operations", async () => {
    const user = await identity.registerAlumno(alumno(1));
    await identity.denyAlumno(CLI, user.id, "no");
    await identity.reapplyAlumno(user.id);
    await identity.approveAlumno(CLI, user.id);
    await identity.disable(CLI, user.id);
    expect(await audit.verify()).toMatchObject({ ok: true, checked: 5 });
  });
});
