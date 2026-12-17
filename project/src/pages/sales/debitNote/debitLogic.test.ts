import { describe, expect, it } from "vitest";
import { computeDebit, debitLabel, lineAmount, validateDebit, type DebitDraft } from "./debitLogic";

const ok: DebitDraft = { invoiceId: 7, invoiceDate: "2026-12-01", date: "2026-12-10", reason: "تصحيح سعر", lines: [{ key: "a", description: "رسوم", qty: 2, unit_price: 50 }], mode: "credit", cashAccount: "", revenueAccount: 300, hasReceivable: true };
const codes = (d: DebitDraft) => validateDebit(d).map((x) => x.code);

describe("debitLogic", () => {
  it("الحساب: 100 + 15% = 115", () => expect(computeDebit(ok.lines, 15)).toEqual({ subtotal: 100, tax: 15, total: 115 }));
  it("تقريب لرقمين", () => { expect(lineAmount({ qty: 3, unit_price: 0.335 })).toBe(1.01); expect(computeDebit([{ key: "x", description: "a", qty: 1, unit_price: 33.33 }], 15).total).toBe(38.33); });
  it("ضريبة صفر", () => expect(computeDebit(ok.lines, 0)).toEqual({ subtotal: 100, tax: 0, total: 100 }));
  it("الترقيم", () => expect(debitLabel(7, 2026)).toBe("DN-2026-0007"));
  it("صالح", () => expect(codes(ok)).toEqual([]));
  it("السبب إلزامي", () => expect(codes({ ...ok, reason: " " })).toEqual(["reason"]));
  it("التاريخ قبل الفاتورة", () => expect(codes({ ...ok, date: "2026-11-30" })).toEqual(["date_before"]));
  it("بند ناقص أو سعر صفر", () => { expect(codes({ ...ok, lines: [] })).toEqual(["lines"]); expect(codes({ ...ok, lines: [{ key: "a", description: "x", qty: 1, unit_price: 0 }] })).toEqual(["line_bad"]); });
  it("الدفع: نقدي يحتاج خزنة، وآجل يحتاج حساب ذمم", () => {
    expect(codes({ ...ok, mode: "cash" })).toEqual(["cash"]);
    expect(codes({ ...ok, hasReceivable: false })).toEqual(["receivable"]);
    expect(codes({ ...ok, mode: "cash", cashAccount: 111, hasReceivable: false })).toEqual([]);
  });
  it("فاتورة وإيراد", () => expect(codes({ ...ok, invoiceId: "", revenueAccount: "" })).toEqual(["invoice", "revenue"]));
});
