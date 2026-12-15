import { describe, expect, it } from "vitest";
import { checkLimit, parseLimit } from "./creditLimitLogic";

describe("parseLimit", () => {
  it("empty, zero and negative mean no limit", () => { expect(parseLimit("")).toBeNull(); expect(parseLimit(null)).toBeNull(); expect(parseLimit(0)).toBeNull(); expect(parseLimit("-5")).toBeNull(); expect(parseLimit("abc")).toBeNull(); });
  it("parses numbers and thousands separators", () => { expect(parseLimit("5000")).toBe(5000); expect(parseLimit("12,500.456")).toBe(12500.46); });
});
describe("checkLimit", () => {
  it("no limit", () => { expect(checkLimit(null, 1e6, 500).status).toBe("none"); expect(checkLimit(0, 100).status).toBe("none"); });
  it("ok / near / exceeded", () => {
    expect(checkLimit(10000, 3000, 2000).status).toBe("ok");
    expect(checkLimit(10000, 7000, 1000).status).toBe("near");
    const x = checkLimit(10000, 9000, 2500); expect(x.status).toBe("exceeded"); expect(x.over).toBe(1500); expect(x.exposure).toBe(11500); expect(x.remaining).toBe(0);
  });
  it("exactly at the limit is not exceeded", () => { const x = checkLimit(10000, 8000, 2000); expect(x.status).toBe("near"); expect(x.over).toBe(0); expect(x.usedPct).toBe(100); });
  it("credit balance (customer overpaid) lowers exposure; negative new credit ignored", () => { expect(checkLimit(1000, -500, 1200).status).toBe("ok"); expect(checkLimit(1000, 900, -50).exposure).toBe(900); });
});
