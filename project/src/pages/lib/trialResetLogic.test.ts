import { describe, it, expect } from "vitest";
import { confirmOk, confirmPhrase, normalizeCounts, totalToDelete } from "./trialResetLogic";
describe("trialResetLogic", () => {
  it("confirmation must name the exact org", () => {
    expect(confirmPhrase(10)).toBe("RESET 10");
    expect(confirmOk(10, " RESET 10 ")).toBe(true);
    expect(confirmOk(10, "RESET 1")).toBe(false);
    expect(confirmOk(10, "reset 10")).toBe(false);
    expect(confirmOk(null, "RESET 10")).toBe(false);
  });
  it("totals exclude products and tolerate junk", () => {
    const c = normalizeCounts({ gl_journal_entries: "18", gl_journal_lines: 40, products_with_stock: 2, x: "bad" });
    expect(totalToDelete(c)).toBe(58);
    expect(normalizeCounts(null)).toEqual({});
  });
});
