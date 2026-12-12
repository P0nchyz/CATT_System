import { ConfigService } from "@nestjs/config";
import { z } from "zod";
import { BossService } from "./boss.service.js";

vi.mock("./queues.js", () => ({
  QUEUES: {
    "test.dead": { name: "test.dead", schema: z.unknown() },
    test: {
      name: "test",
      schema: z.object({ n: z.number() }),
      options: { deadLetter: "test.dead" },
    },
  },
}));

// The real registry is empty, so the queue name is cast.
const QUEUE = "test" as never;

describe("BossService.work", () => {
  const config = {
    get: (k: string) =>
      ({ DATABASE_URL: "postgresql://u:p@localhost:5432/x", PGBOSS_SCHEMA: "pgboss" })[k],
  } as unknown as ConfigService<never, true>;

  function setup() {
    const service = new BossService(config, "worker");
    const raw = { send: vi.fn(), complete: vi.fn(), fail: vi.fn(), work: vi.fn() };
    (service as unknown as { boss: unknown }).boss = raw;
    return { service, raw };
  }

  const good = { id: "1", data: { n: 1 } };
  const bad = { id: "2", data: { n: "nope" } };

  it("dead-letters invalid jobs without retry and passes valid ones on", async () => {
    const { service, raw } = setup();
    const handler = vi.fn().mockResolvedValue(undefined);
    await service.work(QUEUE, handler);

    const wrapped = raw.work.mock.calls[0]![2] as (jobs: unknown[]) => Promise<void>;
    await wrapped([good, bad]);

    expect(handler).toHaveBeenCalledWith([good]);
    expect(raw.send).toHaveBeenCalledWith(
      "test.dead",
      expect.objectContaining({ jobId: "2", queue: "test" }),
    );
    expect(raw.complete).toHaveBeenCalledWith("test", "2");
    expect(raw.fail).not.toHaveBeenCalled();
  });

  it("skips the handler when every job is invalid", async () => {
    const { service, raw } = setup();
    const handler = vi.fn();
    await service.work(QUEUE, handler);
    const wrapped = raw.work.mock.calls[0]![2] as (jobs: unknown[]) => Promise<void>;
    await wrapped([bad]);
    expect(handler).not.toHaveBeenCalled();
  });
});
