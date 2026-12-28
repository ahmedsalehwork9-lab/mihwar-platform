import { describe, expect, it } from "vitest";
import { hubRange, listFor, lowStockCount, salesByBranch, sideCounts } from "./hubLogic";

describe("hubLogic", () => {
  it("ranges", () => {
    expect(hubRange("month", "2026-12-28")).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    expect(hubRange("last_month", "2026-12-28")).toEqual({ from: "2026-11-01", to: "2026-11-30" });
    expect(hubRange("last_month", "2026-01-10")).toEqual({ from: "2025-12-01", to: "2025-12-31" });
    expect(hubRange("last_month", "2026-03-10")).toEqual({ from: "2026-02-01", to: "2026-02-28" });
    expect(hubRange("quarter", "2026-12-28").from).toBe("2026-10-01");
    expect(hubRange("custom", "2026-12-28", { from: "2026-02-01", to: "2026-02-10" })).toEqual({ from: "2026-02-01", to: "2026-02-10" });
  });
  it("sales by branch counts live invoices only, biggest first", () => {
    const live = (s: string | null | undefined) => s !== "cancelled";
    const rows = [{ branch_id: 73, status: "posted", total: 100 }, { branch_id: 72, status: "posted", total: 40.5 }, { branch_id: 73, status: "cancelled", total: 999 }, { branch_id: 73, status: "posted", total: 50 }, { branch_id: null, total: 5 }];
    expect(salesByBranch(rows, live, (id) => `B${id}`)).toEqual([{ label: "B73", value: 150 }, { label: "B72", value: 40.5 }]);
  });
  it("low stock needs a positive qty and a configured level", () => {
    expect(lowStockCount([{ qty: 2, min_quantity: null, reorder_level: 5 }, { qty: 0, min_quantity: null, reorder_level: 5 }, { qty: 9, min_quantity: null, reorder_level: 5 }, { qty: 3, min_quantity: 3, reorder_level: null }, { qty: 3, min_quantity: null, reorder_level: null }])).toBe(2);
  });
  const reps = [
    { id: "a", cat: "sales", en: "Sales Summary", ar: "ملخص المبيعات", dEn: "x", dAr: "إجماليات" },
    { id: "b", cat: "financial", en: "Balance Sheet", ar: "الميزانية العمومية", dEn: "y", dAr: "الأصول" },
    { id: "c", cat: "financial", en: "Trial Balance", ar: "ميزان المراجعة", dEn: "z", dAr: "أرصدة" },
  ];
  it("listFor by category, favorites and cross-category search", () => {
    const ok = () => true;
    expect(listFor(reps, "financial", "", [], ok).map((r) => r.id)).toEqual(["b", "c"]);
    expect(listFor(reps, "favorites", "", ["c"], ok).map((r) => r.id)).toEqual(["c"]);
    expect(listFor(reps, "dashboard", "", [], ok)).toEqual([]);
    expect(listFor(reps, "sales", "مراجعه", [], ok).map((r) => r.id)).toEqual(["c"]);
    expect(listFor(reps, "financial", "", [], (r) => r.id !== "b").map((r) => r.id)).toEqual(["c"]);
  });
  it("counts per category and favorites", () => {
    expect(sideCounts(reps, ["a", "c"], () => true)).toEqual({ favorites: 2, sales: 1, financial: 2 });
  });
});
