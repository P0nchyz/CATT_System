import { describe, expect, it } from "vitest";
import { fromDbDate, institutionDate, toDbDate } from "./institution-date.js";

describe("institutionDate", () => {
  it("uses the institution's calendar day, not UTC's", () => {
    // 03:00 UTC on the 2nd is still the evening of the 1st in Mexico City (UTC-6).
    expect(institutionDate(new Date("2026-03-02T03:00:00Z"))).toBe("2026-03-01");
    expect(institutionDate(new Date("2026-03-02T07:00:00Z"))).toBe("2026-03-02");
  });
});

describe("db dates", () => {
  it("round-trips", () => {
    expect(fromDbDate(toDbDate("2026-08-17"))).toBe("2026-08-17");
  });
});
