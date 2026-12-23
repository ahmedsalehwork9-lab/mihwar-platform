import { describe, it, expect } from "vitest";
import { canDo, pageDef, PAGE_IDS } from "./permModel";

describe("صلاحية مذكرات التسليم", () => {
  it("معرّفة بثلاثة إجراءات وبتسميات", () => {
    const d = pageDef("delivery-notes")!; expect(d.actions).toEqual(["create", "delete", "export"]); expect(PAGE_IDS).toContain("delivery-notes"); expect(d.labels?.delete?.ar).toContain("إلغاء");
  });
  it("الأدمن والحساب القديم نعم؛ المحدَّد الصفحات بدونها لا", () => {
    expect(canDo({ pages: null, actions: null, isAdmin: true }, "delivery-notes", "create")).toBe(true);
    expect(canDo({ pages: null, actions: null }, "delivery-notes", "delete")).toBe(true);
    expect(canDo({ pages: ["sales-invoice"], actions: null }, "delivery-notes", "create")).toBe(false);
  });
  it("إنشاء بلا إلغاء، والقراءة فقط تطبع ولا تنشئ", () => {
    const a = { pages: ["delivery-notes"], actions: { "delivery-notes": ["create" as const, "export" as const] } };
    expect(canDo(a, "delivery-notes", "create")).toBe(true); expect(canDo(a, "delivery-notes", "delete")).toBe(false);
    expect(canDo({ ...a, readOnly: true }, "delivery-notes", "create")).toBe(false); expect(canDo({ ...a, readOnly: true }, "delivery-notes", "export")).toBe(true);
  });
});
