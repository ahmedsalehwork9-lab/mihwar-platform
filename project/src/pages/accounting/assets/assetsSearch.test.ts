import { describe, expect, it } from "vitest";
import { buildRow, filterRows, DEFAULT_FILTERS, type AssetLike } from "./assetsLogic";

const a = (id: number, name: string, cost: number): AssetLike => ({ id, name, category: "معدات", acquire_date: "2025-01-01", cost, salvage_value: 0, useful_life_years: 5, account_id: null, expense_account_id: null, accum_account_id: null, depr_posted: 0, notes: null, is_active: true, branch_id: null });
const rows = [buildRow(a(1, "ثلاجة", 12500), "2026-01-01"), buildRow(a(2, "فرن", 3000), "2026-01-01")];

describe("بحث الأصول", () => {
  it("يجد الأصل بقيمة التكلفة", () => {
    expect(filterRows(rows, { ...DEFAULT_FILTERS, q: "12500" }, new Map()).map((r) => r.a.id)).toEqual([1]);
  });
  it("ما زال يجد بالاسم", () => {
    expect(filterRows(rows, { ...DEFAULT_FILTERS, q: "فرن" }, new Map()).map((r) => r.a.id)).toEqual([2]);
  });
});
