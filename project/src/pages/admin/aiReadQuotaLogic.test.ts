import { describe, expect, it } from "vitest";
import { parseQuota, quotaLeft, quotaPct, quotaState } from "./aiReadQuotaLogic";

describe("aiReadQuotaLogic", () => {
  it("الحالات", () => {
    expect(quotaState({ ai_read_quota: 0, ai_read_used: 0 })).toBe("closed");
    expect(quotaState({ ai_read_quota: 200, ai_read_used: 10 })).toBe("ok");
    expect(quotaState({ ai_read_quota: 200, ai_read_used: 160 })).toBe("warn");
    expect(quotaState({ ai_read_quota: 200, ai_read_used: 200 })).toBe("full");
  });
  it("المتبقي والنسبة", () => {
    expect(quotaLeft({ ai_read_quota: 200, ai_read_used: 150 })).toBe(50); expect(quotaLeft({ ai_read_quota: 5, ai_read_used: 9 })).toBe(0);
    expect(quotaPct({ ai_read_quota: 200, ai_read_used: 50 })).toBe(25); expect(quotaPct({ ai_read_quota: 0, ai_read_used: 3 })).toBe(0); expect(quotaPct({ ai_read_quota: 4, ai_read_used: 9 })).toBe(100);
  });
  it("parseQuota", () => {
    expect(parseQuota("200")).toBe(200); expect(parseQuota(" ٢٠٠ ")).toBe(200); expect(parseQuota("0")).toBe(0);
    expect(parseQuota("")).toBeNull(); expect(parseQuota("-5")).toBeNull(); expect(parseQuota("1.5")).toBeNull(); expect(parseQuota("abc")).toBeNull(); expect(parseQuota("1234567")).toBeNull();
  });
});
