import { describe, it, expect } from "vitest";
import { applyLevel, detectRole, levelActions, levelOf, levelsAvailable, rolePreset } from "./accessLevels";
import { PAGE_IDS } from "./permModel";
describe("accessLevels (Odoo-style)", () => {
  it("level → actions", () => {
    expect(levelActions("sales-invoice", "none")).toEqual([]); expect(levelActions("sales-invoice", "reader")).toEqual(["export"]);
    expect(levelActions("sales-invoice", "user")).toEqual(["create", "edit", "export"]); expect(levelActions("sales-invoice", "admin")).toEqual(["create", "edit", "delete", "approve", "export"]);
  });
  it("user level never includes delete/approve", () => { for (const p of PAGE_IDS) { const a = levelActions(p, "user"); expect(a).not.toContain("delete"); expect(a).not.toContain("approve"); } });
  it("available levels drop duplicates (dashboard has no actions; pos has create/export only)", () => {
    expect(levelsAvailable("dashboard")).toEqual(["none", "reader"]); expect(levelsAvailable("pos")).toEqual(["none", "reader", "user"]); expect(levelsAvailable("sales-invoice")).toEqual(["none", "reader", "user", "admin"]);
  });
  it("applyLevel + levelOf round-trip; none removes the page", () => {
    let s = { pages: [] as string[], actions: {} as Record<string, never[]> } as unknown as { pages: string[]; actions: Record<string, never[]> };
    for (const l of ["reader", "user", "admin"] as const) { const r = applyLevel(s.pages, s.actions, "sales-invoice", l); expect(levelOf(r.pages, r.actions, "sales-invoice")).toEqual({ level: l, custom: false }); }
    const r = applyLevel(["sales-invoice"], { "sales-invoice": ["create", "edit", "export"] }, "sales-invoice", "none"); expect(r.pages).toEqual([]); expect(levelOf(r.pages, r.actions, "sales-invoice").level).toBe("none");
  });
  it("odd action sets show as custom, nothing lost", () => {
    const r = levelOf(["sales-invoice"], { "sales-invoice": ["create", "delete"] }, "sales-invoice"); expect(r.custom).toBe(true);
  });
  it("role presets: settings page only for admin role; detectRole inverts them", () => {
    expect(rolePreset("light").pages).not.toContain("shop-settings"); expect(rolePreset("user").pages).not.toContain("shop-settings"); expect(rolePreset("admin").pages).toContain("shop-settings");
    for (const r of ["light", "user", "admin"] as const) { const p = rolePreset(r); expect(detectRole(p.pages, p.actions)).toBe(r); }
    const p = rolePreset("user"); const x = applyLevel(p.pages, p.actions, "pos", "reader"); expect(detectRole(x.pages, x.actions)).toBeNull();
  });
  it("scoped presets: only the scope pages, role detected inside the scope", () => {
    const scope = ["dashboard", "pos", "sales-invoice"]; const p = rolePreset("user", scope);
    expect(p.pages).toEqual(scope); expect(p.actions["pos"]).toEqual(["create", "export"]); expect(Object.keys(p.actions)).toEqual(scope);
    expect(detectRole(p.pages, p.actions, scope)).toBe("user"); expect(detectRole(["dashboard"], { dashboard: [] }, scope)).toBeNull();
  });
});
