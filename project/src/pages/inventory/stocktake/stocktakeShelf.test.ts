import { describe, it, expect } from "vitest";
import { shelfCompare, sortByShelf, type CountItem } from "./stocktakeLogic";

const it_ = (id: number, name: string, shelf: string | null | undefined): CountItem => ({ id, code: null, name, brand: null, category: null, barcode: null, book: 0, cost: 0, shelf });

describe("shelfCompare", () => {
  it("natural order: A-2 before A-10", () => { expect(shelfCompare("A-2", "A-10")).toBeLessThan(0); expect(shelfCompare("A-10", "A-2")).toBeGreaterThan(0); });
  it("empty shelves go last", () => { expect(shelfCompare("", "Z-9")).toBeGreaterThan(0); expect(shelfCompare(null, "Z-9")).toBeGreaterThan(0); expect(shelfCompare("Z-9", undefined)).toBeLessThan(0); expect(shelfCompare(null, "")).toBe(0); });
  it("case-insensitive", () => { expect(shelfCompare("a-1", "A-1")).toBe(0); });
});
describe("sortByShelf", () => {
  it("orders by shelf then name, unshelved last, without mutating input", () => {
    const input = [it_(1, "ب", null), it_(2, "ت", "B-1"), it_(3, "ث", "A-10"), it_(4, "ج", "A-2"), it_(5, "أ", "A-2")];
    const copy = [...input];
    expect(sortByShelf(input).map((i) => i.id)).toEqual([5, 4, 3, 2, 1]);
    expect(input).toEqual(copy);
  });
});
