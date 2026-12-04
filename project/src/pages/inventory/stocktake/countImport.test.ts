import { describe, expect, it } from "vitest";
import { applyCountEntries, parseCountRows } from "./countImport";
import type { CountItem } from "./stocktakeLogic";

const it_ = (id: number, code: string, barcode: string | null = null): CountItem => ({ id, code, name: code, brand: null, category: null, barcode, book: 0, cost: 0 });

describe("count import", () => {
  it("finds Arabic and English headers", () => {
    expect(parseCountRows([["الكود", "الكمية"], ["A", "5"]]).ok).toBe(true);
    expect(parseCountRows([["Product", "Counted"], ["A", "5"]]).entries[0]).toMatchObject({ code: "A", qty: 5 });
    expect(parseCountRows([["x", "y"], ["A", "5"]]).ok).toBe(false);
  });
  it("matches by code or barcode, sums repeated rows, reports unknown/invalid/negative", () => {
    const p = parseCountRows([["code", "qty"], ["a1", "2"], ["A1", "3"], ["B2", "-4"], ["ZZ", "1"], ["a1", "x"], ["BAR", "7"]]);
    const r = applyCountEntries(p.entries, [it_(1, "A1"), it_(2, "B2"), it_(3, "C3", "BAR")]);
    expect(r.matched.find((m) => m.id === 1)?.qty).toBe(5);
    expect(r.matched.find((m) => m.id === 2)?.qty).toBe(0);
    expect(r.matched.find((m) => m.id === 3)?.qty).toBe(7);
    expect(r.unknown.map((e) => e.code)).toEqual(["ZZ"]);
    expect(r.invalid).toHaveLength(1); expect(r.negatives).toHaveLength(1); expect(r.merged).toEqual(["A1"]);
  });
});
