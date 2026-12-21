import { describe, expect, it } from "vitest";
import { zatcaAvailable } from "./zatcaScope";
describe("zatcaAvailable", () => {
  it("سعودية فقط وبعد التحميل", () => {
    expect(zatcaAvailable("SA", false)).toBe(true); expect(zatcaAvailable("sa", false)).toBe(true);
    expect(zatcaAvailable("EG", false)).toBe(false); expect(zatcaAvailable("AE", false)).toBe(false);
    expect(zatcaAvailable("SA", true)).toBe(false); expect(zatcaAvailable(null, false)).toBe(false); expect(zatcaAvailable(undefined, false)).toBe(false);
  });
});
