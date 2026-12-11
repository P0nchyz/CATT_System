import { canonicalJson, computeHash, type HashedFields } from "./audit.hash.js";

const base: HashedFields = {
  previousHash: null,
  actorId: "u1",
  action: "user.created",
  entityType: "user",
  entityId: "e1",
  metadata: { b: 1, a: [2, { d: 4, c: 3 }] },
  createdAt: new Date("2026-12-11T10:00:00.123Z"),
};

describe("canonicalJson", () => {
  it("sorts keys at every depth", () => {
    expect(canonicalJson({ b: 1, a: { z: 1, y: [{ q: 1, p: 2 }] } })).toBe(
      '{"a":{"y":[{"p":2,"q":1}],"z":1},"b":1}',
    );
  });

  it("is independent of key insertion order", () => {
    expect(canonicalJson({ a: 1, b: 2 })).toBe(canonicalJson({ b: 2, a: 1 }));
  });
});

describe("computeHash", () => {
  it("is deterministic and key-order independent for metadata", () => {
    const reordered = { ...base, metadata: { a: [2, { c: 3, d: 4 }], b: 1 } };
    expect(computeHash(base)).toBe(computeHash(reordered));
    expect(computeHash(base)).toMatch(/^[0-9a-f]{64}$/);
  });

  it.each([
    ["previousHash", { previousHash: "abc" }],
    ["actorId", { actorId: "u2" }],
    ["action", { action: "user.deleted" }],
    ["entityType", { entityType: "account" }],
    ["entityId", { entityId: "e2" }],
    ["metadata", { metadata: null }],
    ["createdAt", { createdAt: new Date("2026-12-11T10:00:00.124Z") }],
  ])("changes when %s changes", (_name, patch) => {
    expect(computeHash({ ...base, ...patch })).not.toBe(computeHash(base));
  });
});
