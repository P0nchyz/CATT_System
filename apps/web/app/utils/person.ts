export const fullName = (p: { name: string; lastName: string; secondLastName?: string | null }) =>
  [p.name, p.lastName, p.secondLastName].filter(Boolean).join(" ");
