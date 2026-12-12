import type { AccountStatus } from "../../generated/prisma/client.js";

/**
 * PENDING_REVIEW -> ACTIVE (approve) | DENIED (deny)
 * DENIED         -> PENDING_REVIEW (applicant re-applies)
 * ACTIVE         -> DISABLED, DISABLED -> ACTIVE
 */
const TRANSITIONS: Record<AccountStatus, readonly AccountStatus[]> = {
  PENDING_REVIEW: ["ACTIVE", "DENIED"],
  DENIED: ["PENDING_REVIEW"],
  ACTIVE: ["DISABLED"],
  DISABLED: ["ACTIVE"],
};

export const canTransition = (from: AccountStatus, to: AccountStatus) =>
  TRANSITIONS[from].includes(to);

/** An account that was never approved can be released (hard-deleted) to free its boleta. */
export const isReleasable = (status: AccountStatus) =>
  status === "PENDING_REVIEW" || status === "DENIED";
