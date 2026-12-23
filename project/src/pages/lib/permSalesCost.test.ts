import { describe, it, expect } from "vitest";
import { canDo, pageDef, PAGE_IDS } from "./permModel";

describe("صلاحية التكلفة والهامش في المبيعات", () => {
  it("معرّفة بإجراءين فقط", () => { expect(pageDef("sales-cost")?.actions).toEqual(["export", "edit"]); expect(PAGE_IDS).toContain("sales-cost"); });
  it("الأدمن والحساب القديم (بلا قيود) نعم", () => {
    expect(canDo({ pages: null, actions: null, isAdmin: true }, "sales-cost", "export")).toBe(true);
    expect(canDo({ pages: null, actions: null }, "sales-cost", "edit")).toBe(true);
  });
  it("مستخدم بصفحات محددة بلا sales-cost: لا يرى التكلفة", () => {
    expect(canDo({ pages: ["sales-invoice"], actions: null }, "sales-cost", "export")).toBe(false);
  });
  it("العرض بلا تعديل، والعرض متاح في وضع القراءة فقط", () => {
    const a = { pages: ["sales-cost"], actions: { "sales-cost": ["export" as const] } };
    expect(canDo(a, "sales-cost", "export")).toBe(true);
    expect(canDo(a, "sales-cost", "edit")).toBe(false);
    expect(canDo({ ...a, readOnly: true }, "sales-cost", "export")).toBe(true);
  });
});
