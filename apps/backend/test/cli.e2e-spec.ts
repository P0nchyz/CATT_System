import { ConfigModule } from "@nestjs/config";
import { Test } from "@nestjs/testing";
import { runCli, EXIT_ERROR, EXIT_OK, EXIT_USAGE } from "../src/cli.commands.js";
import { IdentityModule, IdentityService, PasswordService } from "../src/domain/identity/index.js";
import { PrismaModule } from "../src/prisma/prisma.module.js";
import { DomainEvents } from "../src/shared/events/index.js";
import { PrismaService } from "../src/prisma/prisma.service.js";
import { AuditService } from "../src/shared/audit/index.js";

describe("CLI (integration)", () => {
  let prisma: PrismaService;
  let events: DomainEvents;
  let identity: IdentityService;
  let passwords: PasswordService;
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
    passwords = moduleRef.get(PasswordService);
    audit = moduleRef.get(AuditService);
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  beforeEach(async () => {
    // Handlers of the previous test may still be writing notifications.
    await events.idle();
    await prisma.$executeRaw`TRUNCATE users, audit_log, login_throttle, session RESTART IDENTITY CASCADE`;
  });

  /** Runs a command with scripted answers; returns exit code and what was printed. */
  async function cli(argv: string[], answers: { ask?: string[]; secret?: string[] } = {}) {
    const out: string[] = [];
    const err: string[] = [];
    const ask = [...(answers.ask ?? [])];
    const secret = [...(answers.secret ?? [])];
    const code = await runCli(argv, {
      identity,
      actor: "cli:tester",
      out: (l) => out.push(l),
      err: (l) => err.push(l),
      prompt: {
        ask: async () => ask.shift() ?? "",
        askSecret: async () => {
          const s = secret.shift();
          if (s === undefined) throw new Error("no scripted secret");
          return s;
        },
        close: () => undefined,
      },
    });
    return { code, out: out.join("\n"), err: err.join("\n") };
  }

  const PASS = "a long enough passphrase";
  const createAdmin = (username: string) =>
    cli(["create", "--username", username, "--name", "Ana", "--last-name", "Ruiz"], {
      ask: [""],
      secret: [PASS],
    });

  it("bootstraps the first admin from zero", async () => {
    expect((await cli(["list"])).out).toContain("No hay cuentas personal_CATT");

    const res = await createAdmin("ana.ruiz");
    expect(res).toMatchObject({ code: EXIT_OK });
    expect(res.out).toContain("ana.ruiz");

    const list = await cli(["list"]);
    expect(list.out).toMatch(/ana\.ruiz\s+ACTIVE\s+Ana Ruiz/);

    const account = await prisma.account.findUniqueOrThrow({
      where: { username: "ana.ruiz" },
      include: { credential: true },
    });
    expect(await passwords.verify(account.credential!.passwordHash, PASS)).toBe(true);
  });

  it("asks for what the flags leave out", async () => {
    const res = await cli(["create"], {
      ask: ["luis", "Luis", "Gómez", ""],
      secret: [PASS],
    });
    expect(res.code).toBe(EXIT_OK);
    expect(await prisma.account.findUnique({ where: { username: "luis" } })).not.toBeNull();
  });

  it("reports domain errors without a stack trace", async () => {
    await createAdmin("ana.ruiz");
    const dup = await createAdmin("ANA.RUIZ");
    expect(dup).toMatchObject({ code: EXIT_ERROR });
    expect(dup.err).toContain("ya está en uso");

    const weak = await cli(["create", "--username", "bob", "--name", "B", "--last-name", "C"], {
      ask: [""],
      secret: ["short"],
    });
    expect(weak.code).toBe(EXIT_ERROR);
    expect(weak.err).toMatch(/Error:/);
  });

  it("uses exit code 2 for usage mistakes", async () => {
    expect((await cli([])).code).toBe(EXIT_USAGE);
    expect((await cli(["nope"])).code).toBe(EXIT_USAGE);
    expect((await cli(["disable"])).code).toBe(EXIT_USAGE);
    expect((await cli(["create", "--bogus"])).code).toBe(EXIT_USAGE);
    expect((await cli(["help"])).code).toBe(EXIT_OK);
  });

  it("never prints or stores the password anywhere but the hash", async () => {
    const res = await createAdmin("ana.ruiz");
    expect(res.out + res.err).not.toContain(PASS);
    const entries = await prisma.auditLog.findMany();
    expect(JSON.stringify(entries.map((e) => e.metadata))).not.toContain("passphrase");
  });

  describe("disable / enable", () => {
    it("protects the last active admin unless forced, and ends their sessions", async () => {
      await createAdmin("ana.ruiz");
      const { userId } = await identity.findPersonalCattByUsername("ana.ruiz");
      await prisma.session.create({
        data: { sid: "s1", sess: { userId, cookie: {} }, expire: new Date(Date.now() + 60_000) },
      });
      await prisma.session.create({
        data: {
          sid: "s2",
          sess: { userId: "someone-else" },
          expire: new Date(Date.now() + 60_000),
        },
      });

      const refused = await cli(["disable", "ana.ruiz"]);
      expect(refused.code).toBe(EXIT_ERROR);
      expect(refused.err).toContain("última cuenta");

      expect((await cli(["disable", "ANA.RUIZ", "--force"])).code).toBe(EXIT_OK);
      expect((await prisma.account.findUniqueOrThrow({ where: { userId } })).status).toBe(
        "DISABLED",
      );
      expect((await prisma.session.findMany()).map((s) => s.sid)).toEqual(["s2"]);

      expect((await cli(["enable", "ana.ruiz"])).code).toBe(EXIT_OK);
      expect((await prisma.account.findUniqueOrThrow({ where: { userId } })).status).toBe("ACTIVE");
    });

    it("lets one of several admins be disabled without --force", async () => {
      await createAdmin("ana.ruiz");
      await createAdmin("luis.gomez");
      expect((await cli(["disable", "luis.gomez"])).code).toBe(EXIT_OK);
    });

    it("only touches personal_CATT accounts", async () => {
      const alumno = await identity.registerAlumno({
        numeroBoleta: "2020000001",
        name: "Ana",
        lastName: "Pérez",
        email: "a@example.com",
        phone: "5512345678",
        password: "correct horse battery",
      });
      const res = await cli(["disable", "2020000001"]);
      expect(res.code).toBe(EXIT_ERROR);
      expect(res.err).toContain("No existe un personal_CATT");
      expect(
        (await prisma.account.findUniqueOrThrow({ where: { userId: alumno.id } })).status,
      ).toBe("PENDING_REVIEW");
    });
  });

  describe("reset-password and unlock", () => {
    it("sets a new password, ends sessions and clears the lockout", async () => {
      await createAdmin("ana.ruiz");
      const { userId } = await identity.findPersonalCattByUsername("ana.ruiz");
      await prisma.session.create({
        data: { sid: "s1", sess: { userId }, expire: new Date(Date.now() + 60_000) },
      });
      await prisma.loginThrottle.create({
        data: {
          subjectType: "USERNAME",
          subject: "ana.ruiz",
          failures: 6,
          lockedUntil: new Date(Date.now() + 60_000),
        },
      });

      const res = await cli(["reset-password", "ana.ruiz"], {
        secret: ["another long passphrase"],
      });
      expect(res.code).toBe(EXIT_OK);

      const account = await prisma.account.findUniqueOrThrow({
        where: { userId },
        include: { credential: true },
      });
      expect(
        await passwords.verify(account.credential!.passwordHash, "another long passphrase"),
      ).toBe(true);
      expect(await passwords.verify(account.credential!.passwordHash, PASS)).toBe(false);
      expect(await prisma.session.count()).toBe(0);
      expect(await prisma.loginThrottle.count()).toBe(0);
    });

    it("rejects a weak new password and leaves the old one", async () => {
      await createAdmin("ana.ruiz");
      const res = await cli(["reset-password", "ana.ruiz"], {
        secret: ["ana.ruiz-is-my-password"],
      });
      expect(res.code).toBe(EXIT_ERROR);
      const account = await prisma.account.findUniqueOrThrow({
        where: { username: "ana.ruiz" },
        include: { credential: true },
      });
      expect(await passwords.verify(account.credential!.passwordHash, PASS)).toBe(true);
    });

    it("unlocks without changing the password", async () => {
      await createAdmin("ana.ruiz");
      await prisma.loginThrottle.create({
        data: {
          subjectType: "USERNAME",
          subject: "ana.ruiz",
          failures: 9,
          lockedUntil: new Date(Date.now() + 60_000),
        },
      });
      expect((await cli(["unlock", "ana.ruiz"])).code).toBe(EXIT_OK);
      expect(await prisma.loginThrottle.count()).toBe(0);
    });
  });

  it("audits every command under the CLI actor, with an intact chain", async () => {
    await createAdmin("ana.ruiz");
    await createAdmin("luis.gomez");
    await cli(["disable", "luis.gomez"]);
    await cli(["enable", "luis.gomez"]);
    await cli(["reset-password", "luis.gomez"], { secret: ["yet another long passphrase"] });
    await cli(["unlock", "luis.gomez"]);

    const entries = await prisma.auditLog.findMany({ orderBy: { seq: "asc" } });
    expect(entries.map((e) => e.action)).toEqual([
      "user.created",
      "user.created",
      "account.disabled",
      "account.enabled",
      "password.reset",
      "account.unlocked",
    ]);
    expect(new Set(entries.map((e) => e.actorId))).toEqual(new Set(["cli:tester"]));
    expect(await audit.verify()).toMatchObject({ ok: true, checked: 6 });
  });
});
