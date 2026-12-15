import { describe, expect, it } from "vitest";
import { buildPOLines, poRows, poText, poTotals, withQty } from "./purchaseOrderLogic";
import type { Suggestion } from "./reorderLogic";

const S = (o: Partial<Suggestion> & { branchId: number; productId: number; code: string }): Suggestion => ({ name: "صنف", qty: 0, daily: 1, daysLeft: 0, reorderPoint: 5, need: 10, transfers: [], buyQty: 10, action: "buy", urgency: "out", cost: 10, buyValue: 100, ...o });

describe("buildPOLines", () => {
  it("aggregates same code across branches with weighted cost", () => {
    const l = buildPOLines([S({ branchId: 1, productId: 1, code: "A-1", buyQty: 10, cost: 10 }), S({ branchId: 2, productId: 2, code: "a-1 ", buyQty: 30, cost: 20 })]);
    expect(l).toHaveLength(1); expect(l[0].qty).toBe(40); expect(l[0].cost).toBe(17.5); expect(l[0].value).toBe(700); expect(l[0].branches).toEqual([{ branchId: 1, qty: 10 }, { branchId: 2, qty: 30 }]);
  });
  it("skips transfer-only suggestions", () => { expect(buildPOLines([S({ branchId: 1, productId: 1, code: "X", buyQty: 0 })])).toEqual([]); });
  it("items without code stay separate by product id", () => { expect(buildPOLines([S({ branchId: 1, productId: 1, code: "" }), S({ branchId: 1, productId: 2, code: "" })])).toHaveLength(2); });
});
describe("withQty/totals", () => {
  const [l] = buildPOLines([S({ branchId: 1, productId: 1, code: "A", buyQty: 10, cost: 12.5 })]);
  it("recomputes value; invalid or non-positive drops the line", () => { expect(withQty(l, 4)?.value).toBe(50); expect(withQty(l, 0)).toBeNull(); expect(withQty(l, "abc")).toBeNull(); expect(withQty(l, -2)).toBeNull(); });
  it("totals", () => { expect(poTotals([l, { ...l, qty: 2, value: 25 }])).toEqual({ items: 2, qty: 12, value: 150 }); });
});
describe("text and rows", () => {
  const lines = buildPOLines([S({ branchId: 1, productId: 1, code: "A-1", name: "فلتر", buyQty: 5, cost: 10 })]);
  const h = { supplier: "مورد", date: "2026-12-16", orgName: "محور", notes: "عاجل" };
  it("text hides prices by default", () => { const t = poText(lines, h, "ar"); expect(t).toContain("1. [A-1] فلتر — الكمية: 5"); expect(t).not.toContain("×"); expect(t).toContain("عاجل"); expect(poText(lines, h, "en", true)).toContain("× 10.00"); });
  it("rows have header, line, total", () => { const r = poRows(lines, (id) => `ف${id}`, "ar"); expect(r).toHaveLength(3); expect(r[1][5]).toBe("ف1: 5"); expect(r[2][4]).toBe(50); });
});
