import { describe, expect, it } from "vitest";
import { allocateOne, computeLanded, previewPosting, type LcItem } from "./landedCostLogic";

const items: LcItem[] = [
  { key: "a", description: "A", qty: 10, unitCost: 10, lineTotal: 100 },
  { key: "b", description: "B", qty: 5, unitCost: 60, lineTotal: 300 },
  { key: "c", description: "C", qty: 1, unitCost: 100, lineTotal: 100 },
];

describe("landedCostLogic", () => {
  it("يوزع بالقيمة ويطابق المجموع", () => {
    const a = allocateOne(items, 100, "value");
    expect(a).toEqual([20, 60, 20]);
  });
  it("يوزع بالكمية", () => {
    const a = allocateOne(items, 160, "qty");
    expect(a).toEqual([100, 50, 10]);
  });
  it("يوزع بالتساوي مع تسوية التقريب", () => {
    const a = allocateOne(items, 100, "equal");
    expect(a.reduce((x, y) => x + y, 0)).toBeCloseTo(100, 2);
  });
  it("تكلفة صفرية أو سالبة لا توزع", () => {
    expect(allocateOne(items, 0, "value")).toEqual([0, 0, 0]);
    expect(allocateOne(items, -5, "value")).toEqual([0, 0, 0]);
  });
  it("حساب التكلفة الجديدة للوحدة والنسبة", () => {
    const r = computeLanded(items, [{ id: "1", label: "شحن", amount: 100, basis: "value" }]);
    expect(r.rows[0].newUnitCost).toBe(12);
    expect(r.rows[0].pct).toBe(20);
    expect(r.totalExtra).toBe(100);
    expect(r.newTotal).toBe(600);
    expect(r.rows.reduce((a, x) => a + x.allocated, 0)).toBeCloseTo(100, 2);
  });
  it("عدة تكاليف بأسس مختلفة", () => {
    const r = computeLanded(items, [
      { id: "1", label: "شحن", amount: 100, basis: "value" },
      { id: "2", label: "جمارك", amount: 160, basis: "qty" },
    ]);
    expect(r.rows[0].allocated).toBe(120);
    expect(r.totalExtra).toBe(260);
  });
  it("أصناف بقيمة صفرية تتوزع بالتساوي بدل القسمة على صفر", () => {
    const z = items.map((i) => ({ ...i, lineTotal: 0 }));
    const a = allocateOne(z, 30, "value");
    expect(a.reduce((x, y) => x + y, 0)).toBeCloseTo(30, 2);
  });
  it("قائمة فارغة", () => {
    expect(computeLanded([], [{ id: "1", label: "x", amount: 10, basis: "value" }]).rows).toEqual([]);
  });
  it("معاينة الترحيل: كله بالمخزون عند بقاء الكمية", () => {
    const p = previewPosting([{ key: "a", productId: 1, qty: 10, allocated: 100 }], new Map([[1, 10]]));
    expect(p.sumInventory).toBe(100); expect(p.sumCogs).toBe(0); expect(p.rows[0].sold).toBe(0);
  });
  it("معاينة الترحيل: جزء مباع يذهب لتكلفة المبيعات", () => {
    const p = previewPosting([{ key: "a", productId: 1, qty: 10, allocated: 100 }], new Map([[1, 4]]));
    expect(p.sumInventory).toBe(40); expect(p.sumCogs).toBe(60); expect(p.rows[0].sold).toBe(6);
  });
  it("معاينة الترحيل: رصيد صفر أو سالب = كله تكلفة مبيعات", () => {
    expect(previewPosting([{ key: "a", productId: 1, qty: 5, allocated: 50 }], new Map([[1, -3]])).sumCogs).toBe(50);
    expect(previewPosting([{ key: "a", productId: 1, qty: 5, allocated: 50 }], new Map()).sumInventory).toBe(0);
  });
  it("معاينة الترحيل: تكرار الصنف يستهلك الرصيد بالترتيب", () => {
    const p = previewPosting([{ key: "a", productId: 1, qty: 5, allocated: 50 }, { key: "b", productId: 1, qty: 5, allocated: 50 }], new Map([[1, 6]]));
    expect(p.rows[0].toInventory).toBe(50); expect(p.rows[1].toInventory).toBe(10); expect(p.sumCogs).toBe(40);
  });
  it("سطر غير مرتبط بصنف يمنع الترحيل", () => {
    expect(previewPosting([{ key: "a", productId: null, qty: 5, allocated: 50 }], new Map()).blocked).toBe("UNLINKED");
  });
});
