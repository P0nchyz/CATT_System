import { PERIODO_STATES, PROTOCOLO_STATES } from "@CATT_System/contracts";
import { describe, expect, it } from "vitest";
import { STATE_VOCABULARIES, stateTone } from "./status";

describe("status tones", () => {
  it("covers every protocolo and periodo state", () => {
    expect(Object.keys(STATE_VOCABULARIES.protocolo.tones).sort()).toEqual(
      [...PROTOCOLO_STATES].sort(),
    );
    expect(Object.keys(STATE_VOCABULARIES.periodo.tones).sort()).toEqual(
      [...PERIODO_STATES].sort(),
    );
  });
  it("falls back to neutral for an unknown state", () => {
    expect(stateTone("grupo", "something-new")).toBe("neutral");
    expect(stateTone("protocolo", "canceled")).toBe("danger");
  });
});
