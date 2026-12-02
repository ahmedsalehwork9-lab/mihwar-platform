import { describe, it, expect } from "vitest";
import { EMPTY_DRAFT, buildPayload, limitState, matchesRequest, summarizePayload, validateDraft, type BranchRequest } from "./branchRequestLogic";

const d = (p: Partial<typeof EMPTY_DRAFT> = {}) => ({ ...EMPTY_DRAFT, ...p });

describe("validateDraft", () => {
  it("يطلب اسمًا", () => { expect(validateDraft(d(), []).name).toBeTruthy(); });
  it("يقبل اسمًا صالحًا", () => { expect(validateDraft(d({ name: "فرع العليا" }), [])).toEqual({}); });
  it("يمنع الاسم المكرر بتوحيد الحروف العربية", () => {
    expect(validateDraft(d({ name: "فرع الأمل" }), ["فرع الامل"]).name).toBeTruthy();
  });
  it("يتحقق من الهاتف الاختياري", () => {
    expect(validateDraft(d({ name: "ف1", phone: "abc" }), []).phone).toBeTruthy();
    expect(validateDraft(d({ name: "ف1", phone: "+966 50 123 4567" }), []).phone).toBeUndefined();
    expect(validateDraft(d({ name: "ف1", whatsapp: "12" }), []).whatsapp).toBeTruthy();
  });
});

describe("limitState", () => {
  it("يحسب المتبقي ويمنع عند الامتلاء", () => {
    expect(limitState({ used: 2, pending: 1, max: 5 })).toMatchObject({ remaining: 2, blocked: false });
    expect(limitState({ used: 4, pending: 1, max: 5 }).blocked).toBe(true);
    expect(limitState({ used: 6, pending: 0, max: 5 }).blocked).toBe(true);
  });
  it("النسب ضمن 0-100", () => {
    const s = limitState({ used: 2, pending: 0, max: 5 });
    expect(s.pctUsed).toBe(40); expect(s.pctWithRequest).toBe(60);
    expect(limitState({ used: 9, pending: 0, max: 5 }).pctWithRequest).toBe(100);
  });
});

describe("buildPayload", () => {
  it("بلا فرع مصدر لا ينسخ شيئًا حتى لو العلامات مفعّلة", () => {
    const p = buildPayload(d({ name: " فرع ", copyFrom: null }));
    expect(p.copy).toEqual({ map: false, print: false, margin: false });
    expect(p.copy_from_branch_id).toBeNull();
    expect(p.name).toBe("فرع");
  });
  it("مع مصدر يحفظ العلامات والمخزن الافتراضي واسمه", () => {
    const p = buildPayload(d({ name: "العليا", copyFrom: 7, copyPrint: false, createWh: true, whName: "", userIds: ["a", "a", "b"] }));
    expect(p.copy).toEqual({ map: true, print: false, margin: true });
    expect(p.warehouse).toEqual({ create: true, name: "مخزن العليا" });
    expect(p.user_ids).toEqual(["a", "b"]);
  });
  it("بدون مخزن لا اسم", () => { expect(buildPayload(d({ name: "x1", createWh: false })).warehouse).toEqual({ create: false, name: null }); });
  it("الحقول الفارغة تصير null", () => { const p = buildPayload(d({ name: "x1", city: "  " })); expect(p.city).toBeNull(); });
});

describe("summarizePayload / matchesRequest", () => {
  const req = (name: string, city: string | null): BranchRequest => ({
    id: 1, organization_id: 1, requested_by: "u", status: "pending", reject_reason: null, error: null, decided_at: null, result_shop_id: null, created_at: "",
    payload: buildPayload(d({ name, city: city ?? "", copyFrom: 3, createWh: true, userIds: ["a"] })),
  });
  it("الملخص بالعربية والإنجليزية", () => {
    const r = req("العليا", "الرياض");
    expect(summarizePayload(r.payload, "الرئيسي", 1, false).join("|")).toContain("نسخ");
    expect(summarizePayload(r.payload, "Main", 1, true).join("|")).toContain("Copy");
  });
  it("البحث الذكي يوحّد الهمزات ويطابق الكلمات", () => {
    const r = req("فرع الأمل", "الدمام");
    expect(matchesRequest(r, "محور", "امل دمام")).toBe(true);
    expect(matchesRequest(r, "محور", "جدة")).toBe(false);
    expect(matchesRequest(r, "محور", "")).toBe(true);
  });
});
