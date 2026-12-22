import { describe, expect, it } from "vitest";
import { applicable, effectivePrice, filterByIssue, issuesOf, summarize, suggestPrices, type QItem } from "./qualityLogic";

const base: QItem = { id: 1, branchId: 72, code: "A", name: "n", brand: "b", category: "c", barcode: "x", image: "i", qty: 5, cost: 10, selling: 15, marginPct: null, reorderLevel: 2, minQty: null };
const mk = (o: Partial<QItem>): QItem => ({ ...base, ...o });

describe("effectivePrice", () => {
  it("fixed price wins, else margin on positive cost, else null", () => {
    expect(effectivePrice(base)).toBe(15);
    expect(effectivePrice(mk({ selling: null, marginPct: 20 }))).toBe(12);
    expect(effectivePrice(mk({ selling: null, marginPct: 20, cost: 0 }))).toBeNull();
    expect(effectivePrice(mk({ selling: null }))).toBeNull();
  });
});
describe("issuesOf", () => {
  it("a complete item has no issues", () => expect(issuesOf(base)).toEqual([]));
  it("stocked without any price source", () => {
    const i = issuesOf(mk({ selling: null })); expect(i).toContain("stocked_no_price"); expect(i).toContain("no_price");
  });
  it("zero-stock without price is only no_price", () => { const i = issuesOf(mk({ selling: null, qty: 0 })); expect(i).toContain("no_price"); expect(i).not.toContain("stocked_no_price"); });
  it("negative qty, zero cost with stock, below cost", () => {
    expect(issuesOf(mk({ qty: -1 }))).toContain("negative_qty");
    expect(issuesOf(mk({ cost: 0 }))).toContain("stocked_zero_cost"); expect(issuesOf(mk({ cost: 0, qty: 0 }))).not.toContain("stocked_zero_cost");
    expect(issuesOf(mk({ selling: 9 }))).toContain("below_cost"); expect(issuesOf(mk({ selling: 10 }))).not.toContain("below_cost");
    expect(issuesOf(mk({ selling: null, marginPct: -10 }))).toContain("below_cost");
  });
  it("blank text fields incl. whitespace, and reorder via either field", () => {
    const i = issuesOf(mk({ category: "  ", barcode: "", brand: " ", image: "", reorderLevel: null, minQty: null })); for (const k of ["no_category", "no_barcode", "no_brand", "no_image", "no_reorder"]) expect(i).toContain(k);
    expect(issuesOf(mk({ reorderLevel: null, minQty: 0 }))).not.toContain("no_reorder");
  });
});
describe("summarize / filter", () => {
  const items = [base, mk({ id: 2, selling: null }), mk({ id: 3, qty: 0, selling: null, barcode: "" })];
  it("counts, clean, stocked value, score range", () => {
    const s = summarize(items); expect(s.total).toBe(3); expect(s.clean).toBe(1); expect(s.counts.no_price).toBe(2); expect(s.counts.stocked_no_price).toBe(1); expect(s.counts.no_barcode).toBe(1);
    expect(s.stockedValue).toBe(100); expect(s.score).toBeGreaterThan(0); expect(s.score).toBeLessThan(100);
    expect(summarize([]).score).toBe(100); expect(summarize([base]).score).toBe(100);
  });
  it("missing stored barcode alone does not hurt the score or cleanliness", () => {
    const s = summarize([mk({ barcode: "" })]); expect(s.score).toBe(100); expect(s.clean).toBe(1); expect(s.counts.no_barcode).toBe(1);
  });
  it("filterByIssue", () => { expect(filterByIssue(items, "all")).toHaveLength(3); expect(filterByIssue(items, "stocked_no_price").map((x) => x.id)).toEqual([2]); });
});
describe("suggestPrices", () => {
  const items = [mk({ id: 1, selling: null, cost: 10 }), mk({ id: 2, selling: null, cost: 0 }), mk({ id: 3 }), mk({ id: 4, selling: null, qty: 0, cost: 10 }), mk({ id: 5, selling: null, marginPct: 20 }), mk({ id: 6, selling: null, cost: 3.33 })];
  it("only stocked, skips priced and zero-cost, rounds up", () => {
    const r = suggestPrices(items, 30, "none"); expect(r.map((x) => x.id)).toEqual([1, 2, 3, 5, 6]);
    expect(r.find((x) => x.id === 1)?.newPrice).toBe(13); expect(r.find((x) => x.id === 2)?.skipped).toBe("no_cost"); expect(r.find((x) => x.id === 3)?.skipped).toBe("has_price"); expect(r.find((x) => x.id === 5)?.skipped).toBe("has_price");
    expect(r.find((x) => x.id === 6)?.newPrice).toBe(4.33);
    expect(suggestPrices(items, 30, "1").find((x) => x.id === 6)?.newPrice).toBe(5);
    expect(suggestPrices(items, 30, "0.5").find((x) => x.id === 6)?.newPrice).toBe(4.5);
    expect(suggestPrices(items, 30, "0.5").find((x) => x.id === 1)?.newPrice).toBe(13);
  });
  it("includes zero-stock when asked; invalid margin yields nothing", () => {
    expect(suggestPrices(items, 30, "none", false).map((x) => x.id)).toContain(4);
    expect(suggestPrices(items, -1, "none")).toEqual([]); expect(suggestPrices(items, NaN, "none")).toEqual([]);
  });
  it("applicable keeps only priced rows", () => { expect(applicable(suggestPrices(items, 30, "none")).map((x) => x.id)).toEqual([1, 6]); });
  it("margin 0 gives cost price", () => expect(suggestPrices([mk({ selling: null, cost: 7 })], 0, "none")[0].newPrice).toBe(7));
});
