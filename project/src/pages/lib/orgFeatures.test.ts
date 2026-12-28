import { vi } from "vitest";
import { describe, expect, it } from "vitest";
vi.mock("./supabase", () => ({ supabase: {} }));
import { FEATURE_KEYS, featureOn, featureVisible, parseFeatures } from "./orgFeatures";

describe("ميزات الشركة", () => {
  it("تحليل آمن لقيمة القاعدة", () => {
    expect(parseFeatures({ vehicle_fitment: true })).toEqual({ vehicle_fitment: true });
    expect(parseFeatures({ vehicle_fitment: false })).toEqual({ vehicle_fitment: false });
    expect(parseFeatures({ vehicle_fitment: "true", evil: true })).toEqual({});
    expect(parseFeatures(null)).toEqual({}); expect(parseFeatures([1])).toEqual({}); expect(parseFeatures("x")).toEqual({});
  });
  it("الغياب = مطفأة", () => {
    expect(featureOn(undefined, "vehicle_fitment")).toBe(false); expect(featureOn({}, "vehicle_fitment")).toBe(false); expect(featureOn({ vehicle_fitment: true }, "vehicle_fitment")).toBe(true);
    expect(FEATURE_KEYS).toContain("vehicle_fitment");
  });
  it("لا تظهر أثناء التحميل", () => {
    expect(featureVisible({ vehicle_fitment: true }, "vehicle_fitment", true)).toBe(false); expect(featureVisible({ vehicle_fitment: true }, "vehicle_fitment", false)).toBe(true); expect(featureVisible({}, "vehicle_fitment", false)).toBe(false);
  });
});
