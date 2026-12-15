import { describe, it, expect } from "vitest";
import { ASSIGNABLE_PAGES, EMPTY_USER_DRAFT, buildUserPayload, matchesUserRequest, validateTempPassword, validateUserDraft, type UserRequest } from "./userRequestLogic";

const d = (p: Partial<typeof EMPTY_USER_DRAFT> = {}) => ({ ...EMPTY_USER_DRAFT, ...p });
describe("read-only", () => {
  it("قراءة فقط تُمرَّر في الحمولة وافتراضيًا false", () => {
    expect(buildUserPayload(d({ readOnly: true }), "u1").read_only).toBe(true);
    expect(buildUserPayload(d(), "u1").read_only).toBe(false);
  });
});
describe("validateUserDraft", () => {
  it("يطلب الاسم والبريد والفرع", () => {
    const e = validateUserDraft(d({ pages: [] }), []);
    expect(e.fullName && e.email && e.branchId && e.password && e.pages).toBeTruthy();
  });
  it("يقبل بيانات صحيحة", () => { expect(validateUserDraft(d({ fullName: "سعد علي", email: "a@b.com", branchId: 1, password: "abcdefg1" }), [])).toEqual({}); });
  it("يمنع البريد المكرر دون اعتبار الحالة", () => {
    expect(validateUserDraft(d({ fullName: "سعد", email: "A@B.com", branchId: 1, password: "abcdefg1" }), ["a@b.com"]).email).toBeTruthy();
  });
  it("يتحقق من الهاتف الاختياري", () => {
    expect(validateUserDraft(d({ fullName: "سعد", email: "a@b.com", branchId: 1, phone: "xx", password: "abcdefg1" }), []).phone).toBeTruthy();
  });
});
describe("payload/password/search", () => {
  it("يبني الحمولة منظّفة", () => {
    const p = buildUserPayload(d({ fullName: " سعد ", email: " A@B.COM ", phone: " ", branchId: 3, password: "secret-pass", pages: ["dashboard", "dashboard", "users", "pos"] }), "u1");
    expect(p).toEqual({ full_name: "سعد", email: "a@b.com", phone: null, branch_id: 3, user_id: "u1", pages: ["dashboard", "pos"], read_only: false });
    expect(JSON.stringify(p)).not.toContain("secret-pass");
  });
  it("كلمة المرور المؤقتة", () => {
    expect(validateTempPassword("1234567")).toBeTruthy(); expect(validateTempPassword("12345678")).toBeNull();
    expect(ASSIGNABLE_PAGES.some((x) => ["users", "permissions", "organizations", "admin", "owner-devices"].includes(x.id))).toBe(false);
  });
  it("البحث الذكي", () => {
    const r: UserRequest = { id: 1, organization_id: 1, requested_by: "u", status: "pending", payload: { full_name: "أحمد", email: "ahmed@x.com", phone: null, branch_id: 1 }, reject_reason: null, decided_at: null, result_user_id: null, created_at: "" };
    expect(matchesUserRequest(r, "محور", "احمد")).toBe(true);
    expect(matchesUserRequest(r, "محور", "ahmed x.com")).toBe(true);
    expect(matchesUserRequest(r, "محور", "سعد")).toBe(false);
  });
});

describe("موظف على مستوى المجموعة", () => {
  it("لا يشترط فرعًا محددًا عند تفعيل كل الفروع، ويشترطه بدونه", () => {
    const base = { fullName: "سعد علي", email: "a@b.com", password: "abcdefg1" };
    expect(validateUserDraft(d({ ...base, allBranches: true }), [])).toEqual({});
    expect(validateUserDraft(d({ ...base }), []).branchId).toBeTruthy();
  });
  it("الحمولة تحمل all_branches وفرع الحساب الأساسي فقط عند التفعيل", () => {
    const p = buildUserPayload(d({ allBranches: true, fullName: "س", email: "a@b.com" }), "u1", 7);
    expect(p.all_branches).toBe(true); expect(p.branch_id).toBe(7);
    const q = buildUserPayload(d({ branchId: 3 }), "u1", 7);
    expect(q.all_branches).toBeUndefined(); expect(q.branch_id).toBe(3);
  });
});
