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

import { DEFAULT_TIERS, planPrices, siblingRatios, tierMargin, validTiers, type PlanOpts } from "./qualityLogic";
describe("tiers", () => {
  it("default tiers are valid and pick the right band", () => {
    expect(validTiers(DEFAULT_TIERS)).toBe(true);
    expect(tierMargin(5, DEFAULT_TIERS)).toBe(150); expect(tierMargin(10, DEFAULT_TIERS)).toBe(125); expect(tierMargin(29.99, DEFAULT_TIERS)).toBe(125); expect(tierMargin(99, DEFAULT_TIERS)).toBe(88);
    expect(tierMargin(100, DEFAULT_TIERS)).toBe(58); expect(tierMargin(299, DEFAULT_TIERS)).toBe(58); expect(tierMargin(300, DEFAULT_TIERS)).toBe(46); expect(tierMargin(5000, DEFAULT_TIERS)).toBe(46);
    expect(tierMargin(0, DEFAULT_TIERS)).toBeNull(); expect(tierMargin(-1, DEFAULT_TIERS)).toBeNull();
  });
  it("rejects malformed tier tables", () => {
    expect(validTiers([])).toBe(false); expect(validTiers([{ upTo: 10, margin: 5 }])).toBe(false); expect(validTiers([{ upTo: 10, margin: 5 }, { upTo: 5, margin: 5 }, { upTo: null, margin: 1 }])).toBe(false);
    expect(validTiers([{ upTo: 10, margin: -1 }, { upTo: null, margin: 1 }])).toBe(false); expect(validTiers([{ upTo: 10, margin: NaN }, { upTo: null, margin: 1 }])).toBe(false);
    expect(tierMargin(5, [{ upTo: null, margin: 20 }])).toBe(20);
  });
});
describe("planPrices", () => {
  const o: PlanOpts = { method: "tiers", flatMargin: 30, tiers: DEFAULT_TIERS, useSibling: true, mode: "none", onlyStocked: false };
  const twin72 = mk({ id: 10, branchId: 72, code: "T-1", cost: 50, selling: 100 });          // ratio 2.0
  const un73 = mk({ id: 11, branchId: 73, code: " t-1 ", cost: 80, selling: null, qty: 0 });   // → 160
  const lone = mk({ id: 12, branchId: 73, code: "Z-9", cost: 50, selling: null, qty: 0 });     // tiers 88% → 94
  const noCost = mk({ id: 13, branchId: 73, code: "N", cost: 0, selling: null, qty: 0 });
  const all = [twin72, un73, lone, noCost];
  it("sibling first, then tiers; skips no-cost and priced", () => {
    const r = planPrices([twin72, un73, lone, noCost], all, o);
    expect(r.find((x) => x.id === 10)?.skipped).toBe("has_price");
    expect(r.find((x) => x.id === 11)).toMatchObject({ method: "sibling", newPrice: 160, ratio: 2, skipped: null });
    expect(r.find((x) => x.id === 12)).toMatchObject({ method: "tiers", newPrice: 94, skipped: null });
    expect(r.find((x) => x.id === 13)?.skipped).toBe("no_cost");
  });
  it("useSibling=false uses tiers or flat only", () => {
    expect(planPrices([un73], all, { ...o, useSibling: false }).find((x) => x.id === 11)?.newPrice).toBe(150.4);
    expect(planPrices([un73], all, { ...o, useSibling: false, method: "flat", flatMargin: 30 })[0]).toMatchObject({ method: "flat", newPrice: 104 });
  });
  it("a sibling in the SAME branch does not count (only other branches)", () => {
    const same = mk({ id: 20, branchId: 73, code: "S-1", cost: 10, selling: 30 }); const target = mk({ id: 21, branchId: 73, code: "s-1", cost: 10, selling: null, qty: 0 });
    expect(planPrices([target], [same, target], o)[0].method).toBe("tiers");
  });
  it("below-cost sibling ratios are ignored and never produce below-cost prices", () => {
    const bad = mk({ id: 30, branchId: 72, code: "B-1", cost: 10, selling: 4 }); const t = mk({ id: 31, branchId: 73, code: "B-1", cost: 10, selling: null, qty: 0 });
    expect(siblingRatios([bad]).size).toBe(0); expect(planPrices([t], [bad, t], o)[0].method).toBe("tiers");
    expect(planPrices([t], [t], { ...o, method: "flat", flatMargin: 0, useSibling: false })[0]).toMatchObject({ newPrice: 10, skipped: null });
  });
  it("sibling median across several branches, rounding up, onlyStocked", () => {
    const a = mk({ id: 40, branchId: 72, code: "M", cost: 10, selling: 20 }), b = mk({ id: 41, branchId: 77, code: "M", cost: 10, selling: 30 }), c = mk({ id: 42, branchId: 80, code: "M", cost: 10, selling: 40 });
    const t = mk({ id: 43, branchId: 73, code: "M", cost: 7, selling: null, qty: 0 });
    expect(planPrices([t], [a, b, c, t], { ...o, mode: "1" })[0].newPrice).toBe(21); // 7*3 = 21
    expect(planPrices([t], [a, b, c, t], { ...o, onlyStocked: true })).toEqual([]);
  });
  it("applicable excludes below_cost", () => { expect(applicable(planPrices([mk({ id: 50, selling: null, cost: 10, qty: 1 })], [], o)).length).toBe(1); });
  it("no_cost flags zero-cost items without stock only (stocked ones are stocked_zero_cost)", () => {
    expect(issuesOf(mk({ cost: 0, qty: 0 }))).toContain("no_cost");
    expect(issuesOf(mk({ cost: 0, qty: 0 }))).not.toContain("stocked_zero_cost");
    const stocked = issuesOf(mk({ cost: 0, qty: 5 }));
    expect(stocked).toContain("stocked_zero_cost"); expect(stocked).not.toContain("no_cost");
    expect(issuesOf(mk({ cost: 3, qty: 0 }))).not.toContain("no_cost");
  });
});
