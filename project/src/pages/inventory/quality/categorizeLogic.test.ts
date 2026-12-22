import { describe, expect, it } from "vitest";
import { planCategories, suggestCategory, categoryEn, type CatItem } from "./categorizeLogic";

describe("suggestCategory", () => {
  it.each([
    ["فلتر زيت ديمكس", "فلاتر"], ["فلتر مكيف دينا", "فلاتر"], ["زيت فرامل سعودى", "فرامل"], ["لمبة فرامل خلفي", "كهرباء وإضاءة"],
    ["لديتر مكيف دينا توليف عريض", "تبريد وتكييف"], ["كلتش دينا ياباني", "كلتش وناقل الحركة"], ["مكينة ديزل كاملة", "محرك"], ["ماء مقطر بالبيد", "زيوت وسوائل"],
    ["زيت محرك 20W50", "زيوت وسوائل"], ["مراية اضافية دينا 2009 / 2020", "هيكل وزجاج"], ["استكر NPR+NKR-NQR", "هيكل وزجاج"], ["دينمو 24 فولت", "كهرباء وإضاءة"],
    ["دركسون FSR", "تعليق وتوجيه"], ["مساعد امامي", "تعليق وتوجيه"], ["تاير 20 انش", "إطارات وجنوط"], ["الفلتر الاصلي", "فلاتر"],
  ])("%s → %s", (name, cat) => expect(suggestCategory(name)).toBe(cat));
  it("ambiguous or empty names stay unclassified", () => {
    for (const n of ["مسمار", "جلدة", "علبة", "صوفة", "قربة", "كوع", "اسطب خلفي", "", "   ", "XYZ-123"]) expect(suggestCategory(n)).toBeNull();
  });
  it("short words need a whole-token match (باب / سير / تيل)", () => {
    expect(suggestCategory("بابور")).toBeNull(); expect(suggestCategory("سيرة")).toBeNull(); expect(suggestCategory("باب امامي")).toBe("هيكل وزجاج"); expect(suggestCategory("سير مروحة")).toBe("محرك");
  });
  it("English keywords and normalisation (hamza, ta marbuta, ya)", () => { expect(suggestCategory("Oil Filter")).toBe("فلاتر"); expect(suggestCategory("مكينه")).toBe("محرك"); expect(suggestCategory("اطار")).toBe("إطارات وجنوط"); });
});
describe("planCategories", () => {
  const it0 = (id: number, name: string, category = ""): CatItem => ({ id, code: `C${id}`, name, branchId: 72, category });
  it("skips categorized items, counts unmatched, groups in rule order", () => {
    const p = planCategories([it0(1, "فلتر زيت"), it0(2, "كلتش"), it0(3, "فلتر هواء"), it0(4, "مسمار"), it0(5, "فلتر", "قطع"), it0(6, "فرامل امامي")]);
    expect(p.rows.map((r) => r.id)).toEqual([1, 2, 3, 6]); expect(p.unmatched).toBe(1); expect(p.alreadyCategorized).toBe(1);
    expect(p.byCategory).toEqual([{ category: "فلاتر", n: 2 }, { category: "فرامل", n: 1 }, { category: "كلتش وناقل الحركة", n: 1 }]);
  });
  it("whitespace-only category counts as empty", () => expect(planCategories([it0(1, "فلتر", "  ")]).rows).toHaveLength(1));
  it("categoryEn", () => { expect(categoryEn("فلاتر")).toBe("Filters"); expect(categoryEn("غير معروف")).toBe("غير معروف"); });
});
