import { describe, expect, it } from "vitest";
import { EMPTY_MANUAL } from "./vatLogic";
import { hasManualValues, manualEqual, manualPayload, periodLocked, shouldMigrate, toManual } from "./vatManualLogic";

describe("vatManualLogic", () => {
  it("toManual keeps known numeric keys only", () => {
    expect(toManual({ b3Amount: 100.555, b5Amount: "50", evil: 1, b4Amount: "x", b8Vat: null })).toEqual({ ...EMPTY_MANUAL, b3Amount: 100.56, b5Amount: 50 });
    for (const bad of [null, undefined, 5, "s", [], [1]]) expect(toManual(bad)).toEqual(EMPTY_MANUAL);
    expect(toManual({ b3Amount: Infinity, b4Amount: NaN })).toEqual(EMPTY_MANUAL);
  });
  it("manualPayload sends non-zero rounded values only", () => {
    expect(manualPayload({ ...EMPTY_MANUAL, b3Amount: 10.004, b4Amount: 0.001, corrections: -5 })).toEqual({ b3Amount: 10, corrections: -5 });
    expect(manualPayload(EMPTY_MANUAL)).toEqual({});
  });
  it("hasManualValues / manualEqual", () => {
    expect(hasManualValues(EMPTY_MANUAL)).toBe(false); expect(hasManualValues({ ...EMPTY_MANUAL, b5Amount: 1 })).toBe(true);
    expect(manualEqual({ ...EMPTY_MANUAL, b3Amount: 0.004 }, EMPTY_MANUAL)).toBe(true); expect(manualEqual({ ...EMPTY_MANUAL, b3Amount: 1.01 }, EMPTY_MANUAL)).toBe(false);
  });
  it("periodLocked matches the server rule (from <= lock_through)", () => {
    expect(periodLocked("2026-10-01", null)).toBe(false); expect(periodLocked("2026-10-01", "2026-09-30")).toBe(false);
    expect(periodLocked("2026-10-01", "2026-10-01")).toBe(true); expect(periodLocked("2026-10-01", "2026-12-31")).toBe(true);
  });
  it("shouldMigrate only when no server row, local values and not locked", () => {
    const v = { ...EMPTY_MANUAL, b4Amount: 9 };
    expect(shouldMigrate(false, v, false)).toBe(true); expect(shouldMigrate(true, v, false)).toBe(false);
    expect(shouldMigrate(false, v, true)).toBe(false); expect(shouldMigrate(false, EMPTY_MANUAL, false)).toBe(false);
  });
});
