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
    expect(visibleTabs(f, (p) => p !== "discount-rules").map((t) => t.page)).toEqual(["sales-reps", "sales-targets", "loyalty", "end-customers"]);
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
    expect(isHiddenTab("landed-cost")).toBe(true); expect(isHiddenTab("reorder")).toBe(true); expect(isHiddenTab("branch-transfer")).toBe(true); expect(isHiddenTab("goods-issue")).toBe(true);
    expect(hubActive("accounting:assets", "fixed-expenses")).toBe(true);
  });
  it("مجموعات الحسابات الجديدة: كل صفحة في عائلة واحدة والمحور ظاهر وغيره مخفي", () => {
    const hubs = ["accounting:chart", "accounting:treasury", "accounting:ledger", "accounting:integrity", "accounting:parties", "accounting:assets", "purchase-invoices"];
    for (const h of hubs) { expect(isHiddenTab(h)).toBe(false); expect(familyOf(h)).not.toBeNull(); }
    for (const t of ["accounting:opening", "bank-reconciliation", "sales-reconciliation", "accounting:trial", "accounting:statements", "accounting:period", "accounting:approvals", "accounting:audit", "supplier-payments"]) expect(isHiddenTab(t)).toBe(true);
    expect(isHiddenTab("accounting:vat")).toBe(false); expect(familyOf("accounting:vat")).toBeNull();
    expect(familyOf("accounting:dashboard")).toBeNull(); expect(familyOf("accounting:journal")).toBeNull();
  });
  it("الخزن والبنوك تضم التسويتين، وسداد الموردين ضمن المشتريات", () => {
    expect(familyOf("sales-reconciliation")!.hub).toBe("accounting:treasury");
    expect(familyOf("bank-reconciliation")!.tabs.map((t) => t.page)).toEqual(["accounting:treasury", "bank-reconciliation", "sales-reconciliation"]);
    expect(familyOf("supplier-payments")!.hub).toBe("purchase-invoices");
    expect(hubActive("purchase-invoices", "supplier-payments")).toBe(true);
  });
  it("صلاحية سداد الموردين وحدها تُظهر محور المشتريات وتوجّه إليها", () => {
    const can = (p: string) => p === "supplier-payments";
    expect(hubVisible("purchase-invoices", can)).toBe(true); expect(hubTarget("purchase-invoices", can)).toBe("supplier-payments");
  });
  it("كل صفحات الحسابات القديمة ما زالت قابلة للوصول (لا صفحة فُقدت)", () => {
    const old = ["dashboard", "journal", "chart", "opening", "parties", "treasury", "ledger", "trial", "statements", "integrity", "period", "approvals", "audit", "vat", "assets", "prepaid"].map((x) => "accounting:" + x);
    for (const k of old) { const f = familyOf(k); expect(f === null ? true : f.tabs.some((t) => t.page === k)).toBe(true); }
  });
});

import { isFolded, toggleFold } from "./navTabs";
describe("طيّ مجموعات القائمة", () => {
  it("الضغط يطوي ثم يفتح", () => {
    const a = toggleFold({}, "sales", "sales-invoice");
    expect(isFolded(a, "sales", "sales-invoice")).toBe(true);
    const b = toggleFold(a, "sales", "sales-invoice");
    expect(isFolded(b, "sales", "sales-invoice")).toBe(false);
  });
  it("أي تنقّل يلغي الطيّ تلقائيًا", () => {
    const a = toggleFold({}, "sales", "sales-invoice");
    expect(isFolded(a, "sales", "pos")).toBe(false);
  });
  it("طيّ مجموعة لا يؤثر في غيرها ولا يغيّر الخريطة الأصلية", () => {
    const base = Object.freeze({ accounting: "accounting:journal" });
    const a = toggleFold(base, "sales", "pos");
    expect(isFolded(a, "accounting", "accounting:journal")).toBe(true);
    expect(base).toEqual({ accounting: "accounting:journal" });
  });
  it("شريط المخزون: التحويل والإخراج بجانب حركة الصنف بالترتيب المعتمد", () => {
    const f = TAB_FAMILIES.find((x) => x.key === "inventory")!;
    expect(f.tabs.map((t) => t.page)).toEqual(["inventory", "item-movement", "branch-transfer", "goods-issue", "stock-in", "stock-adjustments", "reorder", "item-quality", "item-alternates", "inventory-analytics"]);
    expect(familyOf("goods-issue")?.hub).toBe("inventory");
  });
  it("المبيعات: أربعة إدخالات فقط في القائمة الجانبية وكل الصفحات تبقى تبويبات", () => {
    const hubs = ["sales-invoice", "pos", "quotation", "sales-reps"];
    for (const h of hubs) expect(isHiddenTab(h)).toBe(false);
    const hidden = ["accounting:sales-returns", "debit-note", "delivery-notes", "receipt-allocation", "installments", "accounting:sales-items", "accounting:pos-ledger", "quotation-followup", "price-lists", "end-customers", "sales-targets", "discount-rules", "loyalty"];
    for (const h of hidden) expect(isHiddenTab(h)).toBe(true);
    const keys = (k: string): string[] => TAB_FAMILIES.find((x) => x.key === k)!.tabs.map((t) => t.page);
    expect(keys("sales-docs")).toEqual(["sales-invoice", "accounting:sales-returns", "debit-note", "delivery-notes", "receipt-allocation", "installments", "accounting:sales-items"]);
    expect(keys("pos")).toEqual(["pos", "accounting:pos-ledger"]); expect(keys("quotes")).toEqual(["quotation", "quotation-followup", "price-lists"]);
  });
  it("المبيعات: من لا يملك صلاحية المحور يصله أول تبويب مسموح", () => {
    const can = (p: string): boolean => p === "debit-note" || p === "installments";
    expect(hubVisible("sales-invoice", can)).toBe(true); expect(hubTarget("sales-invoice", can)).toBe("debit-note");
    expect(hubVisible("quotation", can)).toBe(false); expect(hubActive("sales-invoice", "accounting:sales-items")).toBe(true); expect(hubActive("sales-invoice", "pos")).toBe(false);
  });
});
