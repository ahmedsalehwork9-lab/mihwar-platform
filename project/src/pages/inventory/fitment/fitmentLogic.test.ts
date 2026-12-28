import { describe, expect, it } from "vitest";
import { chunk, codesForQuery, codesForVehicle, fitCount, makesOf, matchQuery, modelsOf, normAr, parseImport, parseYears, rowFits, validateRow, yearsLabel, yearsOf, type FitRow } from "./fitmentLogic";

const R = (code: string, make: string, model: string, a: number | null = null, b: number | null = null): FitRow => ({ code, make, model, yearFrom: a, yearTo: b, notes: "" });

describe("توافق المركبات", () => {
  it("تطبيع النص العربي", () => {
    expect(normAr("إيسوزو")).toBe(normAr("ايسوزو")); expect(normAr("ديماكس ")).toBe("ديماكس"); expect(normAr("مَرْكَبَة")).toBe(normAr("مركبه"));
    expect(normAr("٢٠١٥")).toBe("2015"); expect(normAr("D-Max")).toBe("d max"); expect(normAr("أُمّ")).toBe(normAr("امّ"));
  });
  it("تحليل السنوات", () => {
    expect(parseYears("2012-2019")).toEqual({ ok: true, from: 2012, to: 2019 }); expect(parseYears("٢٠١٢ – ٢٠١٩")).toEqual({ ok: true, from: 2012, to: 2019 });
    expect(parseYears("2015")).toEqual({ ok: true, from: 2015, to: 2015 }); expect(parseYears("")).toEqual({ ok: true, from: null, to: null });
    expect(parseYears("2019-2012")).toEqual({ ok: false }); expect(parseYears("abc")).toEqual({ ok: false }); expect(parseYears("1900-1905")).toEqual({ ok: false }); expect(parseYears("2012 الى 2016")).toEqual({ ok: true, from: 2012, to: 2016 });
  });
  it("التحقق من الصف", () => {
    expect(validateRow({ make: "", model: "x", yearFrom: null, yearTo: null })).toBe("MAKE"); expect(validateRow({ make: "a", model: " ", yearFrom: null, yearTo: null })).toBe("MODEL");
    expect(validateRow({ make: "a", model: "b", yearFrom: 2010, yearTo: null })).toBe("YEARS"); expect(validateRow({ make: "a", model: "b", yearFrom: 2020, yearTo: 2010 })).toBe("YEARS");
    expect(validateRow({ make: "a", model: "b", yearFrom: 2010, yearTo: 2012 })).toBeNull(); expect(validateRow({ make: "a", model: "b", yearFrom: null, yearTo: null })).toBeNull();
    expect(yearsLabel(R("c", "a", "b", 2012, 2019), "ar")).toBe("2012–2019"); expect(yearsLabel(R("c", "a", "b"), "en")).toBe("All years"); expect(yearsLabel(R("c", "a", "b", 2015, 2015), "ar")).toBe("2015");
  });
  const rows = [R("A", "إيسوزو", "ديماكس", 2012, 2019), R("B", "Isuzu", "D-Max", 2008, 2011), R("C", "ايسوزو", "NPR"), R("a", "Toyota", "Hilux", 2015, 2020)];
  it("المطابقة بالمركبة: ماركة/طراز/سنة وصف بلا سنوات = كل السنوات", () => {
    expect([...codesForVehicle(rows, { make: "ايسوزو" })].sort()).toEqual(["a", "c"]);
    expect([...codesForVehicle(rows, { make: "إيسوزو", model: "ديماكس", year: 2015 })]).toEqual(["a"]);
    expect([...codesForVehicle(rows, { make: "Isuzu", year: 2009 })]).toEqual(["b"]);
    expect([...codesForVehicle(rows, { year: 2016 })].sort()).toEqual(["a", "c"]); expect(rowFits(rows[0], { model: "NPR" })).toBe(false);
  });
  it("البحث الحر بعربي وإنجليزي وسنة", () => {
    expect(matchQuery(rows[0], "ايسوزو ديماكس 2014")).toBe(true); expect(matchQuery(rows[0], "ديماكس 2020")).toBe(false); expect(matchQuery(rows[1], "isuzu d max")).toBe(true); expect(matchQuery(rows[0], "  ")).toBe(false);
    expect([...codesForQuery(rows, "hilux 2016")]).toEqual(["a"]);
  });
  it("القوائم المتتالية", () => {
    expect(makesOf(rows)).toHaveLength(3); expect(modelsOf(rows, "ايسوزو").sort()).toEqual(["NPR", "ديماكس"].sort()); expect(yearsOf(rows, "Toyota", "Hilux")).toEqual([2020, 2019, 2018, 2017, 2016, 2015]);
    expect(fitCount(rows).get("a")).toBe(2);
  });
  it("استيراد Excel: رؤوس عربية وإنجليزية وسنوات", () => {
    const p = parseImport([["كود الصنف", "الماركة", "الطراز", "السنوات", "ملاحظات"], ["X1", "تويوتا", "هايلكس", "2015-2020", "مقدمة"], ["X1", "تويوتا", "هايلكس", "٢٠١٥-٢٠٢٠", ""], ["", "a", "b", "", ""], ["X2", "a", "b", "20x", ""], ["X3", "a", "", "", ""], ["X4", "Nissan", "Navara", "", ""], ["", "", "", "", ""]]);
    expect(p.total).toBe(6); expect(p.rows.map((r) => r.code)).toEqual(["X1", "X4"]); expect(p.rows[0]).toMatchObject({ yearFrom: 2015, yearTo: 2020, notes: "مقدمة" }); expect(p.rows[1].yearFrom).toBeNull();
    expect(p.errors.map((e) => e.reason)).toEqual(["DUP", "CODE", "YEARS", "MODEL"]);
    expect(parseImport([["a", "b"]]).errors[0].reason).toBe("NO_HEADER"); expect(parseImport([]).errors[0].reason).toBe("NO_HEADER");
    const q = parseImport([["product_code", "make", "model", "year_from", "year_to"], ["Z", "m", "n", "2010", "2012"], ["Y", "m", "n", "2010", ""]]);
    expect(q.rows[0]).toMatchObject({ yearFrom: 2010, yearTo: 2012 });
  });
  it("تقسيم الدفعات", () => { expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]); });
});
