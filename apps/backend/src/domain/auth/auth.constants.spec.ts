import { lockSeconds } from "./auth.constants.js";

describe("lockSeconds", () => {
  it.each([
    [1, 0],
    [4, 0],
    [5, 60],
    [6, 60],
    [7, 300],
    [8, 300],
    [9, 900],
    [10, 900],
    [11, 1800],
    [50, 1800],
  ])("after %i failures locks for %i seconds", (failures, seconds) => {
    expect(lockSeconds(failures)).toBe(seconds);
  });
});
