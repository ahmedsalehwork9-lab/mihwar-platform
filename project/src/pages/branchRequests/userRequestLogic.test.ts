import { describe, it, expect } from "vitest";
import { EMPTY_USER_DRAFT, buildUserPayload, generateTempPassword, matchesUserRequest, validateTempPassword, validateUserDraft, type UserRequest } from "./userRequestLogic";

const d = (p: Partial<typeof EMPTY_USER_DRAFT> = {}) => ({ ...EMPTY_USER_DRAFT, ...p });
describe("validateUserDraft", () => {
  it("يطلب الاسم والبريد والفرع", () => {
    const e = validateUserDraft(d(), []);
    expect(e.fullName && e.email && e.branchId).toBeTruthy();
  });
  it("يقبل بيانات صحيحة", () => { expect(validateUserDraft(d({ fullName: "سعد علي", email: "a@b.com", branchId: 1 }), [])).toEqual({}); });
  it("يمنع البريد المكرر دون اعتبار الحالة", () => {
    expect(validateUserDraft(d({ fullName: "سعد", email: "A@B.com", branchId: 1 }), ["a@b.com"]).email).toBeTruthy();
  });
  it("يتحقق من الهاتف الاختياري", () => {
    expect(validateUserDraft(d({ fullName: "سعد", email: "a@b.com", branchId: 1, phone: "xx" }), []).phone).toBeTruthy();
  });
});
describe("payload/password/search", () => {
  it("يبني الحمولة منظّفة", () => {
    expect(buildUserPayload(d({ fullName: " سعد ", email: " A@B.COM ", phone: " ", branchId: 3 }))).toEqual({ full_name: "سعد", email: "a@b.com", phone: null, branch_id: 3 });
  });
  it("كلمة المرور المؤقتة", () => {
    expect(validateTempPassword("1234567")).toBeTruthy(); expect(validateTempPassword("12345678")).toBeNull();
    const p = generateTempPassword(); expect(p.length).toBe(12); expect(validateTempPassword(p)).toBeNull(); expect(/[0OlI1]/.test(p.slice(0, 10))).toBe(false);
  });
  it("البحث الذكي", () => {
    const r: UserRequest = { id: 1, organization_id: 1, requested_by: "u", status: "pending", payload: { full_name: "أحمد", email: "ahmed@x.com", phone: null, branch_id: 1 }, reject_reason: null, decided_at: null, result_user_id: null, created_at: "" };
    expect(matchesUserRequest(r, "محور", "احمد")).toBe(true);
    expect(matchesUserRequest(r, "محور", "ahmed x.com")).toBe(true);
    expect(matchesUserRequest(r, "محور", "سعد")).toBe(false);
  });
});
