import { describe, expect, it, vi } from "vitest";
vi.mock("../lib/supabase", () => ({ supabase: {} }));
import { buildDeliveryNoteHTML, type DeliveryPrintData } from "./deliveryNote";
import { buildInvoiceHTML } from "../sales/salesInvoicePrint";
import { buildPurchaseInvoiceHTML } from "../purchases/print/purchasePrint";
import type { GLSalesInvoice } from "../lib/accountingDb";
import type { PrintOrg } from "../sales/salesInvoiceApi";

// المستندات تتبع لغة الواجهة واتجاهها (لغة المستند الافتراضية = «تتبع الواجهة»)
const org: PrintOrg = { name: "Org", tax_number: "3000", commercial_registration: null, phone: null, email: null, country: "EG", address: "x", logo_url: null };
const dn: DeliveryPrintData = { number: "DN-2026-0001", date: "2026-12-23", invoiceNo: "INV-5", customer: "c", items: [{ code: "A1", description: "x", unit: "u", qty: 1 }] };
const inv = { id: 1, organization_id: 1, branch_id: 5, invoice_no: 7, invoice_year: 2026, date: "2026-12-01", party_id: null, customer_name: "x", payment_type: "cash", paid_amount: 11.5, subtotal: 10, tax_amount: 1.5, total: 11.5, tax_rate: 15, items: [{ description: "a", qty: 1, unit_price: 10, line_total: 10 }], status: "posted" } as unknown as GLSalesInvoice;
const pinv = { invoice_no: 1, invoice_year: 2026, date: "2026-12-01", supplier_name: "s", items: [{ description: "a", qty: 1, unit_cost: 10, line_total: 10 }], subtotal: 10, tax_rate: 15, tax_amount: 1.5, total: 11.5, paid_amount: 0 };
const dirOf = (h: string): string | null => /<html[^>]*\sdir="(rtl|ltr)"/.exec(h)?.[1] ?? null;
const langOf = (h: string): string | null => /<html[^>]*\slang="(ar|en)"/.exec(h)?.[1] ?? null;

describe("اتجاه ولغة المستند يتبعان لغة الواجهة", () => {
  const cases: [string, (l: "ar" | "en") => string][] = [
    ["مذكرة التسليم", (l) => buildDeliveryNoteHTML(dn, org, l)],
    ["فاتورة المبيعات (خارج السعودية)", (l) => buildInvoiceHTML(inv, org, { paymentLabel: "Cash", currency: "SAR", currencyCode: "SAR" }, l)],
    ["فاتورة المشتريات", (l) => buildPurchaseInvoiceHTML(pinv, org, { paymentLabel: "Cash", currency: "SAR" }, l)],
  ];
  for (const [name, build] of cases) {
    it(`${name}: عربي = rtl/ar`, () => { const h = build("ar"); expect(dirOf(h)).toBe("rtl"); expect(langOf(h)).toBe("ar"); });
    it(`${name}: إنجليزي = ltr/en`, () => { const h = build("en"); expect(dirOf(h)).toBe("ltr"); expect(langOf(h)).toBe("en"); });
  }
  it("الفاتورة السعودية: واجهة إنجليزية = ثنائية ومن اليمين (العربية حاضرة)", () => {
    const h = buildInvoiceHTML(inv, { ...org, country: "SA" }, { paymentLabel: "Cash", currency: "SAR", currencyCode: "SAR" }, "en");
    expect(dirOf(h)).toBe("rtl"); expect(h).toContain("فاتورة ضريبية"); expect(h).toContain("Tax Invoice");
  });
});
