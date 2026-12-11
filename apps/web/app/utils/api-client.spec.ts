import { describe, expect, it, vi } from "vitest";
import { createApiClient } from "./api-client";

const problem = (status: number, code: string) => ({
  status,
  data: { status, code, title: code },
});

function setup(raw: (url: string, opts?: { method?: string; headers?: Headers }) => unknown) {
  let token: string | null = null;
  const onUnauthorized = vi.fn();
  const rawFn = vi.fn(async (url: string, opts?: { method?: string; headers?: Headers }) =>
    raw(url, opts),
  );
  const api = createApiClient({
    raw: rawFn as never,
    getCsrf: () => token,
    setCsrf: (t) => {
      token = t;
    },
    onUnauthorized,
  });
  return { api, rawFn, onUnauthorized, token: () => token };
}

describe("createApiClient", () => {
  it("does not fetch a CSRF token for safe methods", async () => {
    const { api, rawFn } = setup(() => ({ ok: true }));
    await expect(api("/thing")).resolves.toEqual({ ok: true });
    expect(rawFn).toHaveBeenCalledTimes(1);
  });

  it("fetches a token once and sends it on unsafe methods", async () => {
    const { api, rawFn } = setup((url) => (url === "/csrf" ? { token: "t1" } : { ok: true }));
    await api("/thing", { method: "POST" });
    await api("/thing", { method: "DELETE" });

    const calls = rawFn.mock.calls;
    expect(calls.filter(([u]) => u === "/csrf")).toHaveLength(1);
    expect(calls.at(-1)![1]!.headers!.get("x-csrf-token")).toBe("t1");
  });

  it("shares one token refresh between concurrent requests", async () => {
    const { api, rawFn } = setup((url) => (url === "/csrf" ? { token: "t1" } : {}));
    await Promise.all([api("/a", { method: "POST" }), api("/b", { method: "POST" })]);
    expect(rawFn.mock.calls.filter(([u]) => u === "/csrf")).toHaveLength(1);
  });

  it("replays once with a fresh token after csrf_invalid", async () => {
    let issued = 0;
    const { api, rawFn } = setup((url, opts) => {
      if (url === "/csrf") return { token: `t${++issued}` };
      if (opts!.headers!.get("x-csrf-token") === "t1") throw problem(403, "csrf_invalid");
      return { ok: true };
    });
    await expect(api("/thing", { method: "POST" })).resolves.toEqual({ ok: true });
    expect(rawFn.mock.calls.filter(([u]) => u === "/csrf")).toHaveLength(2);
  });

  it("gives up after a second csrf_invalid", async () => {
    const { api } = setup((url) => {
      if (url === "/csrf") return { token: "t" };
      throw problem(403, "csrf_invalid");
    });
    await expect(api("/thing", { method: "POST" })).rejects.toMatchObject({ code: "csrf_invalid" });
  });

  it("calls onUnauthorized on 401 and still throws", async () => {
    const { api, onUnauthorized } = setup(() => {
      throw problem(401, "unauthorized");
    });
    await expect(api("/me")).rejects.toMatchObject({ code: "unauthorized", status: 401 });
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });
});
