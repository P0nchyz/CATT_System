import { describe, expect, it } from "vitest";
import { formatDate, formatDateTime } from "./format";

describe("format", () => {
  it("shows a calendar day without shifting it by time zone", () => {
    expect(formatDate("2026-03-02")).toMatch(/^2 mar\.? 2026$/);
    expect(formatDate("2026-12-31")).toMatch(/^31 dic\.? 2026$/);
  });
  it("shows an instant with day, month, year and 24-hour time", () => {
    expect(formatDateTime("2026-03-02T12:30:00Z")).toMatch(/^\d{1,2} mar\.? 2026,? \d{2}:\d{2}$/);
  });
});
