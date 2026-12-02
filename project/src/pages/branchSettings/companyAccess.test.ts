import { describe, expect, it } from "vitest";
import { canManageLocalization, defaultTab, visibleTabs } from "./companyAccess";

const TABS = [{ id: "company" }, { id: "basic" }, { id: "warehouses" }, { id: "print" }];

describe("device tracking tab is platform-admin only", () => {
  const T = [{ id: "basic" }, { id: "devices" }, { id: "print" }];
  it("hidden from establishment users, shown to the admin", () => {
    expect(visibleTabs(T, false).map((t) => t.id)).toEqual(["basic", "print"]);
    expect(visibleTabs(T, undefined).map((t) => t.id)).toEqual(["basic", "print"]);
    expect(visibleTabs(T, true).map((t) => t.id)).toEqual(["basic", "devices", "print"]);
  });
});

describe("company localization access", () => {
  it("only the platform admin may manage localization", () => {
    expect(canManageLocalization(true)).toBe(true);
    expect(canManageLocalization(false)).toBe(false);
    expect(canManageLocalization(undefined)).toBe(false);
    expect(canManageLocalization(null)).toBe(false);
  });
  it("the Company tab is hidden from everyone else and the other tabs are untouched", () => {
    expect(visibleTabs(TABS, true).map((t) => t.id)).toEqual(["company", "basic", "warehouses", "print"]);
    expect(visibleTabs(TABS, false).map((t) => t.id)).toEqual(["basic", "warehouses", "print"]);
    expect(visibleTabs(TABS, undefined).map((t) => t.id)).toEqual(["basic", "warehouses", "print"]);
  });
  it("default tab is never the hidden one", () => {
    expect(defaultTab(true)).toBe("company");
    expect(defaultTab(false)).toBe("basic");
    expect(defaultTab(undefined)).toBe("basic");
  });
});
