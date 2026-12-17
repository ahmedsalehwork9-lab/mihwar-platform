import { describe, expect, it } from "vitest";
import { buildAutoGroups, quotesByCode, totalSaving, type PricePoint } from "./autoPoLogic";
import type { Suggestion } from "../../inventory/reorder/reorderLogic";

const sug = (o: Partial<Suggestion>): Suggestion => ({ branchId: 1, productId: 1, code: "A1", name: "صنف", qty: 0, daily: 1, daysLeft: 0, reorderPoint: 5, need: 10, transfers: [], buyQty: 10, action: "buy", urgency: "out", cost: 50, buyValue: 500, ...o });
const pp = (o: Partial<PricePoint>): PricePoint => ({ code: "A1", partyId: 1, supplier: "س1", date: "2026-11-01", unitCost: 40, ...o });
const T = "2026-12-17";

describe("quotesByCode", () => {
  it("يأخذ آخر سعر لكل مورّد ويرتّب من الأرخص", () => {
    const q = quotesByCode([pp({ unitCost: 40, date: "2026-10-01" }), pp({ unitCost: 45, date: "2026-11-01" }), pp({ partyId: 2, supplier: "س2", unitCost: 42 })], T).get("a1")!;
    expect(q.map((x) => [x.partyId, x.cost])).toEqual([[2, 42], [1, 45]]);
  });
  it("يتجاهل بلا مورّد/سعر صفر/خارج النافذة", () => {
    const m = quotesByCode([pp({ partyId: null }), pp({ unitCost: 0 }), pp({ date: "2025-01-01" })], T);
    expect(m.size).toBe(0);
  });
  it("الكود غير حساس لحالة الأحرف والمسافات", () => { expect(quotesByCode([pp({ code: " a1 " })], T).has("a1")).toBe(true); });
});

describe("buildAutoGroups", () => {
  const quotes = quotesByCode([pp({ unitCost: 40 }), pp({ partyId: 2, supplier: "س2", unitCost: 35 }), pp({ code: "B2", unitCost: 10 })], T);
  it("يوزّع على الأرخص ويجمع الفروع", () => {
    const g = buildAutoGroups([sug({ branchId: 1, buyQty: 4 }), sug({ branchId: 2, buyQty: 6, productId: 9 }), sug({ code: "B2", productId: 3, buyQty: 5 })], quotes);
    expect(g.map((x) => x.partyId)).toEqual([2, 1]);
    const a = g[0].lines[0]; expect(a.qty).toBe(10); expect(a.estCost).toBe(35); expect(a.branches.length).toBe(2); expect(a.saving).toBe(50);
    expect(g[0].total).toBe(350);
  });
  it("صنف بلا سجل أسعار يذهب لمجموعة «بلا مورّد» أخيرًا بتكلفته التقديرية", () => {
    const g = buildAutoGroups([sug({ code: "Z9", buyQty: 2, cost: 7 }), sug({ buyQty: 1 })], quotes);
    expect(g[g.length - 1].partyId).toBeNull(); expect(g[g.length - 1].total).toBe(14);
  });
  it("اختيار يدوي لمورّد آخر، أو null لإلغاء الاقتراح", () => {
    const ov = new Map<string, number | null>([["a1", 1]]);
    expect(buildAutoGroups([sug({})], quotes, ov)[0].partyId).toBe(1);
    expect(buildAutoGroups([sug({})], quotes, new Map([["a1", null]]))[0].partyId).toBeNull();
  });
  it("يتجاهل buyQty = 0 (يُغطّى بالتحويل)", () => { expect(buildAutoGroups([sug({ buyQty: 0, action: "transfer" })], quotes)).toEqual([]); });
  it("totalSaving", () => { expect(totalSaving(buildAutoGroups([sug({ buyQty: 10 })], quotes))).toBe(50); });
});
