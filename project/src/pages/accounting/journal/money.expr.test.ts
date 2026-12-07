import { describe, expect, it } from "vitest";
import { evalAmount, isAmountExpr } from "./money";
describe("evalAmount", () => {
  it("adds and subtracts", () => { expect(evalAmount("=10+60")).toBe("70.00"); expect(evalAmount("100-30.5")).toBe("69.50"); });
  it("multiplies, divides, parentheses and precedence", () => { expect(evalAmount("=(200+50)*2")).toBe("500.00"); expect(evalAmount("1500/3")).toBe("500.00"); expect(evalAmount("2+3*4")).toBe("14.00"); });
  it("accepts Arabic digits, × ÷ and thousand separators", () => { expect(evalAmount("=١٠+٦٠")).toBe("70.00"); expect(evalAmount("3×4")).toBe("12.00"); expect(evalAmount("9÷3")).toBe("3.00"); expect(evalAmount("1,000+500")).toBe("1500.00"); });
  it("rounds to cents without float drift", () => { expect(evalAmount("0.1+0.2")).toBe("0.30"); expect(evalAmount("10/3")).toBe("3.33"); });
  it("rejects invalid, negative and divide-by-zero", () => { for (const x of ["=", "=10+", "abc", "5/0", "=3-10", "(1+2", "1+2)", "alert(1)"]) expect(evalAmount(x), x).toBeNull(); });
});
describe("isAmountExpr", () => {
  it("detects formulas only", () => { expect(isAmountExpr("=10+60")).toBe(true); expect(isAmountExpr("10+60")).toBe(true); expect(isAmountExpr("250")).toBe(false); expect(isAmountExpr("1,250.50")).toBe(false); expect(isAmountExpr("-5")).toBe(false); });
});
