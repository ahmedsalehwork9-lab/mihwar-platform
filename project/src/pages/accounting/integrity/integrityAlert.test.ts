import { describe, expect, it } from "vitest";
import type { Check } from "./integrityLogic";
import { ALERT_TTL_MS, alertCount, alertHasErrors, alertKey, alertSub, isFresh, parseAlert, summarizeAlert } from "./integrityAlert";

const C = (id: string, sev: Check["sev"], count: number): Check => ({ id, sev, titleAr: `ع-${id}`, titleEn: `en-${id}`, hintAr: "", hintEn: "", count, amount: 0, sample: [] });
describe("summarizeAlert", () => {
  it("counts only failing errors/warnings; infos and clean checks stay silent", () => {
    const a = summarizeAlert([C("a", "warn", 3), C("b", "error", 1), C("c", "info", 9), C("d", "error", 0), C("e", "warn", 0)], 5);
    expect(a.errors).toBe(1); expect(a.warns).toBe(1); expect(alertCount(a)).toBe(2); expect(a.at).toBe(5);
  });
  it("top is the most severe failing check", () => { const a = summarizeAlert([C("w", "warn", 7), C("e", "error", 2)], 1); expect(a.top).toMatchObject({ id: "e", sev: "error", count: 2 }); });
  it("all clear → no top, zero count", () => { const a = summarizeAlert([C("a", "error", 0), C("b", "info", 4)], 1); expect(a.top).toBeNull(); expect(alertCount(a)).toBe(0); expect(alertHasErrors(a)).toBe(false); });
  it("alertHasErrors true only with errors", () => { expect(alertHasErrors(summarizeAlert([C("e", "error", 1)], 1))).toBe(true); expect(alertHasErrors(summarizeAlert([C("w", "warn", 1)], 1))).toBe(false); });
});
describe("cache", () => {
  it("round-trips and rejects garbage", () => {
    const a = summarizeAlert([C("e", "error", 2)], 100); expect(parseAlert(JSON.stringify(a))).toEqual(a);
    for (const bad of [null, "", "{", "[]", "{\"at\":\"x\"}", JSON.stringify({ at: 1, errors: 1 })]) expect(parseAlert(bad)).toBeNull();
  });
  it("freshness window is one hour and rejects future timestamps", () => {
    const a = summarizeAlert([], 1000); expect(isFresh(a, 1000 + ALERT_TTL_MS - 1)).toBe(true); expect(isFresh(a, 1000 + ALERT_TTL_MS)).toBe(false); expect(isFresh(a, 999)).toBe(false); expect(isFresh(null, 1)).toBe(false);
  });
  it("key is per organization", () => { expect(alertKey(1)).not.toBe(alertKey(2)); });
});
describe("alertSub", () => {
  it("names the top check and how many others", () => {
    const a = summarizeAlert([C("e", "error", 2), C("w", "warn", 5), C("x", "warn", 1)], 1);
    expect(alertSub(a, false)).toBe("en-e (2) · +2 more"); expect(alertSub(a, true)).toBe("ع-e (2) · +2 أخرى");
    expect(alertSub(summarizeAlert([C("e", "error", 2)], 1), false)).toBe("en-e (2)"); expect(alertSub(null, true)).toBe("");
  });
});
