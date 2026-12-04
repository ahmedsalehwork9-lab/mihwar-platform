import { describe, it, expect } from "vitest";
import { aggregateSales, computeSuggestions, isStagnant, saleKey, DEFAULT_PARAMS, type StockRow, type SalesAgg } from "./reorderLogic";

const S = (branchId: number, code: string, qty: number, o: Partial<StockRow> = {}): StockRow => ({ branchId, productId: branchId * 100 + code.length, code, name: `صنف ${code}`, qty, minQty: 0, reorderLevel: 0, maxQty: 0, cost: 10, ...o });
const today = "2026-12-05";
const sales = (rows: [number, string, number, string][]): Map<string, SalesAgg> => new Map(rows.map(([b, c, sold, last]) => [saleKey(b, c), { sold, lastSale: last }]));

describe("isStagnant", () => {
  it("بلا مبيعات أو بيع قديم = راكد", () => {
    expect(isStagnant(undefined, today, DEFAULT_PARAMS)).toBe(true);
    expect(isStagnant({ sold: 0, lastSale: null }, today, DEFAULT_PARAMS)).toBe(true);
    expect(isStagnant({ sold: 5, lastSale: "2026-08-01" }, today, DEFAULT_PARAMS)).toBe(true);
    expect(isStagnant({ sold: 5, lastSale: "2026-12-01" }, today, DEFAULT_PARAMS)).toBe(false);
  });
});
describe("computeSuggestions", () => {
  it("الراكد لا يُقترح له شيء حتى لو رصيده صفر", () => {
    const r = computeSuggestions([S(1, "A", 0, { minQty: 5 })], new Map(), today);
    expect(r.suggestions).toHaveLength(0); expect(r.stagnant).toBe(1);
  });
  it("متحرك ومنخفض بلا فروع أخرى → شراء", () => {
    const r = computeSuggestions([S(1, "A", 2)], sales([[1, "A", 90, "2026-12-04"]]), today);
    const s = r.suggestions[0]; expect(s.action).toBe("buy"); expect(s.daily).toBe(1); expect(s.need).toBe(35); expect(s.buyQty).toBe(35); expect(s.urgency).toBe("critical");
  });
  it("فرع آخر عنده فائض → تحويل أولًا ثم شراء الباقي", () => {
    const st = [S(1, "A", 2), S(2, "A", 20)];
    const r = computeSuggestions(st, sales([[1, "A", 90, "2026-12-04"]]), today); // الفرع 2 راكد: يحتفظ بالحد الأدنى (0) فيتبرع بـ20
    const s = r.suggestions[0]; expect(s.transfers).toEqual([{ fromBranch: 2, qty: 20 }]); expect(s.buyQty).toBe(15); expect(s.action).toBe("both");
  });
  it("تحويل كامل بلا شراء عند كفاية الفائض", () => {
    const r = computeSuggestions([S(1, "A", 2), S(2, "A", 100)], sales([[1, "A", 90, "2026-12-04"]]), today);
    expect(r.suggestions[0].action).toBe("transfer"); expect(r.suggestions[0].buyQty).toBe(0);
  });
  it("الفائض لا يُستهلك مرتين لفرعين محتاجين", () => {
    const st = [S(1, "A", 0), S(2, "A", 0), S(3, "A", 30)];
    const r = computeSuggestions(st, sales([[1, "A", 90, "2026-12-04"], [2, "A", 90, "2026-12-04"]]), today);
    const got = r.suggestions.reduce((a, s) => a + s.transfers.reduce((x, t) => x + t.qty, 0), 0); expect(got).toBeLessThanOrEqual(30);
  });
  it("الرصيد الكافي لا يظهر", () => {
    expect(computeSuggestions([S(1, "A", 500)], sales([[1, "A", 90, "2026-12-04"]]), today).suggestions).toHaveLength(0);
  });
  it("حد إعادة الطلب المحدد على الصنف يُحترم", () => {
    const r = computeSuggestions([S(1, "A", 8, { reorderLevel: 10, maxQty: 50 })], sales([[1, "A", 9, "2026-12-04"]]), today);
    expect(r.suggestions[0].need).toBe(42);
  });
  it("نفاد الرصيد = out ويرتب أولًا", () => {
    const r = computeSuggestions([S(1, "A", 3), S(1, "B", 0)], sales([[1, "A", 90, "2026-12-04"], [1, "B", 90, "2026-12-04"]]), today);
    expect(r.suggestions[0].code).toBe("B"); expect(r.suggestions[0].urgency).toBe("out");
  });
});
describe("aggregateSales", () => {
  it("يطرح المرتجع ويتجاهل غير المبيعات", () => {
    const m = aggregateSales([{ branchId: 1, code: "A", type: "sale_out", qty: -10, date: "2026-12-01" }, { branchId: 1, code: "A", type: "sale_return_in", qty: 2, date: "2026-12-02" }, { branchId: 1, code: "A", type: "transfer_out", qty: -5, date: "2026-12-03" }]);
    expect(m.get(saleKey(1, "A"))).toEqual({ sold: 8, lastSale: "2026-12-01" });
  });
});
