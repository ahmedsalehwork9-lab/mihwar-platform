import { describe, expect, it } from "vitest";
import { orgReadiness, readinessState, type OrgFacts } from "./orgReadiness";

const full: OrgFacts = { country: "SA", name: "منشأة", legalName: "شركة الاختبار", taxNumber: "300000000000003", address: "الرياض", street: null, building: null, district: null, city: null, postal: null, commercialRegistration: "1010" };
const codes = (f: OrgFacts) => orgReadiness(f).map((i) => i.code);

describe("orgReadiness", () => {
  it("مكتملة", () => { expect(orgReadiness(full)).toEqual([]); expect(readinessState([])).toBe("complete"); });
  it("غير السعودية: لا شيء", () => expect(orgReadiness({ ...full, country: "EG", taxNumber: null })).toEqual([]));
  it("بلا رقم ضريبي → إلزامي", () => { const it = orgReadiness({ ...full, taxNumber: null }); expect(it.map((x) => x.code)).toEqual(["vat"]); expect(readinessState(it)).toBe("required"); });
  it("صيغة رقم خاطئة", () => expect(codes({ ...full, taxNumber: "123" })).toEqual(["vat_fmt"]));
  it("اسم لاتيني → اقتراح الاسم القانوني العربي مع الاسم الحالي", () => {
    const it = orgReadiness({ ...full, legalName: null, name: "madina_loco" });
    expect(it[0].code).toBe("name_ar"); expect(it[0].hintAr).toContain("madina_loco");
  });
  it("الاسم القانوني العربي يعالج اسمًا لاتينيًا", () => expect(codes({ ...full, name: "madina_loco", legalName: "مدينة لوكو" })).toEqual([]));
  it("عنوان ناقص وسجل تجاري ناقص → توصية فقط", () => {
    const it = orgReadiness({ ...full, address: null, commercialRegistration: null });
    expect(it.map((x) => x.code)).toEqual(["address", "crn"]); expect(readinessState(it)).toBe("recommended");
  });
  it("عنوان وطني جزئي دون address", () => expect(codes({ ...full, address: null, street: "شارع 1", city: "جدة" })).toEqual(["address_part"]));
  it("عنوان وطني كامل يكفي", () => expect(codes({ ...full, address: null, street: "ش", building: "1234", district: "ح", city: "ج", postal: "12345" })).toEqual([]));
  it("الإلزامي يغلب التوصية في الحالة", () => expect(readinessState(orgReadiness({ ...full, taxNumber: null, address: null }))).toBe("required"));
});
