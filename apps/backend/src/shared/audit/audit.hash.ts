import { createHash } from "node:crypto";

export type JsonValue = string | number | boolean | null | JsonValue[] | { [k: string]: JsonValue };

/** Deterministic JSON: object keys sorted, no whitespace. Safe to hash. */
export function canonicalJson(value: JsonValue): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k]!)}`).join(",")}}`;
}

/** The exact fields covered by an entry's hash. `createdAt` is ISO-8601 with ms precision. */
export interface HashedFields {
  previousHash: string | null;
  actorId: string;
  action: string;
  entityType: string;
  entityId: string;
  metadata: JsonValue | null;
  createdAt: Date;
}

export function computeHash(f: HashedFields): string {
  const payload = canonicalJson({
    previousHash: f.previousHash,
    actorId: f.actorId,
    action: f.action,
    entityType: f.entityType,
    entityId: f.entityId,
    metadata: f.metadata,
    createdAt: f.createdAt.toISOString(),
  });
  return createHash("sha256").update(payload).digest("hex");
}
