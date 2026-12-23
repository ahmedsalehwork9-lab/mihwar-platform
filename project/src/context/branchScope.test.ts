import { describe, expect, it } from "vitest";
import { effectiveBranchFilter, isBranchLocked, nextBranchFilter } from "./branchScope";

const base = { isAdmin: false, role: "employee", isOrgMember: false, ownsShop: false, lookupFailed: false };
describe("تقييد موظف الفرع", () => {
  it("موظف فرع عادي = مقيَّد", () => expect(isBranchLocked(base)).toBe(true));
  it("موظف مجموعة غير مقيَّد", () => expect(isBranchLocked({ ...base, isOrgMember: true })).toBe(false));
  it("مالك منشأة غير مقيَّد", () => expect(isBranchLocked({ ...base, ownsShop: true })).toBe(false));
  it("مدير منصة غير مقيَّد", () => expect(isBranchLocked({ ...base, isAdmin: true })).toBe(false));
  it("أدوار غير employee غير مقيَّدة (السلوك القديم)", () => {
    for (const role of ["shop_owner", "manager", "admin", null]) expect(isBranchLocked({ ...base, role })).toBe(false);
  });
  it("فشل القراءة = مقيَّد (فشل مُغلق)", () => expect(isBranchLocked({ ...base, lookupFailed: true })).toBe(true));
  it("فشل القراءة لا يقيّد غير الموظف", () => expect(isBranchLocked({ ...base, role: "shop_owner", lookupFailed: true })).toBe(false));
});
describe("الفلتر الفعلي", () => {
  it("المقيَّد: الفارغ يصير فرعه النشط", () => expect(effectiveBranchFilter(true, null, 7)).toBe(7));
  it("المقيَّد: اختياره الصريح يبقى", () => expect(effectiveBranchFilter(true, 9, 7)).toBe(9));
  it("غير المقيَّد: الفارغ = كل الفروع", () => expect(effectiveBranchFilter(false, null, 7)).toBeNull());
  it("المقيَّد لا يستطيع تعيين الفارغ", () => expect(nextBranchFilter(true, null, 7)).toBe(7));
  it("غير المقيَّد يستطيع", () => expect(nextBranchFilter(false, null, 7)).toBeNull());
  it("اختيار فرع صريح مسموح للجميع", () => { expect(nextBranchFilter(true, 3, 7)).toBe(3); expect(nextBranchFilter(false, 3, 7)).toBe(3); });
});
