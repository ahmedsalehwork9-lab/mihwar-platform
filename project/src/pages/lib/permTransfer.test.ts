import { describe, it, expect } from "vitest";
import { canTransferAction, pageDef, PAGE_IDS, type Access } from "./permModel";

const A = (pages: string[] | null, actions: Access["actions"], isAdmin = false) => ({ pages, actions, isAdmin });

describe("canTransferAction", () => {
  it("الصفحة معرّفة بإجراءات مستقلة", () => {
    expect(PAGE_IDS).toContain("branch-transfer");
    expect(pageDef("branch-transfer")?.actions).toEqual(["create", "approve", "delete", "export"]);
  });
  it("الأدمن والوصول الكامل يسمحان بكل شيء", () => {
    expect(canTransferAction(A(["x"], {}, true), "delete")).toBe(true);
    expect(canTransferAction(A(null, null), "approve")).toBe(true);
  });
  it("مدخل مستقل: يحترم الإجراءات المحددة فقط", () => {
    const a = A(["branch-transfer"], { "branch-transfer": ["approve", "export"] });
    expect(canTransferAction(a, "approve")).toBe(true);
    expect(canTransferAction(a, "create")).toBe(false);
    expect(canTransferAction(a, "delete")).toBe(false);
  });
  it("حساب قديم بلا مدخل مستقل: يرجع لصلاحية المخزون", () => {
    const a = A(["inventory"], { inventory: ["create", "export"] });
    expect(canTransferAction(a, "create")).toBe(true);
    expect(canTransferAction(a, "approve")).toBe(true);
    expect(canTransferAction(a, "delete")).toBe(false);
  });
  it("بلا أي صفحة ذات صلة: ممنوع", () => {
    expect(canTransferAction(A(["pos"], null), "create")).toBe(false);
  });
});
