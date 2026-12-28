import { describe, expect, it } from "vitest";
import { buildReceiptHTML } from "./receiptPrint";
import { receiptLines, toReceiptRow, type GrnRec } from "./receiptsLogic";
import type { PurchaseOrder } from "../orders/poLogic";

const po = { id: 1, organization_id: 1, branch_id: 72, po_no: 5, po_year: 2026, date: "2026-12-01", expected_date: null, party_id: null, supplier_name: "شركة الأمل", items: [{ product_id: 1, code: "BR-1", name: "فحمات", qty: 10, cost: 20 }], subtotal: 0, discount_amount: 0, tax_rate: 0, tax_amount: 0, total: 0, notes: null, status: "sent", purchase_invoice_id: null } as PurchaseOrder;
const g: GrnRec = { id: 1, po_id: 1, grn_no: 3, grn_year: 2026, date: "2026-12-05", status: "posted", items: [{ line: 0, qty: 4 }], notes: "وصلت صباحًا", cancel_reason: null };
const org = { name: "محور", legal_name: null, tax_number: null, country: "SA" } as unknown as Parameters<typeof buildReceiptHTML>[2];

describe("buildReceiptHTML", () => {
  const row = toReceiptRow(g, po);
  const html = buildReceiptHTML(row, receiptLines(g, po, [g]), org, "SAR", "ar");
  it("يعرض رقم السند وأمر الشراء والمورد والصنف والتراكمي", () => {
    for (const s of ["GRN-2026-0003", "PO-2026-0005", "شركة الأمل", "فحمات", "مطلوب 10، مستلَم حتى الآن 4، متبقٍ 6", "وصلت صباحًا"]) expect(html).toContain(s);
  });
  it("العنوان وتسمية الإجمالي بلا ضريبة", () => { expect(html).toContain("سند استلام بضاعة"); expect(html).toContain("تكلفة الأمر"); expect(html).not.toContain("سعر البيع"); });
  it("النسخة الإنجليزية والملغى", () => {
    const c = { ...g, status: "cancelled" as const, cancel_reason: "خطأ" };
    const h = buildReceiptHTML(toReceiptRow(c, po), receiptLines(c, po, [c]), org, "SAR", "en");
    expect(h).toContain("Goods Receipt Note"); expect(h).toContain("خطأ");
  });
});
