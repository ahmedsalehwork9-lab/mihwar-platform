import { describe, expect, it } from "vitest";
import { numbersIn, parseInvoiceText } from "./freeParse";

describe("numbersIn", () => {
  it("أرقام عربية وفواصل ونسب", () => { expect(numbersIn("الإجمالي ٢٬١٨٥٫٥٠")).toEqual([2185.5]); expect(numbersIn("ضريبة 15% 285.00")).toEqual([285]); expect(numbersIn("1,900.00")).toEqual([1900]); });
});
describe("parseInvoiceText", () => {
  const T = `شركة الشبكة للتقنية
فاتورة ضريبية
رقم الفاتورة: INV-2026-77
التاريخ: 2026-12-03
الإجمالي قبل الضريبة 1,900.00
ضريبة القيمة المضافة 15% 285.00
الإجمالي شامل الضريبة 2,185.00`;
  it("يستخرج الحقول ويطابق المورد", () => {
    const r = parseInvoiceText(T, ["الشبكة للتقنية", "غيره"]); expect(r.ok).toBe(true);
    if (r.ok) { expect(r.inv).toMatchObject({ supplier: "الشبكة للتقنية", invoiceNo: "INV-2026-77", date: "2026-12-03", subtotal: 1900, vat: 285, total: 2185, vatRatePct: 15 }); expect(r.warnings).toEqual([]); }
  });
  it("تاريخ dd/mm/yyyy وأرقام عربية", () => {
    const r = parseInvoiceText("Invoice No: 55\n٠٣/١٢/٢٠٢٦\nTotal ١١٥٫٠٠\nSubtotal ١٠٠٫٠٠", []); expect(r.ok).toBe(true);
    if (r.ok) { expect(r.inv.date).toBe("2026-12-03"); expect(r.inv.vat).toBe(15); expect(r.inv.invoiceNo).toBe("55"); }
  });
  it("إجمالي فقط → تحذير بلا ضريبة", () => { const r = parseInvoiceText("Total 230.00", []); expect(r.ok).toBe(true); if (r.ok) { expect(r.warnings).toContain("NO_VAT"); expect(r.inv.subtotal).toBe(230); } });
  it("لا مبالغ → EMPTY", () => { expect(parseInvoiceText("نص بلا أرقام", [])).toEqual({ ok: false, error: "EMPTY" }); });
});
