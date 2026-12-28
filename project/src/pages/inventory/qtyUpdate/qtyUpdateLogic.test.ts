import { describe, expect, it } from "vitest";
import { parseQty, parseQtyFile, planQtyUpdate, type QtyItem } from "./qtyUpdateLogic";

const items: QtyItem[] = [
  { id: 1, shop_id: 73, code: "A-1", name: "فلتر", qty: 0, cost: 10 },
  { id: 2, shop_id: 73, code: "B-2", name: "زيت", qty: 5, cost: 20 },
  { id: 3, shop_id: 73, code: "C-3", name: "شمعة 1", qty: 1, cost: 5 },
  { id: 4, shop_id: 73, code: "c-3", name: "شمعة 2", qty: 2, cost: 5 },
];
describe("parseQty", () => {
  it("accepts numbers, arabic digits, arabic decimal; rejects negatives/garbage/huge", () => {
    expect(parseQty("12")).toBe(12); expect(parseQty("٣٫٥")).toBe(3.5); expect(parseQty(" 0 ")).toBe(0); expect(parseQty("1.2345")).toBe(1.235);
    for (const bad of ["-1", "abc", "1e3", "", "1.2.3", "2000000000"]) expect(parseQty(bad)).toBeNull();
  });
});
describe("parseQtyFile", () => {
  const f = [["تعليمات"], ["product_code", "product_name", "الكمية الحالية", "quantity"], ["A-1", "x", "0", "7"], ["B-2", "y", "5", ""], ["", "", "", "9"], ["Z", "z", "", "3"]];
  it("finds header (ignores current-quantity column), skips blank quantities and blank codes", () => {
    const r = parseQtyFile(f); expect(r.error).toBeNull(); expect(r.blank).toBe(1);
    expect(r.rows).toEqual([{ line: 3, code: "A-1", qtyRaw: "7" }, { line: 6, code: "Z", qtyRaw: "3" }]);
  });
  it("no header → NO_HEADER; header only → NO_ROWS", () => {
    expect(parseQtyFile([["a", "b"], ["1", "2"]]).error).toBe("NO_HEADER");
    expect(parseQtyFile([["code", "qty"]]).error).toBe("NO_ROWS");
  });
});
describe("planQtyUpdate", () => {
  it("classifies rows and never touches skipped ones", () => {
    const { plan, summary } = planQtyUpdate(items, [
      { line: 2, code: "a-1", qtyRaw: "10" }, { line: 3, code: "B-2", qtyRaw: "5" }, { line: 4, code: "ZZ", qtyRaw: "1" },
      { line: 5, code: "C-3", qtyRaw: "4" }, { line: 6, code: "A-1x", qtyRaw: "-2" },
    ], 2);
    expect(plan.map((p) => p.status)).toEqual(["update", "same", "not_found", "ambiguous", "invalid"]);
    expect(summary).toMatchObject({ update: 1, same: 1, not_found: 1, ambiguous: 1, invalid: 1, dup_file: 0, blank: 2 });
  });
  it("repeated code in the file is skipped for both rows", () => {
    const { plan, summary } = planQtyUpdate(items, [{ line: 2, code: "A-1", qtyRaw: "1" }, { line: 3, code: "a-1", qtyRaw: "2" }]);
    expect(plan.map((p) => p.status)).toEqual(["dup_file", "dup_file"]); expect(summary.update).toBe(0);
  });
  it("value before/after uses cost × quantity over the whole branch", () => {
    const { summary } = planQtyUpdate(items, [{ line: 2, code: "A-1", qtyRaw: "10" }, { line: 3, code: "B-2", qtyRaw: "0" }]);
    expect(summary.valueBefore).toBe(5 * 20 + 1 * 5 + 2 * 5); expect(summary.valueAfter).toBe(10 * 10 + 0 + 5 + 10);
  });
});
