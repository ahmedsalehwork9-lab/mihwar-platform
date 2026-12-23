import { describe, expect, it } from "vitest";
import { DEFAULT_PREFS } from "../branchSettings/printPrefs";
import { buildQuotationFormHTML, lineBreakdown } from "./quotationForm";
import type { QFormData } from "./quotationForm";
import type { PrintOrg } from "../sales/salesInvoiceApi";

const org: PrintOrg = { name: "مؤسسة سما السابعة", tax_number: "302173816500003", commercial_registration: "2050206279", phone: "0561902000", email: "info@x.com", address: null, logo_url: null };
const items = [
  { code: "IS-1", description: "مساعد امامي", unit: "حبة", qty: 2, unit_price: 260.87, line_total: 521.74 },
  { code: "IS-2", description: "رمان كفر", unit: "حبة", qty: 2, unit_price: 86.96, line_total: 173.91 },
  { code: "IS-3", description: "جلدة مقص", unit: "حبة", qty: 4, unit_price: 86.96, line_total: 347.83 },
];
const data = (o: Partial<QFormData> = {}): QFormData => ({
  number: "QT-2026-0001", date: "2026-11-16", customer: { name: "شركة الأداء", taxNo: "311630077200003", rep: "أحمد" }, items,
  subtotal: 1043.48, discount: 0, taxRate: 15, tax: 156.52, total: 1200, banks: [], salesman: { name: "عبدالهادي" }, ...o,
});

describe("quotationForm", () => {
  it("line totals add up to the grand total to the halala", () => {
    const l = lineBreakdown(items, 15, false, 0, 1200);
    expect(Math.round(l.reduce((s, x) => s + x.total, 0) * 100) / 100).toBe(1200);
    expect(l[0].vat).toBe(78.26);
  });
  it("tax-inclusive and discount keep sum equal", () => {
    const inc = [{ description: "a", qty: 2, unit_price: 115, line_total: 230 }, { description: "b", qty: 1, unit_price: 100, line_total: 100 }];
    const l = lineBreakdown(inc, 15, true, 30, 300);
    expect(Math.round(l.reduce((s, x) => s + x.total, 0) * 100) / 100).toBe(300);
  });
  it("renders banks, salesman, customer and escapes html", () => {
    const html = buildQuotationFormHTML(data({
      customer: { name: "<b>x</b>" },
      banks: [{ id: 1, organization_id: 1, bank_name: "بنك الرياض", bank_name_en: null, account_holder: "مؤسسة سما", account_number: "3473984679940", iban: "SA5720000003473984679940", sort_order: 0, show_on_docs: true, is_active: true },
        { id: 2, organization_id: 1, bank_name: "مخفي", bank_name_en: null, account_holder: null, account_number: "1", iban: null, sort_order: 1, show_on_docs: false, is_active: true }],
    }), org, "ar", DEFAULT_PREFS);
    expect(html).toContain("بنك الرياض");
    expect(html).toContain("SA57 2000 0003 4739 8467 9940");
    expect(html).not.toContain("مخفي");
    expect(html).toContain("عبدالهادي");
    expect(html).toContain("موافقة العميل");
    expect(html).not.toContain("<b>x</b>");
    expect(html).toContain("&lt;b&gt;x&lt;/b&gt;");
  });

  it("الترويسة: بيانات الشركة أولًا ثم الشعار (عربي: بيانات يمين/شعار يسار، إنجليزي: العكس)", () => {
    const o = { ...org, logo_url: "https://example.com/l.png" } as PrintOrg;
    for (const ui of ["ar", "en"] as const) {
      const html = buildQuotationFormHTML(data(), o, ui, { ...DEFAULT_PREFS, showLogo: true } as never);
      expect(html.indexOf("data-print-company")).toBeGreaterThan(-1);
      expect(html.indexOf("data-print-company")).toBeLessThan(html.indexOf("data-print-logo"));
    }
  });
});
