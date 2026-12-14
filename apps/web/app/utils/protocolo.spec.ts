import { PROTOCOLO_PHASES, PROTOCOLO_STATES, protocoloPhaseIndex } from "@CATT_System/contracts";
import { describe, expect, it } from "vitest";

describe("protocolo phases", () => {
  it("place every state except canceled in exactly one phase, in path order", () => {
    for (const state of PROTOCOLO_STATES) {
      const holders = PROTOCOLO_PHASES.filter((p) =>
        (p.states as readonly string[]).includes(state),
      );
      expect(holders).toHaveLength(state === "canceled" ? 0 : 1);
    }
    expect(protocoloPhaseIndex("canceled")).toBe(-1);
    expect(protocoloPhaseIndex("draft")).toBe(0);
    expect(protocoloPhaseIndex("closed")).toBe(PROTOCOLO_PHASES.length - 1);
  });
});
