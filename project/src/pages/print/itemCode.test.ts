import { describe, expect, it } from "vitest";
import { splitItem } from "./itemCode";
import { lineBreakdown } from "./quotationForm";

describe("splitItem: فصل الكود عن الاسم", () => {
  it("POS: «الاسم (الكود)» بلا كود مخزَّن", () => expect(splitItem("CLIP  كلبس (HY86590-28000)")).toEqual({ name: "CLIP  كلبس", code: "HY86590-28000" }));
  it("كود مخزَّن مذكور في الذيل يُحذف من الاسم حتى لو قصيرًا", () => expect(splitItem("زيرو ديانا (20)", "20")).toEqual({ name: "زيرو ديانا", code: "20" }));
  it("كود مخزَّن غير مذكور في الاسم: الاسم كما هو والكود في عموده", () => expect(splitItem("فلتر زيت", "FLT-1")).toEqual({ name: "فلتر زيت", code: "FLT-1" }));
  it("قوسان ليسا كودًا لا يُمسّان (مواصفات، نص عربي، بلا رقم، قصيران)", () => {
    for (const d of ["زيت محرك (5W-30)", "زيت (4L)", "مفتاح (احتياطي)", "قطعة (ABCDEF)", "قطعة (12)", "لوح (120x60)"]) expect(splitItem(d)).toEqual({ name: d, code: "" });
  });
  it("اسم بلا قوسين يبقى كما هو", () => expect(splitItem("خصم على الفاتورة")).toEqual({ name: "خصم على الفاتورة", code: "" }));
  it("لا يترك الاسم فارغًا", () => expect(splitItem("(HY86590-28000)").name).toBe("(HY86590-28000)"));
  it("lineBreakdown يطبّق الفصل على أسطر الطباعة", () => {
    const l = lineBreakdown([{ description: "CLIP  كلبس (HY86590-28000)", qty: 1, unit_price: 3, line_total: 3 }], 15, false, 0, 3.45);
    expect([l[0].code, l[0].description]).toEqual(["HY86590-28000", "CLIP  كلبس"]);
  });
});
