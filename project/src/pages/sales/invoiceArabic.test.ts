import { describe, expect, it, vi } from "vitest";
vi.mock("../lib/supabase", () => ({ supabase: {} }));
import { buildInvoiceHTML } from "./salesInvoicePrint";
import type { GLSalesInvoice } from "../lib/accountingDb";
import type { PrintOrg } from "./salesInvoiceApi";

const org: PrintOrg = { name: "منشأة", tax_number: "300000000000003", commercial_registration: null, phone: null, email: null, country: "SA", address: "الرياض", logo_url: null };
const inv = { id: 1, organization_id: 1, branch_id: 5, invoice_no: 7, invoice_year: 2026, date: "2026-12-01", party_id: null, customer_name: "x", payment_type: "cash", paid_amount: 11.5, subtotal: 10, tax_amount: 1.5, total: 11.5, tax_rate: 15, items: [{ description: "Oil", qty: 1, unit_price: 10, line_total: 10 }], status: "posted", created_at: "2026-12-01T10:15:30Z" } as unknown as GLSalesInvoice;
const ex = { paymentLabel: "Cash", currency: "SAR", currencyCode: "SAR" };

describe("الفاتورة بالعربية إلزامًا للمنشأة السعودية", () => {
  for (const lang of ["ar", "en"] as const) {
    it(`SA + lang=${lang}: العنوان العربي موجود`, () => {
      const h = buildInvoiceHTML(inv, org, ex, lang);
      expect(h).toContain("فاتورة ضريبية");
      expect(h).toContain("رقم الفاتورة");
    });
  }
  it("منشأة خارج السعودية تتبع اللغة المطلوبة (إنجليزي)", () => {
    const h = buildInvoiceHTML(inv, { ...org, country: "EG" }, ex, "en");
    expect(h).toContain("Invoice No"); expect(h).not.toContain("رقم الفاتورة");
  });
});
