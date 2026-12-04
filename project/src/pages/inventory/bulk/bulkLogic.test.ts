import { describe, expect, it } from "vitest";
import { ITEM_TEMPLATE_HEADERS, planPriceChange, planTextChange, validatePriceOpts, type BulkItem } from "./bulkLogic";
import { checkImportRows } from "../importCheck";

const items: BulkItem[] = [
  { id: 1, code: "A", name: "a", brand: "X", category: "c1", cost: 100, selling: 150 },
  { id: 2, code: "B", name: "b", brand: "", category: "", cost: 20, selling: null },
];
const o = { field: "selling" as const, mode: "pct" as const, value: 10, dir: "up" as const, round: 2 as const };

describe("bulkLogic", () => {
  it("رفع نسبة على سعر البيع", () => {
    const p = planPriceChange(items, o);
    expect(p[0].newValue).toBe(165); expect(p[0].skipped).toBeNull();
  });
  it("صنف بلا سعر بيع يُتخطى عند التعديل النسبي", () => {
    expect(planPriceChange(items, o)[1].skipped).toBe("NO_PRICE");
  });
  it("تحديد سعر ثابت يشمل الصنف بلا سعر", () => {
    const p = planPriceChange(items, { ...o, mode: "set", value: 99 });
    expect(p.map((x) => x.newValue)).toEqual([99, 99]);
  });
  it("خفض مبلغ لا ينزل تحت الصفر", () => {
    const p = planPriceChange(items, { field: "cost", mode: "amount", value: 50, dir: "down", round: 2 });
    expect(p[0].newValue).toBe(50); expect(p[1].newValue).toBe(0);
  });
  it("تقريب لأقرب عدد صحيح", () => {
    const p = planPriceChange([{ ...items[0], selling: 99.9 }], { ...o, value: 3, round: 0 });
    expect(p[0].newValue).toBe(103);
  });
  it("لا تغيير يُعلَّم SAME", () => {
    expect(planPriceChange(items, { ...o, value: 0 })[0].skipped).toBe("SAME");
  });
  it("التحقق", () => {
    expect(validatePriceOpts({ ...o, value: -1 })).toBe("VALUE");
    expect(validatePriceOpts({ ...o, dir: "down", value: 120 })).toBe("PCT_RANGE");
    expect(validatePriceOpts({ ...o, mode: "set", value: 0 })).toBe("SET_ZERO");
    expect(validatePriceOpts(o)).toBeNull();
  });
  it("تعديل نصي: الفارغ لا يمسح", () => {
    const p = planTextChange(items, { brand: "", category: "قطع" });
    expect(p[0].newBrand).toBe("X"); expect(p[0].newCategory).toBe("قطع"); expect(p.every((x) => x.changed)).toBe(true);
    expect(planTextChange(items, { brand: "", category: "" }).some((x) => x.changed)).toBe(false);
  });
  it("القالب متوافق مع فاحص الاستيراد الحالي", () => {
    expect(ITEM_TEMPLATE_HEADERS.slice(0, 6)).toEqual(["product_code", "product_name", "brand", "model", "quantity", "price"]);
    const r = checkImportRows([["C1", "اسم", "B", "M", "5", "10.5", "", "123", ""]], { visibility: 6, barcode: 7, image: 8 });
    expect(r.valid.length).toBe(1);
  });
});
