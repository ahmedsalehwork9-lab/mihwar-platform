import { describe, expect, it } from "vitest";
import { computeProfitability, invoiceLines, sortAgg, type PInvoice } from "./profitabilityLogic";

const costs: Record<number, number> = { 1: 60, 2: 10 };
const costOf = (id: number): number | null => costs[id] ?? null;
const inv = (o: Partial<PInvoice> & { id: number }): PInvoice => ({ date: "2026-12-10", party_id: 7, customer_name: "عميل", subtotal: 0, status: "posted", items: [], ...o });

describe("invoiceLines", () => {
  it("allocates subtotal across lines by line_total (discount/tax aware)", () => {
    // line totals 100 + 300 (tax-inclusive 1.15 → subtotal 347.83 pre-tax)
    const l = invoiceLines(inv({ id: 1, subtotal: 347.83, items: [{ description: "أ", qty: 1, line_total: 115, product_id: 1 }, { description: "ب", qty: 3, line_total: 345, product_id: 2 }] }), costOf);
    expect(l.map((x) => Math.round(x.sales * 100) / 100)).toEqual([86.96, 260.87]);
    expect(l[0].cost).toBe(60); expect(l[1].cost).toBe(30);
  });
  it("unknown cost is flagged and costed at zero", () => { const l = invoiceLines(inv({ id: 1, subtotal: 100, items: [{ description: "x", qty: 2, line_total: 100, product_id: 99 }, { description: "free", qty: 1, line_total: 0 }] }), costOf); expect(l[0].known).toBe(false); expect(l[0].cost).toBe(0); });
});

describe("computeProfitability", () => {
  const data: PInvoice[] = [
    inv({ id: 1, party_id: 7, customer_name: "أ", subtotal: 200, items: [{ description: "فلتر", qty: 2, line_total: 200, product_id: 1 }] }),
    inv({ id: 2, party_id: 8, customer_name: "ب", subtotal: 100, items: [{ description: "فلتر", qty: 1, line_total: 100, product_id: 1 }, ] }),
    inv({ id: 3, party_id: 7, customer_name: "أ", subtotal: 50, items: [{ description: "زيت", qty: 5, line_total: 50, product_id: 2 }] }),
    inv({ id: 4, status: "draft", subtotal: 999, items: [{ description: "مسودة", qty: 1, line_total: 999, product_id: 1 }] }),
    inv({ id: 5, status: "cancelled", subtotal: 999, items: [{ description: "ملغاة", qty: 1, line_total: 999, product_id: 1 }] }),
  ];
  const r = computeProfitability(data, costOf);
  it("excludes draft/cancelled and totals correctly", () => { expect(r.invoices).toBe(3); expect(r.total.sales).toBe(350); expect(r.total.cost).toBe(60 * 3 + 50); expect(r.total.profit).toBe(120); expect(r.total.pct).toBe(34.3); });
  it("by item merges invoices", () => { const f = r.byItem.find((x) => x.label === "فلتر")!; expect(f.qty).toBe(3); expect(f.sales).toBe(300); expect(f.invoices).toBe(2); expect(f.pct).toBe(40); });
  it("by customer merges by party id", () => { const a = r.byCustomer.find((x) => x.label === "أ")!; expect(a.invoices).toBe(2); expect(a.sales).toBe(250); expect(a.profit).toBe(250 - 120 - 50); });
  it("unknown cost share reported", () => {
    const x = computeProfitability([inv({ id: 1, subtotal: 100, items: [{ description: "?", qty: 1, line_total: 100, product_id: 99 }] }), inv({ id: 2, subtotal: 100, items: [{ description: "ok", qty: 1, line_total: 100, product_id: 1 }] })], costOf);
    expect(x.unknownShare).toBe(50);
  });
  it("walk-in customers group by name; handles null items", () => { const x = computeProfitability([inv({ id: 1, party_id: null, customer_name: "نقدي", subtotal: 10, items: null }), inv({ id: 2, party_id: null, customer_name: "نقدي", subtotal: 10, items: [{ description: "a", qty: 1, line_total: 10, product_id: 2 }] })], costOf); expect(x.byCustomer).toHaveLength(1); expect(x.invoices).toBe(2); });
});

describe("sortAgg", () => {
  const list = computeProfitability([inv({ id: 1, subtotal: 300, items: [{ description: "ب", qty: 1, line_total: 100, product_id: 1 }, { description: "أ", qty: 1, line_total: 200, product_id: 2 }] })], costOf).byItem;
  it("sorts by profit desc and label asc", () => { expect(sortAgg(list, "profit", "desc").map((x) => x.label)).toEqual(["أ", "ب"]); expect(sortAgg(list, "label", "asc")[0].label).toBe("أ"); });
});
