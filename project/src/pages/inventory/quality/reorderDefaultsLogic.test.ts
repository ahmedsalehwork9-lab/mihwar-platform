import { describe, expect, it } from "vitest";
import { categoryCounts, needsLimits, parseDefault, planDefaults } from "./reorderDefaultsLogic";
import type { QItem } from "./qualityLogic";

const mk = (o: Partial<QItem>): QItem => ({ id: 1, branchId: 72, code: "A", name: "n", brand: "", category: "فلاتر", barcode: "", image: "", qty: 0, cost: 1, selling: null, marginPct: null, reorderLevel: null, minQty: null, ...o });
describe("parseDefault", () => {
  it("needs both fields, reorder >= min >= 0", () => {
    expect(parseDefault({ min: "5", reorder: "10" })).toEqual({ min: 5, reorder: 10 }); expect(parseDefault({ min: "0", reorder: "0" })).toEqual({ min: 0, reorder: 0 });
    for (const e of [{ min: "", reorder: "5" }, { min: "5", reorder: "" }, { min: "5", reorder: "3" }, { min: "-1", reorder: "3" }, { min: "x", reorder: "3" }, undefined]) expect(parseDefault(e as never)).toBeNull();
  });
  it("accepts Arabic digits and separators", () => { expect(parseDefault({ min: "٥", reorder: "1,0" })).toEqual({ min: 5, reorder: 10 }); });
});
describe("needsLimits / categoryCounts", () => {
  it("an item with either limit set is left alone (even zero)", () => { expect(needsLimits({ reorderLevel: null, minQty: null })).toBe(true); expect(needsLimits({ reorderLevel: 0, minQty: null })).toBe(false); expect(needsLimits({ reorderLevel: null, minQty: 0 })).toBe(false); });
  it("counts per category, ignores uncategorized, sorted by missing", () => {
    const c = categoryCounts([mk({ id: 1 }), mk({ id: 2, reorderLevel: 3 }), mk({ id: 3, category: "فرامل" }), mk({ id: 4, category: "فرامل" }), mk({ id: 5, category: "  " })]);
    expect(c).toEqual([{ category: "فرامل", total: 2, missing: 2 }, { category: "فلاتر", total: 2, missing: 1 }]);
  });
});
describe("planDefaults", () => {
  const items = [mk({ id: 1 }), mk({ id: 2, reorderLevel: 3 }), mk({ id: 3, category: "فرامل" }), mk({ id: 4, category: "" }), mk({ id: 5, category: " فلاتر " })];
  it("applies only to categorized items without limits, in categories with a valid row", () => {
    const p = planDefaults(items, { "فلاتر": { min: "5", reorder: "10" }, "فرامل": { min: "", reorder: "" } });
    expect(p.rows.map((r) => r.id)).toEqual([1, 5]); expect(p.rows[0]).toMatchObject({ min: 5, reorder: 10, category: "فلاتر" }); expect(p.invalidCategories).toEqual([]);
  });
  it("reports half-filled or inconsistent rows instead of applying them", () => {
    const p = planDefaults(items, { "فلاتر": { min: "5", reorder: "" }, "فرامل": { min: "9", reorder: "2" } });
    expect(p.rows).toEqual([]); expect(p.invalidCategories.sort()).toEqual(["فرامل", "فلاتر"]);
  });
});
