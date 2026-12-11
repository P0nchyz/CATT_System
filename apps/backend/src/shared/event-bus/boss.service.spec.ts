import { ConfigService } from "@nestjs/config";
import { BossService } from "./boss.service.js";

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

  const good = { id: "1", data: { to: "a@b.co", subject: "s", body: "b" } };
  const bad = { id: "2", data: { to: "nope" } };

  it("dead-letters invalid jobs without retry and passes valid ones on", async () => {
    const { service, raw } = setup();
    const handler = vi.fn().mockResolvedValue(undefined);
    await service.work("send-email", handler);

    const wrapped = raw.work.mock.calls[0]![2] as (jobs: unknown[]) => Promise<void>;
    await wrapped([good, bad]);

    expect(handler).toHaveBeenCalledWith([good]);
    expect(raw.send).toHaveBeenCalledWith(
      "send-email.dead",
      expect.objectContaining({ jobId: "2", queue: "send-email" }),
    );
    expect(raw.complete).toHaveBeenCalledWith("send-email", "2");
    expect(raw.fail).not.toHaveBeenCalled();
  });

  it("skips the handler when every job is invalid", async () => {
    const { service, raw } = setup();
    const handler = vi.fn();
    await service.work("send-email", handler);
    const wrapped = raw.work.mock.calls[0]![2] as (jobs: unknown[]) => Promise<void>;
    await wrapped([bad]);
    expect(handler).not.toHaveBeenCalled();
  });
});
