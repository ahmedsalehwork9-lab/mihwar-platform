import { describe, expect, it } from "vitest";
import { isDuplicateCode, targetShopOf, type CodeRow } from "./productCode";

const rows: CodeRow[] = [
  { id: 3315, shop_id: 72, product_code: "IS-898152221-0" }, { id: 6502, shop_id: 73, product_code: "IS-898152221-0" }, { id: 8533, shop_id: 80, product_code: "IS-898152221-0" },
  { id: 9, shop_id: 72, product_code: "ABC" },
];
describe("isDuplicateCode", () => {
  it("تعديل صنف يوجد كوده في فروع أخرى ليس تكرارًا (الحالة المبلّغ عنها)", () => {
    expect(isDuplicateCode(rows, "IS-898152221-0", 3315, 72)).toBe(false);
    expect(isDuplicateCode(rows, "IS-898152221-0", 6502, 73)).toBe(false);
  });
  it("تكرار حقيقي داخل الفرع نفسه يُكتشف، مع تجاهل المسافات وحالة الأحرف", () => {
    expect(isDuplicateCode(rows, " abc ", null, 72)).toBe(true);
    expect(isDuplicateCode(rows, "abc", 3315, 72)).toBe(true);
    expect(isDuplicateCode(rows, "abc", 9, 72)).toBe(false);
  });
  it("صنف جديد بكود موجود في فرع آخر فقط مسموح، وفي نفس الفرع ممنوع", () => {
    expect(isDuplicateCode(rows, "ABC", null, 73)).toBe(false);
    expect(isDuplicateCode(rows, "IS-898152221-0", null, 72)).toBe(true);
  });
  it("كود فارغ ليس تكرارًا", () => { expect(isDuplicateCode(rows, "  ", null, 72)).toBe(false); });
  it("targetShopOf: فرع الصنف عند التعديل، وإلا فرع المستخدم", () => {
    expect(targetShopOf(73, 72)).toBe(73); expect(targetShopOf(undefined, "72")).toBe(72); expect(targetShopOf(null, null)).toBeNull();
  });
});
