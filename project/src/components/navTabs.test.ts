import { describe, expect, it } from "vitest";
import { TAB_FAMILIES, familyOf, navKey, hubActive, hubTarget, hubVisible, isHiddenTab, visibleTabs } from "./navTabs";

const all = () => true;
describe("navTabs", () => {
  it("لا صفحة تنتمي لعائلتين", () => {
    const seen = new Set<string>();
    for (const f of TAB_FAMILIES) for (const t of f.tabs) { expect(seen.has(t.page)).toBe(false); seen.add(t.page); }
  });
  it("المحور تبويب في عائلته", () => { for (const f of TAB_FAMILIES) expect(f.tabs.some((t) => t.page === f.hub)).toBe(true); });
  it("الصفحات غير المحورية تُخفى من القائمة والمحور لا", () => {
    expect(isHiddenTab("business-analytics")).toBe(true); expect(isHiddenTab("reports-center")).toBe(false);
    expect(isHiddenTab("sales-targets")).toBe(true); expect(isHiddenTab("sales-reps")).toBe(false);
    expect(isHiddenTab("sales-reconciliation")).toBe(true); expect(isHiddenTab("pos")).toBe(false); expect(isHiddenTab(undefined)).toBe(false);
  });
  it("التبويبات تُفلتر بالصلاحية", () => {
    const f = familyOf("sales-reps")!;
    expect(visibleTabs(f, (p) => p !== "discount-rules").map((t) => t.page)).toEqual(["sales-reps", "sales-targets", "loyalty"]);
  });
  it("المحور يظهر إن سُمحت أي صفحة من العائلة، ووجهته أول تبويب مسموح", () => {
    const can = (p: string) => p === "sales-targets";
    expect(hubVisible("sales-reps", can)).toBe(true); expect(hubTarget("sales-reps", can)).toBe("sales-targets");
    expect(hubVisible("sales-reps", () => false)).toBe(false); expect(hubTarget("sales-reps", all)).toBe("sales-reps");
  });
  it("المحور نشط عند الوقوف على أي تبويب من عائلته فقط", () => {
    expect(hubActive("reports-center", "report-builder")).toBe(true);
    expect(hubActive("reports-center", "sales-reps")).toBe(false);
    expect(hubActive("inventory", "inventory")).toBe(true);
  });
  it("مفتاح الموضع يميّز أقسام الحسابات", () => {
    expect(navKey("accounting", "assets")).toBe("accounting:assets");
    expect(navKey("accounting")).toBe("accounting:journal");
    expect(navKey("inventory", "assets")).toBe("inventory");
  });
  it("العائلات الجديدة", () => {
    expect(isHiddenTab("party-import")).toBe(true); expect(isHiddenTab("accounting:parties")).toBe(false);
    expect(isHiddenTab("accounting:prepaid")).toBe(true); expect(isHiddenTab("fixed-expenses")).toBe(true);
    expect(isHiddenTab("landed-cost")).toBe(true); expect(isHiddenTab("reorder")).toBe(true); expect(isHiddenTab("branch-transfer")).toBe(false);
    expect(hubActive("accounting:assets", "fixed-expenses")).toBe(true);
  });
});
