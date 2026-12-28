import { describe, expect, it } from "vitest";
import { captureHtml, printHTML, printInWindow } from "../print/printCore";
import { cleanEmail, kindLabel, mailtoUrl, pdfFileName, shareBody, shareSubject, waUrl, type ShareInput } from "./shareLogic";

const base: ShareInput = { kind: "quotation", docNo: "QT-2026-0007", party: "شركة النور", orgName: "سماء السابعة", total: 1150, currency: "ر.س", validUntil: "2027-01-15", lang: "ar" };

describe("إرسال المستندات", () => {
  it("نص العرض بالعربية والإنجليزية", () => {
    const a = shareBody(base); expect(a).toContain("السلام عليكم شركة النور"); expect(a).toContain("QT-2026-0007"); expect(a).toContain("1,150.00 ر.س"); expect(a).toContain("صالح حتى 2027-01-15"); expect(a).toContain("مرفق (PDF)");
    const e = shareBody({ ...base, lang: "en", currency: "SAR" }); expect(e).toContain("Hello شركة النور"); expect(e).toContain("SAR 1,150.00"); expect(e).toContain("Valid until 2027-01-15");
  });
  it("الفاتورة والكشف", () => {
    expect(shareBody({ ...base, kind: "invoice", dueDate: "2027-02-01" })).toContain("تاريخ الاستحقاق: 2027-02-01");
    const s = shareBody({ ...base, kind: "statement", docNo: "", balance: 250.5, asOf: "2026-12-28", total: null }); expect(s).toContain("كشف حسابكم"); expect(s).toContain("250.50 ر.س"); expect(s).toContain("حتى 2026-12-28");
    expect(shareSubject({ ...base, kind: "statement" })).toBe("كشف حساب — سماء السابعة"); expect(shareSubject(base)).toBe("عرض سعر QT-2026-0007 — سماء السابعة"); expect(kindLabel("invoice", "en")).toBe("Invoice");
  });
  it("روابط واتساب والإيميل", () => {
    expect(waUrl("0555987654", "مرحبا")).toBe("https://wa.me/966555987654?text=" + encodeURIComponent("مرحبا")); expect(waUrl("", "x")).toBeNull(); expect(waUrl("12", "x")).toBeNull();
    expect(cleanEmail(" a@b.co ")).toBe("a@b.co"); expect(cleanEmail("a@b")).toBeNull(); expect(cleanEmail("a b@c.com")).toBeNull(); expect(cleanEmail(null)).toBeNull();
    expect(mailtoUrl("a@b.co", "موضوع", "نص\nسطر")).toBe(`mailto:${encodeURIComponent("a@b.co")}?subject=${encodeURIComponent("موضوع")}&body=${encodeURIComponent("نص\nسطر")}`);
  });
  it("اسم الملف آمن", () => { expect(pdfFileName({ kind: "invoice", docNo: "INV/2026:7", party: "شركة  النور؟" })).toBe("invoice_INV_2026_7_شركة_النور؟.pdf"); expect(pdfFileName({ kind: "statement", docNo: "", party: "x" })).toBe("statement_x.pdf"); });
  it("captureHtml يلتقط الطباعة دون نافذة، ويُرجَع الوضع بعده", async () => {
    const h = await captureHtml(async () => { await Promise.resolve(); printHTML("<p>doc</p>"); });
    expect(h).toBe("<p>doc</p>");
    const w = await captureHtml(() => { expect(printInWindow("<b>x</b>")).toBe(true); }); expect(w).toBe("<b>x</b>");
    expect(await captureHtml(() => undefined)).toBeNull();
  });
});
