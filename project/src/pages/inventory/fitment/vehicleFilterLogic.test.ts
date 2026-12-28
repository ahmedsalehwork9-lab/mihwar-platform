import { describe, expect, it } from "vitest";
import type { FitRow } from "./fitmentLogic";
import { EMPTY_V, chunkList, filterByCodes, reconcile, toVehicle, vActive, vehicleCodes } from "./vehicleFilterLogic";

const R = (code: string, make: string, model: string, a: number | null = null, b: number | null = null): FitRow => ({ code, make, model, yearFrom: a, yearTo: b, notes: "" });
const rows = [R("A-1", "إيسوزو", "ديماكس", 2012, 2019), R("A-1", "Toyota", "Hilux", 2015, 2020), R("B-2", "ايسوزو", "NPR"), R("c-3", "Isuzu", "D-Max", 2008, 2011)];

describe("فلتر المركبة", () => {
  it("الحالة الفارغة غير نشطة", () => { expect(vActive(EMPTY_V)).toBe(false); expect(vActive({ ...EMPTY_V, year: "2015" })).toBe(true); expect(toVehicle(EMPTY_V)).toEqual({ make: undefined, model: undefined, year: null }); });
  it("أكواد المركبة بلا تكرار وبحالة الأحرف المخزنة", () => {
    const c = vehicleCodes(rows, { make: "ايسوزو", model: "", year: "" }); expect(c.list).toEqual(["A-1", "B-2"]); expect([...c.keys]).toEqual(["a-1", "b-2"]);
    expect(vehicleCodes(rows, { make: "Toyota", model: "Hilux", year: "2014" }).list).toEqual([]);
    expect(vehicleCodes(rows, { make: "إيسوزو", model: "ديماكس", year: "2015" }).list).toEqual(["A-1"]);
    expect(vehicleCodes(rows, { make: "", model: "", year: "2009" }).list).toEqual(["B-2", "c-3"]);
  });
  it("تصفية نتائج البحث بالكود دون اعتبار الحالة", () => {
    const keys = vehicleCodes(rows, { make: "Isuzu", model: "", year: "" }).keys;
    expect(filterByCodes([{ product_code: "C-3" }, { product_code: "x" }, { product_code: null }], keys)).toEqual([{ product_code: "C-3" }]);
  });
  it("تصفير الاختيارات غير الصالحة", () => {
    expect(reconcile(rows, { make: "Toyota", model: "ديماكس", year: "2013" }, ["Toyota"], ["Hilux"], [2020])).toEqual({ make: "Toyota", model: "", year: "" });
    expect(reconcile(rows, { make: "Toyota", model: "Hilux", year: "2016" }, ["Toyota"], ["Hilux"], [2016, 2015])).toEqual({ make: "Toyota", model: "Hilux", year: "2016" });
    expect(reconcile(rows, { make: "Zzz", model: "Hilux", year: "2016" }, ["Toyota"], ["Hilux"], [2016])).toEqual({ make: "", model: "", year: "" });
  });
  it("تقسيم القوائم", () => { expect(chunkList([1, 2, 3], 2)).toEqual([[1, 2], [3]]); });
});
