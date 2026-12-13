/** "Name LastName SecondLastName", skipping what is missing. */
export function fullName(p: {
  name: string;
  lastName: string;
  secondLastName?: string | null;
}): string {
  return [p.name, p.lastName, p.secondLastName].filter(Boolean).join(" ");
}
