import { Injectable } from "@nestjs/common";
import { Prisma } from "../../generated/prisma/client.js";
import { PrismaService } from "../../prisma/prisma.service.js";
import { computeHash, type JsonValue } from "./audit.hash.js";

export const SYSTEM_ACTOR = "system";

export interface AuditEntry {
  /** User/account id, or {@link SYSTEM_ACTOR}. Not a FK: entries must outlive their actor. */
  actorId: string;
  /** Dotted verb, e.g. "user.created". */
  action: string;
  entityType: string;
  entityId: string;
  /** JSON-serializable context. Never put secrets or password hashes here. */
  metadata?: JsonValue;
}

export type VerifyResult =
  | { ok: true; checked: number }
  | { ok: false; checked: number; brokenAtSeq: bigint; reason: string };

/** Arbitrary constant; all writers must use the same key. */
const LOCK_NAME = "catt:audit_log";
const VERIFY_BATCH = 1000;

/**
 * Append-only, hash-chained audit log, enforced at the application layer.
 * Every entry hashes its content plus the previous entry's hash, so editing or
 * deleting a past row breaks the chain and {@link verify} reports where.
 */
@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Appends an entry inside the caller's transaction, so it commits or rolls back
   * together with the change it describes:
   *
   *   await prisma.$transaction(async (tx) => {
   *     await tx.user.create(...);
   *     await audit.record(tx, { ... });
   *   });
   *
   * Writers are serialized by a transaction-scoped advisory lock that is released on
   * commit/rollback, so keep audited transactions short.
   */
  async record(tx: Prisma.TransactionClient, entry: AuditEntry): Promise<void> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${LOCK_NAME}))`;

    const last = await tx.auditLog.findFirst({
      orderBy: { seq: "desc" },
      select: { hash: true },
    });

    // Date has ms precision, which Postgres stores exactly, so the hash can be recomputed.
    const createdAt = new Date();
    const metadata = entry.metadata ?? null;
    const previousHash = last?.hash ?? null;
    const hash = computeHash({ ...entry, metadata, previousHash, createdAt });

    await tx.auditLog.create({
      data: {
        actorId: entry.actorId,
        action: entry.action,
        entityType: entry.entityType,
        entityId: entry.entityId,
        metadata: metadata === null ? Prisma.DbNull : metadata,
        previousHash,
        hash,
        createdAt,
      },
    });
  }

  /** Walks the whole chain in order and reports the first inconsistency. */
  async verify(): Promise<VerifyResult> {
    let cursor: bigint | undefined;
    let expectedPrevious: string | null = null;
    let checked = 0;

    for (;;) {
      const rows = await this.prisma.auditLog.findMany({
        orderBy: { seq: "asc" },
        take: VERIFY_BATCH,
        ...(cursor !== undefined && { cursor: { seq: cursor }, skip: 1 }),
      });
      if (rows.length === 0) return { ok: true, checked };

      for (const row of rows) {
        const fail = (reason: string): VerifyResult => ({
          ok: false,
          checked,
          brokenAtSeq: row.seq,
          reason,
        });
        if (row.previousHash !== expectedPrevious) {
          return fail(
            "previous hash does not match the preceding entry (row removed or reordered)",
          );
        }
        const recomputed = computeHash({
          previousHash: row.previousHash,
          actorId: row.actorId,
          action: row.action,
          entityType: row.entityType,
          entityId: row.entityId,
          metadata: (row.metadata as JsonValue | null) ?? null,
          createdAt: row.createdAt,
        });
        if (recomputed !== row.hash) return fail("entry content does not match its hash");
        expectedPrevious = row.hash;
        checked++;
      }
      cursor = rows[rows.length - 1]!.seq;
    }
  }
}
