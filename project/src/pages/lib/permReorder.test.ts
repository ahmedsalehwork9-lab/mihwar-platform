import { describe, expect, it } from "vitest";
import { canDo, pageDef, sanitize } from "./permModel";

describe("reorder permission page", () => {
  it("is defined with only create (submit) and approve (convert to PO)", () => {
    const d = pageDef("reorder"); expect(d?.actions).toEqual(["create", "approve"]); expect(d?.labels?.create?.ar).toContain("إنشاء"); expect(d?.labels?.approve?.ar).toContain("اعتماد");
  });
  it("sanitize drops actions the page does not define", () => {
    const a = sanitize(["reorder", "inventory"], { reorder: ["create", "edit", "delete", "approve"] });
    expect(a.actions?.reorder).toEqual(["create", "approve"]);
  });
  it("branch-level users: create without approve, and admin always allowed", () => {
    const acc = { pages: ["reorder"], actions: { reorder: ["create"] as ("create" | "approve")[] } };
    expect(canDo(acc, "reorder", "create")).toBe(true); expect(canDo(acc, "reorder", "approve")).toBe(false);
    expect(canDo({ ...acc, isAdmin: true }, "reorder", "approve")).toBe(true); expect(canDo({ ...acc, readOnly: true }, "reorder", "create")).toBe(false);
  });
});
