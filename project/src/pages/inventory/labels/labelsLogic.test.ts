import { describe, expect, it } from "vitest";
import { buildLabelsHTML, ean13Check, planClear, expand, isInternalEan, labelText, makeInternalEan, maxInternalSeq, planBarcodes, SIZES, type LabelItem, type Opts } from "./labelsLogic";

const it1 = (o: Partial<LabelItem>): LabelItem => ({ id: 1, shop_id: 73, code: "8-97", name: "فلتر زيت", brand: "ايسوزو", barcode: "", price: 25, qty: 3, shelf: "A1", ...o });
const O: Opts = { size: "50x30", showName: true, showCode: true, showPrice: true, showShelf: true, priceSuffix: "", currency: "ر.س", dir: "rtl" };

describe("ملصقات الرف", () => {
  it("EAN-13: رقم التحقق (مرجع 4006381333931)", () => { expect(ean13Check("400638133393")).toBe(1); });
  it("باركود داخلي صالح ويبدأ بـ2", () => {
    const b = makeInternalEan(1); expect(b).toHaveLength(13); expect(b.startsWith("2")).toBe(true); expect(isInternalEan(b)).toBe(true); expect(isInternalEan(b.slice(0, 12) + "0")).toBe(b.endsWith("0"));
    expect(() => makeInternalEan(0)).toThrow();
  });
  it("أكبر تسلسل يتجاهل غير الداخلي والخاطئ", () => {
    expect(maxInternalSeq([makeInternalEan(5), makeInternalEan(12), "6281000000012", "", null, "2000000000000"])).toBe(12);
    expect(maxInternalSeq([])).toBe(0);
  });
  it("خطة التوليد: باركود واحد لكل كود، يُعاد استعمال الموجود، وتجاهل بلا كود", () => {
    const p = planBarcodes([
      { id: 1, shop_id: 72, product_code: "A", barcode: "" }, { id: 2, shop_id: 73, product_code: "A", barcode: null },
      { id: 3, shop_id: 72, product_code: "B", barcode: "999" }, { id: 4, shop_id: 73, product_code: "B", barcode: "" },
      { id: 5, shop_id: 73, product_code: "C", barcode: "" }, { id: 6, shop_id: 73, product_code: " ", barcode: "" }, { id: 7, shop_id: 73, product_code: "D", barcode: "123" },
    ], 10);
    expect(p.assignments.map((a) => [a.code, a.ids, a.reused])).toEqual([["A", [1, 2], false], ["B", [4], true], ["C", [5], false]]);
    expect(p.assignments[0].barcode).toBe(makeInternalEan(11)); expect(p.assignments[1].barcode).toBe("999"); expect(p.assignments[2].barcode).toBe(makeInternalEan(12));
    expect(p.nextSeq).toBe(12); expect(p.skippedNoCode).toBe(1);
  });
  it("نص الترميز: الباركود ثم الكود، والعربي لا يُرمَّز", () => {
    expect(labelText(it1({ barcode: "123" }))).toBe("123"); expect(labelText(it1({}))).toBe("8-97"); expect(labelText(it1({ code: "فلتر" }))).toBeNull();
  });
  it("expand: النسخ والتخطي بلا سعر/بلا ترميز", () => {
    const items = [it1({ id: 1 }), it1({ id: 2, price: 0 }), it1({ id: 3, code: "عربي" }), it1({ id: 4 })];
    const c = new Map([[1, 2], [2, 1], [3, 1], [4, 0]]);
    const r = expand(items, c, true); expect(r.labels).toHaveLength(2); expect(r.noPrice.map((x) => x.id)).toEqual([2]); expect(r.noCode.map((x) => x.id)).toEqual([3]);
    expect(expand(items, c, false).labels).toHaveLength(3);
  });
  it("HTML: يحوي الاسم والسعر والباركود، ويهرّب النص", () => {
    const l = expand([it1({ name: "<b>x</b>" })], new Map([[1, 2]]), true).labels;
    const h = buildLabelsHTML(l, O); expect(h).toContain("&lt;b&gt;x&lt;/b&gt;"); expect(h).toContain("25.00"); expect(h.match(/class="l"/g)).toHaveLength(2); expect(h).toContain("@page{size:50mm 30mm;margin:0}");
    const s = buildLabelsHTML(l, { ...O, size: "a4-3x8", showPrice: false }); expect(s).toContain("grid-template-columns:repeat(3,63.5mm)"); expect(s).not.toContain('class="p"'); expect(SIZES["a4-3x8"].sheet?.rows).toBe(8);
  });
  it("خطة الحذف: الباركود الداخلي فقط، وبنفس القيمة في كل الفروع", () => {
    const g = makeInternalEan(7);
    const p = planClear([it1({ id: 1, code: "A", barcode: g }), it1({ id: 2, code: "B", barcode: "6281000000012" }), it1({ id: 3, code: "C", barcode: "" })], [
      { id: 1, shop_id: 72, product_code: "A", barcode: g }, { id: 9, shop_id: 73, product_code: "A", barcode: g }, { id: 10, shop_id: 73, product_code: "A", barcode: "999" },
      { id: 2, shop_id: 72, product_code: "B", barcode: "6281000000012" },
    ]);
    expect(p.groups).toEqual([{ barcode: g, ids: [1, 9] }]); expect(p.skippedManual).toBe(1);
    expect(planClear([it1({ barcode: "2000000000000" })], []).skippedManual).toBe(1);
  });
});
