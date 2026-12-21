import { describe, expect, it, vi } from "vitest";
vi.mock("../../lib/supabase", () => ({ supabase: {} }));
import { buildDebitNoteHTML, debitIssueStamp } from "./debitNotePrint";
import type { DebitNote } from "./debitApi";
import type { PrintOrg } from "../salesInvoiceApi";

const org: PrintOrg = { name: "الاسم الحالي", tax_number: "399999999999993", commercial_registration: null, phone: null, email: null, country: "SA", address: "x", logo_url: null };
const note = (o: Partial<DebitNote> = {}): DebitNote => ({ id: 1, organization_id: 1, branch_id: 5, debit_no: 3, debit_year: 2026, date: "2026-12-10", original_invoice_id: 7, original_invoice_no: 7, original_invoice_year: 2026, party_id: 9, customer_name: "شركة", subtotal: 100, tax_amount: 15, total: 115, items: [{ description: "رسوم", qty: 2, unit_price: 50, line_total: 100 }], reason: "تصحيح سعر", mode: "credit", entry_id: 1, status: "posted", created_at: "2026-12-10T10:00:00Z", issued_at: "2026-12-10T10:00:05Z", issue_snapshot: { seller: { name: "الاسم وقت الإصدار", tax_number: "300000000000003", country: "SA" }, buyer: { name: "شركة", tax_number: "311111111111113", address: "جدة" } }, ...o });

describe("debitNotePrint", () => {
  it("عربي + عنوان إشعار مدين + رقم DN + QR + لقطة البائع، حتى مع lang=en", () => {
    const h = buildDebitNoteHTML(note(), org, "SAR", "en");
    expect(h).toContain("إشعار مدين"); expect(h).toContain("DN-2026-0003"); expect(h).toContain("data-zatca-qr");
    expect(h).toContain("الاسم وقت الإصدار"); expect(h).not.toContain("الاسم الحالي"); expect(h).toContain("311111111111113"); expect(h).toContain("الفاتورة الأصلية");
  });
  it("خارج السعودية: إنجليزي وبلا QR", () => {
    const h = buildDebitNoteHTML(note({ issue_snapshot: null }), { ...org, country: "EG" }, "EGP", "en");
    expect(h).toContain("Debit Note"); expect(h).not.toContain("data-zatca-qr");
  });
  it("وقت QR من issued_at", () => { expect(debitIssueStamp(note())).toBe("2026-12-10T10:00:05Z"); expect(debitIssueStamp(note({ issued_at: null }))).toBe("2026-12-10T10:00:00Z"); });
});

describe("إشعار المدين — رمز المرحلة الثانية", () => {
  const signed = "AQ5TaWduZWQgUXIgVGVzdA==";
  it("الرمز الموقّع يحلّ محلّ رمز المرحلة الأولى", () => {
    const base = buildDebitNoteHTML(note(), org, "SAR", "ar"); const h = buildDebitNoteHTML(note(), org, "SAR", "ar", { qr: signed });
    expect(h).toContain("data-zatca-qr"); expect(h).toContain("<svg"); expect(h).not.toBe(base);
  });
  it("فشل الإصدار في فرع مفعّل: لا يُطبع أي رمز", () => { expect(buildDebitNoteHTML(note(), org, "SAR", "ar", { failed: true })).not.toContain("data-zatca-qr"); });
});
