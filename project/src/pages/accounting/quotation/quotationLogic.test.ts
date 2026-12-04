import { describe, expect, it } from "vitest";
import type { GLQuotation } from "../../lib/accountingDb";
import { EMPTY_FILTERS, effStatus, filterQuotations, quoteNo, summarize } from "./quotationLogic";

const mk = (o: Partial<GLQuotation>): GLQuotation => ({
  id: 1, organization_id: 1, branch_id: 1, quotation_no: 1, quotation_year: 2026, date: "2026-12-01", valid_until: null, party_id: null,
  customer_name: null, items: [], subtotal: 0, discount_amount: 0, tax_rate: 15, tax_amount: 0, tax_inclusive: false, total: 100, notes: null,
  status: "draft", invoice_id: null, ...o,
});
const nm = (q: GLQuotation): string => q.customer_name || "";
const T = "2026-12-04";

describe("quotationLogic", () => {
  it("formats number", () => expect(quoteNo(mk({ quotation_no: 7 }))).toBe("QT-2026-0007"));
  it("expired only for open statuses past validity", () => {
    expect(effStatus(mk({ valid_until: "2026-12-01" }), T)).toBe("expired");
    expect(effStatus(mk({ valid_until: "2026-12-01", status: "accepted" }), T)).toBe("accepted");
    expect(effStatus(mk({ valid_until: "2026-12-10" }), T)).toBe("draft");
    expect(effStatus(mk({ invoice_id: 5, status: "accepted" }), T)).toBe("converted");
  });
  it("filters by text in items, status and amount", () => {
    const rows = [
      mk({ id: 1, quotation_no: 1, customer_name: "شركة النور", total: 500, items: [{ description: "فلتر زيت 8-98", qty: 1, unit_price: 500, line_total: 500 }] }),
      mk({ id: 2, quotation_no: 2, customer_name: "مؤسسة الأمل", total: 50, status: "accepted" }),
    ];
    expect(filterQuotations(rows, nm, { ...EMPTY_FILTERS, text: "فلتر" }, T).map((q) => q.id)).toEqual([1]);
    expect(filterQuotations(rows, nm, { ...EMPTY_FILTERS, status: "accepted" }, T).map((q) => q.id)).toEqual([2]);
    expect(filterQuotations(rows, nm, { ...EMPTY_FILTERS, min: "100" }, T).map((q) => q.id)).toEqual([1]);
    expect(filterQuotations(rows, nm, { ...EMPTY_FILTERS, sort: "total_asc" }, T).map((q) => q.id)).toEqual([2, 1]);
  });
  it("summarizes", () => {
    const s = summarize([mk({ total: 100 }), mk({ id: 2, total: 300, invoice_id: 9, status: "converted" })], T);
    expect(s).toMatchObject({ count: 2, total: 400, open: 100, converted: 300, convertedPct: 75 });
  });
});
