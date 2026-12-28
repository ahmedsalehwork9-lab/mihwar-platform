import { describe, expect, it } from "vitest";
import { PRICE_TOL_PCT, buildMatch, matchStatus, parseTol, parseReceiptInput, receivedByLine, remainingByLine, type Grn, type InvItem } from "./matchLogic";
import type { POItem } from "./poLogic";

const po: POItem[] = [{ product_id: 1, code: "A", name: "فلتر زيت", qty: 10, cost: 5 }, { product_id: null, code: "B", name: "فلتر هواء", qty: 4, cost: 9 }];
const grn = (id: number, items: { line: number; qty: number }[], status: "posted" | "cancelled" = "posted"): Grn => ({ id, grn_no: id, grn_year: 2026, date: "2026-12-26", status, items, notes: null, cancel_reason: null });
const inv = (o: Partial<InvItem>): InvItem => ({ product_id: null, description: "", qty: 0, unit_cost: 0, ...o });

describe("received / remaining", () => {
  it("sums posted receipts per line and ignores cancelled", () => {
    const g = [grn(1, [{ line: 0, qty: 4 }]), grn(2, [{ line: 0, qty: 3 }, { line: 1, qty: 4 }]), grn(3, [{ line: 0, qty: 9 }], "cancelled")];
    expect([...receivedByLine(g).entries()]).toEqual([[0, 7], [1, 4]]);
    expect(remainingByLine(po, g)).toEqual([3, 0]);
  });
});
describe("buildMatch + matchStatus", () => {
  it("no invoice: statuses follow receiving progress", () => {
    expect(matchStatus(buildMatch(po, [], null), false)).toBe("no_receipts");
    expect(matchStatus(buildMatch(po, [grn(1, [{ line: 0, qty: 5 }])], null), false)).toBe("receiving");
    expect(matchStatus(buildMatch(po, [grn(1, [{ line: 0, qty: 10 }, { line: 1, qty: 4 }])], null), false)).toBe("awaiting_invoice");
  });
  it("perfect three-way match", () => {
    const g = [grn(1, [{ line: 0, qty: 10 }, { line: 1, qty: 4 }])];
    const rows = buildMatch(po, g, [inv({ product_id: 1, description: "x", qty: 10, unit_cost: 5 }), inv({ description: "فلتر هواء", qty: 4, unit_cost: 9 })]);
    expect(rows.every((r) => r.flags.length === 0)).toBe(true); expect(matchStatus(rows, true)).toBe("matched");
  });
  it("invoiced but not received, over received, price variance, extra item", () => {
    const g = [grn(1, [{ line: 0, qty: 6 }])];
    const rows = buildMatch(po, g, [inv({ product_id: 1, qty: 8, unit_cost: 5.5 }), inv({ description: "فلتر هواء", qty: 4, unit_cost: 9 }), inv({ description: "بطارية", qty: 1, unit_cost: 100 })]);
    expect(rows[0].flags).toEqual(expect.arrayContaining(["over_invoiced", "price_var", "short_received"]));
    expect(rows[0].priceVarPct).toBe(10);
    expect(rows[1].flags).toContain("not_received");
    expect(rows[2]).toMatchObject({ line: null, flags: ["not_on_order"], invoiced: 1 });
    expect(matchStatus(rows, true)).toBe("mismatch");
  });
  it("invoiced above the ordered quantity", () => {
    const g = [grn(1, [{ line: 0, qty: 10 }])];
    expect(buildMatch(po, g, [inv({ product_id: 1, qty: 11, unit_cost: 5 })])[0].flags).toContain("over_ordered");
  });
  it("price within tolerance is not flagged; uses line_total when present", () => {
    const g = [grn(1, [{ line: 0, qty: 10 }])];
    const r = buildMatch(po, g, [inv({ product_id: 1, qty: 10, unit_cost: 5.05, line_total: 50.5 })]);
    expect(r[0].invCost).toBe(5.05); expect(r[0].flags).not.toContain("price_var");
  });
  it("same invoice line is not matched twice", () => {
    const dup: POItem[] = [{ product_id: 1, code: "A", name: "فلتر", qty: 2, cost: 5 }, { product_id: 1, code: "A", name: "فلتر", qty: 2, cost: 5 }];
    const rows = buildMatch(dup, [], [inv({ product_id: 1, qty: 2, unit_cost: 5 })]);
    expect(rows[0].invoiced).toBe(2); expect(rows[1].invoiced).toBe(0);
  });
});
describe("parseReceiptInput", () => {
  it("accepts arabic digits, skips blanks, rejects over-remaining / invalid / empty", () => {
    expect(parseReceiptInput({ 0: "٣", 1: "" }, [10, 4])).toEqual({ lines: [{ line: 0, qty: 3 }], error: null });
    expect(parseReceiptInput({ 0: "11" }, [10, 4]).error).toBe("exceeds");
    expect(parseReceiptInput({ 0: "-1" }, [10, 4]).error).toBe("invalid");
    expect(parseReceiptInput({ 0: "abc" }, [10, 4]).error).toBe("invalid");
    expect(parseReceiptInput({ 0: "", 1: " " }, [10, 4]).error).toBe("empty");
  });
  it("parseTol clamps and falls back to the default", () => {
    expect(parseTol("3.5")).toBe(3.5); expect(parseTol("0")).toBe(0); expect(parseTol("999")).toBe(50);
    expect(parseTol("-1")).toBe(PRICE_TOL_PCT); expect(parseTol("abc")).toBe(PRICE_TOL_PCT); expect(parseTol(null)).toBe(PRICE_TOL_PCT); expect(parseTol("2,5")).toBe(2.5);
  });
});
