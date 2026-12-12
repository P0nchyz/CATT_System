/** Failed-login policy (agreed with the product owner). */
export const THROTTLE = {
  /** Failures older than this stop counting (per username). */
  usernameWindowSeconds: 60 * 60,
  /** Per-IP counters only decide when a captcha is required; they never block. */
  ipWindowSeconds: 15 * 60,
  /** Failures from one IP (shared institutional address!) before everyone there gets a captcha. */
  ipCaptchaThreshold: 10,
  /** Consecutive failures before the first lock. */
  lockThreshold: 5,
} as const;

/** Lock length after `failures` consecutive failures: 5-6 -> 1 min, 7-8 -> 5, 9-10 -> 15, 11+ -> 30. */
export function lockSeconds(failures: number): number {
  if (failures < THROTTLE.lockThreshold) return 0;
  if (failures <= 6) return 60;
  if (failures <= 8) return 5 * 60;
  if (failures <= 10) return 15 * 60;
  return 30 * 60;
}

/** Remember-me is not offered to the highest-privilege accounts (no second factor yet). */
export const NO_REMEMBER_TYPES = ["PERSONAL_CATT"] as const;
