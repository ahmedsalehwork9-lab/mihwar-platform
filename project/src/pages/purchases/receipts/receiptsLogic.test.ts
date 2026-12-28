import { describe, expect, it } from "vitest";
import { matchPending, matchReceipt, pendingPOs, receiptLines, receiptTotals, toReceiptRow, type GrnRec } from "./receiptsLogic";
import type { PurchaseOrder } from "../orders/poLogic";

const po = (o: Partial<PurchaseOrder> = {}): PurchaseOrder => ({
  id: 1, organization_id: 1, branch_id: 72, po_no: 5, po_year: 2026, date: "2026-12-01", expected_date: "2026-12-10", party_id: null, supplier_name: "شركة الأمل",
  items: [{ product_id: 1, code: "BR-1", name: "فحمات", qty: 10, cost: 20 }, { product_id: 2, code: "OL-2", name: "زيت", qty: 4, cost: 50 }],
  subtotal: 0, discount_amount: 0, tax_rate: 0, tax_amount: 0, total: 0, notes: null, status: "sent", purchase_invoice_id: null, ...o,
});
const grn = (o: Partial<GrnRec> = {}): GrnRec => ({ id: 1, po_id: 1, grn_no: 1, grn_year: 2026, date: "2026-12-05", status: "posted", items: [{ line: 0, qty: 4 }], notes: null, cancel_reason: null, ...o });

describe("toReceiptRow / totals", () => {
  it("يحسب الكمية والقيمة بتكلفة الأمر ويصيغ الأرقام", () => {
    const r = toReceiptRow(grn({ items: [{ line: 0, qty: 4 }, { line: 1, qty: 1 }] }), po());
    expect(r).toMatchObject({ label: "GRN-2026-0001", poLabel: "PO-2026-0005", supplier: "شركة الأمل", qty: 5, value: 130, lines: 2 });
  });
  it("أمر غير موجود لا يكسر الصف", () => { const r = toReceiptRow(grn(), undefined); expect(r.poLabel).toBe("#1"); expect(r.value).toBe(0); });
  it("المجاميع لا تحسب الملغي", () => {
    const rows = [toReceiptRow(grn(), po()), toReceiptRow(grn({ id: 2, grn_no: 2, status: "cancelled" }), po())];
    expect(receiptTotals(rows)).toEqual({ count: 2, cancelled: 1, qty: 4, value: 80 });
  });
});

describe("receiptLines", () => {
  const a = grn({ id: 1, items: [{ line: 0, qty: 4 }] }), b = grn({ id: 2, grn_no: 2, items: [{ line: 0, qty: 3 }] });
  it("التراكمي حتى السند نفسه", () => {
    expect(receiptLines(a, po(), [a, b])[0]).toMatchObject({ qty: 4, ordered: 10, receivedToDate: 4, remaining: 6, value: 80 });
    expect(receiptLines(b, po(), [a, b])[0]).toMatchObject({ qty: 3, receivedToDate: 7, remaining: 3 });
  });
  it("الاستلام الملغي لا يدخل في التراكمي لسند لاحق", () => {
    const c = grn({ id: 1, status: "cancelled", items: [{ line: 0, qty: 4 }] });
    expect(receiptLines(b, po(), [c, b])[0]).toMatchObject({ receivedToDate: 3, remaining: 7 });
  });
  it("لا يخلط أوامر مختلفة", () => {
    const other = grn({ id: 1, po_id: 9, items: [{ line: 0, qty: 9 }] });
    expect(receiptLines(b, po(), [other, b])[0].receivedToDate).toBe(3);
  });
});

describe("pendingPOs", () => {
  it("يعرض المُرسَل الذي بقي منه شيء مع النسبة والتأخير", () => {
    const r = pendingPOs([po()], [grn()], "2026-12-28");
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ ordered: 14, received: 4, remaining: 10, pct: 29, late: true });
  });
  it("لا يعرض المكتمل ولا غير المُرسَل", () => {
    const full = grn({ items: [{ line: 0, qty: 10 }, { line: 1, qty: 4 }] });
    expect(pendingPOs([po()], [full], "2026-12-28")).toHaveLength(0);
    expect(pendingPOs([po({ status: "draft" }), po({ id: 2, status: "received" }), po({ id: 3, status: "cancelled" })], [], "2026-12-28")).toHaveLength(0);
  });
  it("الاستلام الملغي يعيد الكمية للانتظار", () => { expect(pendingPOs([po()], [grn({ status: "cancelled" })], "2026-12-28")[0].remaining).toBe(14); });
  it("لا يتجاوز المستلَم المطلوب في النسبة، ويرتب الأقدم موعدًا أولًا", () => {
    const rows = pendingPOs([po({ id: 2, expected_date: "2026-12-20" }), po({ id: 1, expected_date: "2026-12-05" })], [], "2026-12-01");
    expect(rows.map((x) => x.po.id)).toEqual([1, 2]); expect(rows[0].late).toBe(false);
  });
});

describe("البحث الذكي", () => {
  it("بحث السندات بالرقم والمورد والصنف المستلَم فقط", () => {
    const r = toReceiptRow(grn(), po());
    expect(matchReceipt(r, "GRN-2026-0001")).toBe(true); expect(matchReceipt(r, "الأمل")).toBe(true); expect(matchReceipt(r, "فحمات")).toBe(true);
    expect(matchReceipt(r, "زيت")).toBe(false);
  });
  it("بحث المنتظَر بالأمر والمورد والصنف", () => {
    const p = pendingPOs([po()], [], "2026-12-01")[0];
    expect(matchPending(p, "PO-2026-0005")).toBe(true); expect(matchPending(p, "زيت")).toBe(true); expect(matchPending(p, "xyz")).toBe(false);
  });
});
