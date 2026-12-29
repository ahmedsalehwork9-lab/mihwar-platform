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

import { aiToReadItems, digitsOnly, itemsMatchSubtotal, parseAiItems } from "./invoiceReadLogic";
describe("قراءة الذكاء الاصطناعي: البنود والرقم الضريبي", () => {
  const full = '{"supplier":"سما الألوان","vat_number":"311313861500003","invoice_no":"INV/1","date":"2026-12-26","items":[{"description":"علب","qty":12075,"unit_price":0.68,"discount":0,"taxable":8211},{"description":"كليبس","qty":6,"unit_price":600,"discount":0,"taxable":3600}],"subtotal":11811,"vat":1771.65,"total":13582.65,"paid":"credit","confidence":0.9}';
  it("يقرأ البنود والرقم الضريبي ويتطابق المجموع", () => {
    const r = parseReadResult(full); expect(r.ok).toBe(true);
    if (r.ok) { expect(r.inv.items).toHaveLength(2); expect(r.inv.vatNumber).toBe("311313861500003"); expect(r.warnings).toEqual([]); }
  });
  it("رد ناقص: بلا بنود ولا رقم ضريبي لا يفشل", () => {
    const r = parseReadResult('{"total":115,"vat":15,"date":"2026-01-02"}'); expect(r.ok).toBe(true);
    if (r.ok) { expect(r.inv.items).toBeUndefined(); expect(r.inv.vatNumber).toBeUndefined(); }
  });
  it("أرقام عربية في الرقم الضريبي والمبالغ", () => {
    expect(digitsOnly("٣١١٣١٣٨٦١٥٠٠٠٠٣")).toBe("311313861500003");
    const r = parseReadResult('{"vat_number":"٣١١٣١٣٨٦١٥٠٠٠٠٣","items":[{"description":"أ","qty":"٢","unit_price":"٥٠٫٥","taxable":"١٠١"}],"subtotal":"١٠١","vat":"١٥٫١٥","total":"١١٦٫١٥"}');
    expect(r.ok && r.inv.vatNumber).toBe("311313861500003"); if (r.ok) { expect(r.inv.items?.[0]?.taxable).toBe(101); expect(r.inv.total).toBe(116.15); }
  });
  it("بنود فارغة أو غير صالحة تُهمل، والخاضع يُحسب من الكمية×السعر", () => {
    expect(parseAiItems([{}, null, { description: "", qty: 0, taxable: 0 }])).toEqual([]);
    expect(parseAiItems([{ description: "ب", qty: 3, unit_price: 10, discount: 5 }])[0]?.taxable).toBe(25);
    expect(parseAiItems("x")).toEqual([]);
  });
  it("مجموع البنود مقابل الإجمالي: تحذير عند عدم التطابق", () => {
    expect(itemsMatchSubtotal(parseAiItems([{ description: "أ", taxable: 100 }]), 100.1)).toBe(true);
    const r = parseReadResult('{"items":[{"description":"أ","qty":1,"unit_price":90,"taxable":90}],"subtotal":100,"vat":15,"total":115}');
    if (r.ok) expect(r.warnings).toContain("ITEMS_MISMATCH");
  });
  it("يحوّل البنود إلى ReadItem بضريبة البند", () => {
    const it = aiToReadItems(parseAiItems([{ description: "أ", qty: 2, unit_price: 50, taxable: 100 }]), 15)[0]!;
    expect(it.vat).toBe(15); expect(it.total).toBe(115); expect(it.box).toBeNull();
  });
});

describe("كود الصنف في بنود الذكاء الاصطناعي", () => {
  it("يقرأ code ويمرره إلى ReadItem", () => {
    const items = parseAiItems([{ code: " 8-98095588-CH ", description: "ماء ديزل", qty: 2, unit_price: 235, taxable: 470 }, { description: "بلا كود", qty: 1, unit_price: 5, taxable: 5 }]);
    expect(items[0]?.code).toBe("8-98095588-CH"); expect(items[1]?.code).toBeUndefined();
    expect(aiToReadItems(items, 15)[0]?.code).toBe("8-98095588-CH");
  });
});
