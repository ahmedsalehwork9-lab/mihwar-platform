import { describe, expect, it } from "vitest";
import { ageDays, agingOf, filterByBranch, invoicedNotDelivered, issuesWithoutInvoice, monthBounds, receivedNotInvoiced, summarize, type SalesInv } from "./preCloseLogic";
import type { PurchaseOrder } from "../../purchases/orders/poLogic";
import type { GrnRec } from "../../purchases/receipts/receiptsLogic";

const po = (o: Partial<PurchaseOrder>): PurchaseOrder => ({ id: 1, organization_id: 1, branch_id: 73, po_no: 1, po_year: 2026, date: "2026-11-01", expected_date: null, party_id: 1, supplier_name: "مورد", items: [{ product_id: 5, code: "A", name: "صنف", qty: 10, cost: 20 }], subtotal: 0, discount_amount: 0, tax_rate: 0, tax_amount: 0, total: 0, notes: null, status: "sent", purchase_invoice_id: null, ...o });
const grn = (o: Partial<GrnRec>): GrnRec => ({ id: 1, po_id: 1, grn_no: 1, grn_year: 2026, date: "2026-11-10", status: "posted", items: [{ line: 0, qty: 4 }], notes: null, cancel_reason: null, ...o } as GrnRec);
const inv = (o: Partial<SalesInv>): SalesInv => ({ id: 1, invoice_no: 7, invoice_year: 2026, date: "2026-12-01", customer_name: "عميل", branch_id: 73, total: 115, source: "sales_entry", items: [{ product_id: 5, qty: 3 }], ...o });

describe("تقرير ما قبل الإقفال", () => {
  it("العمر والشرائح", () => {
    expect(ageDays("2026-11-30", "2026-12-31")).toBe(31); expect(ageDays("2026-12-31", "2026-12-01")).toBe(0);
    expect(agingOf(30)).toBe("d0_30"); expect(agingOf(31)).toBe("d31_60"); expect(agingOf(61)).toBe("d60p");
  });
  it("مستلم بلا فاتورة: يستبعد الملغى والمربوط بفاتورة والأمر الملغى والمستقبلي", () => {
    const pos = [po({ id: 1 }), po({ id: 2, purchase_invoice_id: 9 }), po({ id: 3, status: "cancelled" })];
    const r = receivedNotInvoiced([grn({ id: 1, po_id: 1 }), grn({ id: 2, po_id: 2 }), grn({ id: 3, po_id: 3 }), grn({ id: 4, po_id: 1, status: "cancelled" }), grn({ id: 5, po_id: 1, date: "2027-01-05" }), grn({ id: 6, po_id: 99 })], pos, "2026-12-31");
    expect(r.map((x) => x.key)).toEqual(["grn-1"]);
    expect(r[0].qty).toBe(4); expect(r[0].value).toBe(80); expect(r[0].age).toBe(51); expect(r[0].aging).toBe("d31_60"); expect(r[0].label).toBe("GRN-2026-0001");
  });
  it("فواتير غير مسلَّمة: لا شيء/جزئي فقط، وPOS مستبعد، والمذكرة الملغاة لا تُحتسب", () => {
    const invs = [inv({ id: 1 }), inv({ id: 2 }), inv({ id: 3 }), inv({ id: 4, source: "pos" }), inv({ id: 5, items: [{ description: "خدمة", qty: 1 }] as never }), inv({ id: 6, date: "2027-01-02" })];
    const notes = [
      { invoice_id: 2, status: "delivered" as const, items: [{ product_id: 5, qty: 3 }] }, // كاملة
      { invoice_id: 3, status: "delivered" as const, items: [{ product_id: 5, qty: 1 }] }, // جزئية
      { invoice_id: 1, status: "cancelled" as const, items: [{ product_id: 5, qty: 3 }] }, // ملغاة
    ];
    const r = invoicedNotDelivered(invs, notes, "2026-12-31");
    expect(r.map((x) => [x.key, x.state, x.remaining])).toEqual([["inv-1", "none", 3], ["inv-3", "partial", 2]]);
    expect(r[0].label).toBe("INV-2026-0007");
  });
  it("إخراج بضاعة: فعّال ضمن الفترة فقط", () => {
    const g = issuesWithoutInvoice([
      { id: 1, issue_no: 1, issue_year: 2026, branch_id: 73, date: "2026-12-05", reason: "sample", recipient: "ز", status: "posted", total_cost: 50.456 },
      { id: 2, issue_no: 2, issue_year: 2026, branch_id: 73, date: "2026-12-06", reason: "sample", recipient: "", status: "cancelled", total_cost: 9 },
      { id: 3, issue_no: 3, issue_year: 2026, branch_id: 73, date: "2026-11-30", reason: "sample", recipient: "", status: "posted", total_cost: 9 },
    ], "2026-12-01", "2026-12-31");
    expect(g.length).toBe(1); expect(g[0].total).toBe(50.46); expect(g[0].label).toBe("GI-2026-0001");
  });
  it("الملخص والتصفية بالفرع وحدود الشهر", () => {
    const r = receivedNotInvoiced([grn({})], [po({})], "2026-12-31"); const u = invoicedNotDelivered([inv({})], [], "2026-12-31");
    const s = summarize(r, u, []); expect(s.clean).toBe(false); expect(s.received.value).toBe(80); expect(s.undelivered.remaining).toBe(3);
    expect(summarize([], [], []).clean).toBe(true);
    expect(filterByBranch(r, 72)).toEqual([]); expect(filterByBranch(r, 73).length).toBe(1); expect(filterByBranch(r, null).length).toBe(1);
    expect(monthBounds("2028-02")).toEqual({ from: "2028-02-01", to: "2028-02-29" });
  });
});
