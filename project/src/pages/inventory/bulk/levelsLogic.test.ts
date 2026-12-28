import { describe, expect, it } from "vitest";
import type { BulkItem } from "./bulkLogic";
import { EMPTY_LV, hasChange, planLevels, validateLevels, type LvOpts } from "./levelsLogic";

const base = { brand: "", category: "", cost: 1, selling: 2 };
const items: BulkItem[] = [
  { id: 1, code: "A", name: "a", ...base, shelf: "A-01", reorder: 5, min: 2, max: 20 },
  { id: 2, code: "B", name: "b", ...base },
  { id: 3, code: "C", name: "c", ...base, shelf: null, reorder: null, min: 10, max: 12 },
];
const o = (p: Partial<LvOpts>): LvOpts => ({ ...EMPTY_LV, ...p });

describe("تعديل الرف والحدود جماعيًا", () => {
  it("الافتراضي بلا تغيير ولا يكتب شيئًا", () => {
    expect(hasChange(EMPTY_LV)).toBe(false);
    expect(planLevels(items, EMPTY_LV).every((r) => !r.changed && Object.keys(r.patch).length === 0)).toBe(true);
  });
  it("تحديد موقع الرف يكتب العمود المتغير فقط", () => {
    const p = planLevels(items, o({ shelf: { mode: "set", value: " B-07 " } }));
    expect(p[0].patch).toEqual({ shelf_location: "B-07" }); expect(p[1].patch).toEqual({ shelf_location: "B-07" });
    expect(planLevels(items, o({ shelf: { mode: "set", value: "A-01" } }))[0].changed).toBe(false);
  });
  it("المسح يضع null ولا يلمس غيره", () => {
    const p = planLevels(items, o({ shelf: { mode: "clear", value: "" }, reorder: { mode: "clear", value: "" } }));
    expect(p[0].patch).toEqual({ shelf_location: null, reorder_level: null });
    expect(p[1].changed).toBe(false);
  });
  it("حد إعادة الطلب والأدنى والأقصى", () => {
    const p = planLevels(items, o({ reorder: { mode: "set", value: "8" }, min: { mode: "set", value: "3" }, max: { mode: "set", value: "30" } }));
    expect(p[0].patch).toEqual({ reorder_level: 8, min_quantity: 3, max_quantity: 30 });
  });
  it("الأقصى الأقل من الأدنى يُتخطى (نتيجة الدمج مع القيمة الحالية)", () => {
    const p = planLevels(items, o({ max: { mode: "set", value: "5" } }));
    expect(p[0].patch).toEqual({ max_quantity: 5 }); expect(p[0].changed).toBe(true);
    expect(p[2].skipped).toBe("RANGE"); expect(p[2].changed).toBe(false); expect(p[2].patch).toEqual({});
  });
  it("التحقق من المدخلات", () => {
    expect(validateLevels(o({ shelf: { mode: "set", value: "  " } }))).toEqual({ field: "shelf", err: "SHELF_EMPTY" });
    expect(validateLevels(o({ shelf: { mode: "set", value: "x".repeat(41) } }))).toEqual({ field: "shelf", err: "SHELF_LEN" });
    expect(validateLevels(o({ min: { mode: "set", value: "-1" } }))).toEqual({ field: "min", err: "NUM_INVALID" });
    expect(validateLevels(o({ max: { mode: "set", value: "" } }))).toEqual({ field: "max", err: "NUM_INVALID" });
    expect(validateLevels(o({ reorder: { mode: "set", value: "0" } }))).toBeNull();
  });
});
