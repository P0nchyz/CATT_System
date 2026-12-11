import { Test } from "@nestjs/testing";
import { ConfigModule } from "@nestjs/config";
import { PrismaModule } from "../src/prisma/prisma.module.js";
import { PrismaService } from "../src/prisma/prisma.service.js";
import { AuditModule, AuditService } from "../src/shared/audit/index.js";

describe("AuditService (integration)", () => {
  let prisma: PrismaService;
  let audit: AuditService;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
        PrismaModule,
        AuditModule,
      ],
    }).compile();
    await moduleRef.init();
    prisma = moduleRef.get(PrismaService);
    audit = moduleRef.get(AuditService);
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  beforeEach(async () => {
    await prisma.$executeRaw`TRUNCATE audit_log RESTART IDENTITY`;
  });

  const record = (n: number, metadata?: object) =>
    prisma.$transaction((tx) =>
      audit.record(tx, {
        actorId: "system",
        action: "test.event",
        entityType: "thing",
        entityId: String(n),
        metadata: metadata as never,
      }),
    );

  it("verifies an empty log", async () => {
    expect(await audit.verify()).toEqual({ ok: true, checked: 0 });
  });

  it("chains entries and round-trips metadata through the DB", async () => {
    await record(1, { z: 1, a: { nested: [1, 2, 3] }, s: "ñ ☃" });
    await record(2);
    const rows = await prisma.auditLog.findMany({ orderBy: { seq: "asc" } });
    expect(rows[0]!.previousHash).toBeNull();
    expect(rows[1]!.previousHash).toBe(rows[0]!.hash);
    expect(await audit.verify()).toEqual({ ok: true, checked: 2 });
  });

  it("keeps a valid chain under concurrent writers", async () => {
    await Promise.all(Array.from({ length: 25 }, (_, i) => record(i)));
    expect(await prisma.auditLog.count()).toBe(25);
    expect(await audit.verify()).toEqual({ ok: true, checked: 25 });
  });

  it("is atomic with the caller's transaction", async () => {
    await expect(
      prisma.$transaction(async (tx) => {
        await audit.record(tx, {
          actorId: "system",
          action: "test.event",
          entityType: "thing",
          entityId: "x",
        });
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    expect(await prisma.auditLog.count()).toBe(0);
    await record(1);
    expect(await audit.verify()).toEqual({ ok: true, checked: 1 });
  });

  it("detects an edited entry", async () => {
    await record(1);
    await record(2);
    await record(3);
    await prisma.$executeRaw`UPDATE audit_log SET action = 'tampered' WHERE seq = 2`;
    expect(await audit.verify()).toMatchObject({ ok: false, brokenAtSeq: 2n, checked: 1 });
  });

  it("detects a deleted entry", async () => {
    await record(1);
    await record(2);
    await record(3);
    await prisma.$executeRaw`DELETE FROM audit_log WHERE seq = 2`;
    expect(await audit.verify()).toMatchObject({ ok: false, brokenAtSeq: 3n, checked: 1 });
  });
});
