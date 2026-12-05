import { describe, expect, it } from "vitest";
import { buildLines, extractJson, matchByName, parseReadResult } from "./invoiceReadLogic";

describe("parseReadResult", () => {
  it("يقرأ JSON داخل نص وأسوار", () => {
    const r = parseReadResult("هذا الناتج:\n```json\n{\"supplier\":\"شبكة\",\"invoice_no\":\"A-7\",\"date\":\"2026-12-05\",\"subtotal\":1900,\"vat\":285,\"total\":2185,\"paid\":\"credit\"}\n```");
    expect(r.ok).toBe(true); if (r.ok) { expect(r.inv.total).toBe(2185); expect(r.inv.vatRatePct).toBe(15); expect(r.warnings).toEqual([]); expect(r.inv.paid).toBe("credit"); }
  });
  it("يكمل الناقص ويحذّر من عدم التطابق وغياب التاريخ", () => {
    const r = parseReadResult('{"subtotal":"100","vat":"20","total":"130"}'); expect(r.ok).toBe(true); if (r.ok) expect(r.warnings).toEqual(["TOTAL_MISMATCH", "NO_DATE"]);
    const r2 = parseReadResult('{"total":115,"vat":15}'); if (r2.ok) expect(r2.inv.subtotal).toBe(100);
  });
  it("أرقام عربية وفواصل", () => { const r = parseReadResult('{"total":"١٬٢٣٤","subtotal":"1,234","vat":0}'); expect(r.ok).toBe(true); });
  it("أخطاء", () => { expect(parseReadResult("لا شيء")).toEqual({ ok: false, error: "PARSE" }); expect(parseReadResult("{}")).toEqual({ ok: false, error: "EMPTY" }); expect(extractJson("{bad")).toBeNull(); });
});

describe("matchByName / buildLines", () => {
  const list = [{ id: 1, name: "شركة الشبكة للتقنية" }, { id: 2, name: "مورد آخر" }];
  it("مطابقة بالاحتواء ولا شيء عند الغياب", () => { expect(matchByName("الشبكة", list)?.id).toBe(1); expect(matchByName("غير موجود", list)).toBeNull(); expect(matchByName("", list)).toBeNull(); });
  it("أسطر القيد تتوازن", () => {
    const r = parseReadResult('{"supplier":"الشبكة","invoice_no":"7","date":"2026-12-05","subtotal":1900,"vat":285,"total":2185}'); if (!r.ok) throw new Error("x");
    const ls = buildLines(r.inv, { expense: 11, vat: 12, credit: 13, supplierPartyId: 5 });
    expect(ls.map((l) => [l.debit, l.credit])).toEqual([["1900", ""], ["285", ""], ["", "2185"]]); expect(ls[2].party_id).toBe(5);
  });
  it("بلا ضريبة سطران فقط", () => { const r = parseReadResult('{"subtotal":100,"vat":0,"total":100}'); if (!r.ok) throw new Error("x"); expect(buildLines(r.inv, { expense: "", vat: "", credit: "", supplierPartyId: null })).toHaveLength(2); });
});
