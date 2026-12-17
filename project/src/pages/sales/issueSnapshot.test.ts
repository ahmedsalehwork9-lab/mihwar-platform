import { describe, expect, it, vi } from "vitest";
vi.mock("../lib/supabase", () => ({ supabase: {} }));
import { buyerForPrint, hasSnapshot, orgForPrint, type IssueSnapshot } from "./issueSnapshot";
import { buildInvoiceHTML, invoiceTimestamp } from "./salesInvoicePrint";
import type { GLSalesInvoice } from "../lib/accountingDb";
import type { PrintOrg } from "./salesInvoiceApi";

const live: PrintOrg = { name: "الاسم الجديد", tax_number: "399999999999993", commercial_registration: "NEW", phone: "0", email: null, country: "SA", address: "عنوان جديد", logo_url: null };
const snap: IssueSnapshot = { v: 1, seller: { name: "الاسم وقت الإصدار", tax_number: "300000000000003", country: "SA", commercial_registration: "OLD", phone: "0500", email: null, address: "عنوان قديم" }, buyer: { name: "عميل", tax_number: null, address: null, city: "جدة" } };
const inv = (o: Partial<GLSalesInvoice> = {}): GLSalesInvoice => ({ id: 1, organization_id: 1, branch_id: 5, invoice_no: 7, invoice_year: 2026, date: "2026-12-01", party_id: 9, customer_name: "عميل", payment_type: "cash", paid_amount: 115, subtotal: 100, tax_rate: 15, tax_amount: 15, tax_inclusive: false, total: 115, items: [{ description: "صنف", qty: 1, unit_price: 100, line_total: 100 }], notes: null, status: "posted", created_at: "2026-12-01T10:15:30.000Z", ...o } as unknown as GLSalesInvoice);
const ex = { paymentLabel: "نقدي", currency: "ر.س", currencyCode: "SAR", customerTax: "311111111111113" };

describe("issue snapshot", () => {
  it("hasSnapshot", () => { expect(hasSnapshot(snap)).toBe(true); expect(hasSnapshot(null)).toBe(false); expect(hasSnapshot({})).toBe(false); });
  it("orgForPrint: اللقطة تغلب الحالي، والشعار من الحالي", () => {
    const o = orgForPrint({ ...live, logo_url: "L" }, snap); expect(o.name).toBe("الاسم وقت الإصدار"); expect(o.tax_number).toBe("300000000000003"); expect(o.logo_url).toBe("L");
  });
  it("بلا لقطة: الحالي كما هو", () => { expect(orgForPrint(live, null)).toBe(live); expect(buyerForPrint(null, { tax: "1", address: "a" })).toEqual({ tax: "1", address: "a" }); });
  it("buyerForPrint: يُهمل الرقم الضريبي الحالي عند وجود لقطة", () => { expect(buyerForPrint(snap, { tax: "311111111111113" })).toEqual({ tax: null, address: "جدة" }); });
  it("invoiceTimestamp يفضّل issued_at", () => { expect(invoiceTimestamp({ date: "2026-12-01", created_at: "2026-12-01T10:15:30Z", issued_at: "2026-12-01T09:00:00Z" })).toBe("2026-12-01T09:00:00Z"); });
  it("إعادة الطباعة بلقطة: البائع القديم والعنوان القديم، والمشتري بلا رقم ضريبي ⇒ مبسطة", () => {
    const h = buildInvoiceHTML(inv({ issue_snapshot: snap }), live, ex, "ar");
    expect(h).toContain("الاسم وقت الإصدار"); expect(h).not.toContain("الاسم الجديد"); expect(h).not.toContain("311111111111113");
  });
  it("بلا لقطة (مستند قديم): يطبع من الحالي كما كان", () => {
    const h = buildInvoiceHTML(inv(), live, ex, "ar"); expect(h).toContain("الاسم الجديد"); expect(h).toContain("311111111111113");
  });
});
