import { describe, it, expect } from "vitest";
import { shiftZHtml } from "./shiftZHtml";
const base = { t: (en: string, ar: string) => (en === "ar" ? ar : ar), dir: "rtl" as const, loc: "ar-EG", shopName: "محور", branchName: "الفرع", cashier: "a@b.c", openedAt: "2026-11-30T10:00:00Z", closedAt: "2026-11-30T12:00:00Z", status: "closed", openingCash: 500, summary: { count: 2, salesTotal: 37.62, cashCollected: 28.5, cardCollected: 9.12, creditTotal: 0, expenses: 0, expected: 528.5 }, expectedCash: 528.5, actualCash: 530 };
describe("shiftZHtml", () => {
  it("A4 + محتوى Z + الفرق", () => {
    const h = shiftZHtml(base);
    expect(h).toContain("size:A4"); expect(h).toContain("تقرير إغلاق وردية (Z)"); expect(h).toContain("528.50"); expect(h).toContain("زيادة"); expect(h).toContain("1.50");
  });
  it("إنجليزي LTR + عجز + هروب HTML", () => {
    const h = shiftZHtml({ ...base, t: (en) => en, dir: "ltr", loc: "en-GB", actualCash: 500, shopName: "<b>x</b>" });
    expect(h).toContain('dir="ltr"'); expect(h).toContain("Shift closing report (Z)"); expect(h).toContain("Short"); expect(h).toContain("&lt;b&gt;");
  });
  it("وردية مفتوحة بلا فعلي", () => {
    const h = shiftZHtml({ ...base, status: "open", actualCash: null, closedAt: null });
    expect(h).toContain("ما زالت مفتوحة");
  });
});
