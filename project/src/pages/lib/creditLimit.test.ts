import { describe, expect, it, vi } from "vitest";
vi.mock("./supabase", () => ({ supabase: {} }));
import { creditCheck, creditMessage, friendlyCreditError, friendlyLimitSetError, parseLimitInput } from "./creditLimit";

describe("سقف البيع الآجل — الفحص المبكر", () => {
  it("بلا سقف أو آجل صفر أو ضمن السقف ⇒ مسموح", () => {
    expect(creditCheck(5000, null)).toEqual({ ok: true }); expect(creditCheck(0, 100)).toEqual({ ok: true });
    expect(creditCheck(100, 100)).toEqual({ ok: true }); expect(creditCheck(99.999, 100)).toEqual({ ok: true });
  });
  it("تجاوز ولو بهللة ⇒ مرفوض مع الزيادة", () => {
    expect(creditCheck(100.01, 100)).toEqual({ ok: false, credit: 100.01, limit: 100, excess: 0.01 });
    expect(creditCheck(3000, 2000)).toMatchObject({ ok: false, excess: 1000 });
  });
  it("الرسالة عربي/إنجليزي بالأرقام", () => {
    const c = { credit: 3000, limit: 2000, excess: 1000 };
    expect(creditMessage(c, true)).toContain("3,000.00"); expect(creditMessage(c, true)).toContain("سقف"); expect(creditMessage(c, false)).toContain("over by 1,000.00");
  });
  it("خطأ الخادم يتحول لرسالة مفهومة، وغيره null", () => {
    expect(friendlyCreditError("credit limit exceeded (credit 2000.01, limit 2000.00) — تجاوز", true)).toContain("2,000.01");
    expect(friendlyCreditError("something else", true)).toBeNull();
  });
  it("أخطاء تغيير السقف", () => {
    expect(friendlyLimitSetError("Could not find the function public.gl_set_credit_limit", true)).toContain("ترقية");
    expect(friendlyLimitSetError("only an administrator or the organization owner", false)).toContain("owner"); expect(friendlyLimitSetError("x", true)).toBe("x");
  });
  it("قراءة الإدخال: فارغ=بلا سقف، أرقام هندية، فواصل، سالب/نص غير صالح", () => {
    expect(parseLimitInput("")).toBeNull(); expect(parseLimitInput(" 2,500 ")).toBe(2500); expect(parseLimitInput("١٢٠٠٫٥".replace("٫", "."))).toBe(1200.5);
    expect(parseLimitInput("-1")).toBe("invalid"); expect(parseLimitInput("abc")).toBe("invalid"); expect(parseLimitInput("0")).toBe(0);
  });
});
