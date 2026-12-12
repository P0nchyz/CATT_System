/** Account role == user type. One per person, immutable. */
export const USER_TYPES = ["alumno", "profesor", "personal_catt", "director_externo"] as const;
export type UserType = (typeof USER_TYPES)[number];

export const ACCOUNT_STATUSES = ["pending_review", "active", "denied", "disabled"] as const;
export type AccountStatus = (typeof ACCOUNT_STATUSES)[number];

export const TT_ROLES = [
  "director",
  "sinodal",
  "profesor_seguimiento",
  "profesor_titular",
] as const;
export type TTRole = (typeof TT_ROLES)[number];
