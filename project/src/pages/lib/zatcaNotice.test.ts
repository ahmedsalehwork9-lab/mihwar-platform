import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const shown: string[] = [];
vi.mock("../../components/Toaster", () => ({ notify: { success: (m: string) => { shown.push(m); } } }));
vi.mock("../../context/LanguageContext", () => ({ isArNow: () => true }));
import { _resetNoticeForTest, isSentStatus, noteSentCount, noteSentDoc, sentMessage, sweepSentCount } from "./zatcaNotice";

describe("zatcaNotice", () => {
  beforeEach(() => { vi.useFakeTimers(); shown.length = 0; _resetNoticeForTest(); });
  afterEach(() => { vi.useRealTimers(); });
  it("ما يُعدّ مُرسَلًا", () => { expect(isSentStatus("reported")).toBe(true); expect(isSentStatus("cleared")).toBe(true); expect(["signed", "rejected", "error", "", null, undefined].some((x) => isSentStatus(x))).toBe(false); });
  it("نص الرسالة بحسب العدد", () => {
    expect(sentMessage(1, true)).toContain("الفاتورة"); expect(sentMessage(1, true)).toContain("بحمد الله"); expect(sentMessage(2, true)).toContain("فاتورتين");
    expect(sentMessage(5, true)).toContain("5 فواتير"); expect(sentMessage(11, true)).toContain("11 فاتورة"); expect(sentMessage(3, false)).toBe("Alhamdulillah, 3 invoices were sent to ZATCA ✓");
  });
  it("عدّ المُكنِّس: المُبلَّغ مجددًا + المُصدَر الذي أُرسل فقط", () => {
    expect(sweepSentCount({ retried: { reported: 2 }, issued: [{ status: "reported" }, { status: "cleared" }, { status: "signed" }, { status: "rejected" }] })).toBe(4);
    expect(sweepSentCount({ retried: { reported: 0 }, issued: [] })).toBe(0);
  });
  it("إشعار واحد مجمَّع للإرسالات المتقاربة", () => {
    noteSentDoc("gl_sales_invoices", 1); noteSentDoc("gl_sales_invoices", 2); noteSentCount(1);
    expect(shown).toHaveLength(0); vi.advanceTimersByTime(2600);
    expect(shown).toHaveLength(1); expect(shown[0]).toContain("3 فواتير");
  });
  it("المستند نفسه لا يُعدّ مرتين", () => {
    noteSentDoc("gl_sales_invoices", 7); noteSentDoc("gl_sales_invoices", 7); vi.advanceTimersByTime(2600);
    expect(shown).toHaveLength(1); expect(shown[0]).toContain("الفاتورة");
  });
  it("بلا إرسال لا إشعار", () => { noteSentCount(0); vi.advanceTimersByTime(5000); expect(shown).toHaveLength(0); });
});
