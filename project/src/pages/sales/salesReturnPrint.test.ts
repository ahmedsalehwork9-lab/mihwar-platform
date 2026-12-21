import { describe, expect, it, vi } from "vitest";
vi.mock("../lib/supabase", () => ({ supabase: {} }));
import { buildSalesReturnHTML, returnIssueStamp } from "./salesReturnPrint";
import type { GLSalesReturn } from "../lib/accountingDb";
import type { PrintOrg } from "./salesInvoiceApi";

const org: PrintOrg = { name: "الاسم الحالي", tax_number: "399999999999993", commercial_registration: null, phone: null, email: null, country: "SA", address: "x", logo_url: null };
const ret = (o: Partial<GLSalesReturn> = {}): GLSalesReturn => ({ id: 1, organization_id: 1, branch_id: 5, return_no: 4, return_year: 2026, date: "2026-12-10", original_invoice_id: 7, original_invoice_no: 7, original_invoice_year: 2026, party_id: null, customer_name: "عميل", subtotal: 100, tax_amount: 15, total: 115, items: [{ description: "زيت", qty: 1, unit_price: 100, line_total: 100 }] as never, refund_mode: "cash", refund_account_id: 1, notes: "عيب تصنيع", entry_id: 1, status: "posted", created_at: "2026-12-10T10:00:00Z", issued_at: "2026-12-10T10:00:09Z", issue_snapshot: { seller: { name: "الاسم وقت الإصدار", tax_number: "300000000000003", country: "SA" }, buyer: { name: "عميل", tax_number: null } }, ...o });

describe("طباعة المرتجع/الإشعار الدائن", () => {
  it("لقطة البائع + عربي إلزامي + QR بوقت الإصدار المخزَّن", () => {
    const h = buildSalesReturnHTML(ret(), org, "SAR", "en");
    expect(h).toContain("الاسم وقت الإصدار"); expect(h).not.toContain("الاسم الحالي"); expect(h).toContain("إشعار دائن"); expect(h).toContain("data-zatca-qr");
  });
  it("الوقت المخزَّن لا ساعة الجهاز", () => { expect(returnIssueStamp(ret())).toBe("2026-12-10T10:00:09Z"); expect(returnIssueStamp(ret({ issued_at: null }))).toBe("2026-12-10T10:00:00Z"); });
  it("إعادة الطباعة تعطي نفس المستند", () => expect(buildSalesReturnHTML(ret(), org, "SAR", "ar")).toBe(buildSalesReturnHTML(ret(), org, "SAR", "ar")));
  it("خارج السعودية: بلا QR ويحترم اللغة", () => {
    const h = buildSalesReturnHTML(ret({ issue_snapshot: null }), { ...org, country: "EG" }, "EGP", "en");
    expect(h).not.toContain("data-zatca-qr"); expect(h).toContain("Credit Note");
  });
  it("سبب فارغ في مرتجع قديم يظهر شرطة لا فراغًا", () => expect(buildSalesReturnHTML(ret({ notes: null }), org, "SAR", "ar")).toContain("—"));
});

describe("المرتجع — رمز المرحلة الثانية", () => {
  const signed = "AQ5TaWduZWQgUXIgVGVzdA==";
  it("الرمز الموقّع يحلّ محلّ رمز المرحلة الأولى", () => {
    const base = buildSalesReturnHTML(ret(), org, "SAR", "ar"); const h = buildSalesReturnHTML(ret(), org, "SAR", "ar", { qr: signed });
    expect(h).toContain("data-zatca-qr"); expect(h).toContain("<svg"); expect(h).not.toBe(base);
  });
  it("فشل الإصدار في فرع مفعّل: لا يُطبع أي رمز", () => { expect(buildSalesReturnHTML(ret(), org, "SAR", "ar", { failed: true })).not.toContain("data-zatca-qr"); });
  it("بلا معلومة زكاة: السلوك القديم", () => { expect(buildSalesReturnHTML(ret(), org, "SAR", "ar", {})).toBe(buildSalesReturnHTML(ret(), org, "SAR", "ar")); });
});
