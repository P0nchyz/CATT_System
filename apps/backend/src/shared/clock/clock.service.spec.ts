import type { ConfigService } from "@nestjs/config";
import { describe, expect, it, vi } from "vitest";
import type { PrismaService } from "../../prisma/prisma.service.js";
import type { AuditService } from "../audit/index.js";
import { ClockService } from "./clock.service.js";

function make(demo: boolean, row: { today: Date } | null) {
  const findUnique = vi.fn().mockResolvedValue(row);
  const config = { get: () => demo } as unknown as ConfigService<never, true>;
  const prisma = { simulatedClock: { findUnique } } as unknown as PrismaService;
  return { clock: new ClockService(config as never, prisma, {} as AuditService), findUnique };
}

describe("ClockService", () => {
  it("uses the simulated day when the demo flag is on", async () => {
    const { clock } = make(true, { today: new Date("2026-03-01T00:00:00Z") });
    expect(await clock.snapshot()).toEqual({ today: "2026-03-01", simulated: true });
  });

  it("ignores a leftover simulated day when the demo flag is off", async () => {
    const { clock, findUnique } = make(false, { today: new Date("2026-03-01T00:00:00Z") });
    const snap = await clock.snapshot();
    expect(snap.simulated).toBe(false);
    expect(snap.today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(findUnique).not.toHaveBeenCalled();
  });

  it("falls back to the real day when nothing is simulated", async () => {
    const { clock } = make(true, null);
    expect((await clock.snapshot()).simulated).toBe(false);
  });
});
