import { INSTITUTION_TIME_ZONE } from "@CATT_System/contracts";

const formatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: INSTITUTION_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** The calendar day (`YYYY-MM-DD`) it is at `instant` in the institution's time zone. */
export function institutionDate(instant: Date): string {
  return formatter.format(instant);
}

/** `YYYY-MM-DD` -> the Date Prisma expects for a `@db.Date` column. */
export const toDbDate = (date: string) => new Date(`${date}T00:00:00.000Z`);

/** The reverse: a `@db.Date` value back to `YYYY-MM-DD`. */
export const fromDbDate = (date: Date) => date.toISOString().slice(0, 10);
