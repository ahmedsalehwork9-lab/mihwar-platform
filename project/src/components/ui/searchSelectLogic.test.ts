import { describe, expect, it } from "vitest";
import { filterOptions, firstEnabled, stepIndex, type SelOption } from "./searchSelectLogic";

const O: SelOption<number>[] = [
  { value: 1, label: "شركة النصر للتصدير", hint: "210101", keywords: "Al Nasr Export" },
  { value: 2, label: "مؤسسة الأمل التجارية", hint: "210102", keywords: "Amal" },
  { value: 3, label: "أحمد إبراهيم", hint: "0501234567" },
  { value: 4, label: "Delta Parts", hint: "210104", disabled: true },
  { value: 5, label: "مورد النصر الجديد", hint: "210105" },
];

describe("filterOptions", () => {
  it("بحث فارغ = كل الخيارات بترتيبها", () => { expect(filterOptions(O, "").map((o) => o.value)).toEqual([1, 2, 3, 4, 5]); });
  it("همزات وتاء مربوطة: «احمد ابراهيم» تطابق «أحمد إبراهيم»", () => { expect(filterOptions(O, "احمد ابراهيم").map((o) => o.value)).toEqual([3]); });
  it("«مؤسسه» تطابق «مؤسسة»", () => { expect(filterOptions(O, "مؤسسه").map((o) => o.value)).toEqual([2]); });
  it("كلمات بأي ترتيب", () => { expect(filterOptions(O, "للتصدير نصر").map((o) => o.value)).toEqual([1]); });
  it("بحث بالكود والهاتف وبالاسم الإنجليزي (keywords)", () => {
    expect(filterOptions(O, "210102").map((o) => o.value)).toEqual([2]);
    expect(filterOptions(O, "0501234").map((o) => o.value)).toEqual([3]);
    expect(filterOptions(O, "nasr export").map((o) => o.value)).toEqual([1]);
  });
  it("أرقام هندية تطابق اللاتينية", () => { expect(filterOptions(O, "٢١٠١٠٢").map((o) => o.value)).toEqual([2]); });
  it("الترتيب: بداية الاسم قبل ما بداخله", () => {
    expect(filterOptions(O, "نصر").map((o) => o.value)).toEqual([1, 5]); // كلمة بداية «النصر» ← داخل الكلمة، الأصل أولًا بالتساوي
    const R: SelOption<number>[] = [{ value: 1, label: "بيت التجارة" }, { value: 2, label: "تجارة الشرق" }];
    expect(filterOptions(R, "تجارة").map((o) => o.value)).toEqual([2, 1]);
  });
  it("لا نتائج", () => { expect(filterOptions(O, "zzz")).toEqual([]); });
  it("الحد الأقصى", () => { const many = Array.from({ length: 500 }, (_, i) => ({ value: i, label: `x${i}` })); expect(filterOptions(many, "x", 50).length).toBe(50); });
});

describe("التنقل", () => {
  it("يتخطى المعطّل ويلف", () => {
    expect(stepIndex(O, 2, 1)).toBe(4); expect(stepIndex(O, 4, 1)).toBe(0); expect(stepIndex(O, 0, -1)).toBe(4);
    expect(stepIndex([], 0, 1)).toBe(-1); expect(stepIndex([{ value: 1, label: "a", disabled: true }], 0, 1)).toBe(-1);
  });
  it("firstEnabled", () => { expect(firstEnabled([{ value: 1, label: "a", disabled: true }, { value: 2, label: "b" }])).toBe(1); expect(firstEnabled([])).toBe(-1); });
});
