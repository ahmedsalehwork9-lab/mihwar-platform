import { describe, it, expect } from "vitest";
import { confirmOk, confirmPhrase, hasMixed, normalizeCounts, totalToDelete } from "./trialResetLogic";
describe("trialResetLogic", () => {
  it("confirmation must name the exact org", () => {
    expect(confirmPhrase(10)).toBe("RESET 10");
    expect(confirmOk(10, " RESET 10 ")).toBe(true);
    expect(confirmOk(10, "RESET 1")).toBe(false);
    expect(confirmOk(10, "reset 10")).toBe(false);
    expect(confirmOk(null, "RESET 10")).toBe(false);
  });
  it("branch scope needs org/branch phrase", () => {
    expect(confirmPhrase(10, 92)).toBe("RESET 10/92");
    expect(confirmOk(10, "RESET 10/92", 92)).toBe(true);
    expect(confirmOk(10, "RESET 10", 92)).toBe(false);
    expect(confirmOk(10, "RESET 10/92", null)).toBe(false);
    expect(confirmOk(10, "RESET 10/93", 92)).toBe(false);
  });
  it("mixed-branch warning", () => { expect(hasMixed({ mixed_branch_lines: 2 })).toBe(true); expect(hasMixed({})).toBe(false); });
  it("totals exclude products and tolerate junk", () => {
    const c = normalizeCounts({ gl_journal_entries: "18", gl_journal_lines: 40, products_with_stock: 2, x: "bad" });
    expect(totalToDelete(c)).toBe(58);
    expect(normalizeCounts(null)).toEqual({});
  });
});
