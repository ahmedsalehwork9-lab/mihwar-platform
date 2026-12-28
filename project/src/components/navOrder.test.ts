import React from "react";
import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("../pages/lib/supabase", () => ({ supabase: {} }));
import { TAB_FAMILIES } from "./navTabs";

type LayoutMod = typeof import("./Layout");
let NAV_SEC_OF: LayoutMod["NAV_SEC_OF"], NAV_SEC_TITLE: LayoutMod["NAV_SEC_TITLE"], operationsChildKeys: LayoutMod["operationsChildKeys"], operationsNavOrder: LayoutMod["operationsNavOrder"];

beforeAll(async () => {
  (globalThis as { React?: unknown }).React = React; // Layout يستعمل JSX الكلاسيكي
  ({ NAV_SEC_OF, NAV_SEC_TITLE, operationsChildKeys, operationsNavOrder } = await import("./Layout"));
});

describe("ترتيب القائمة الجانبية", () => {
  it("الإدخالات الرئيسية بالترتيب المعتمد", () => {
    expect(operationsNavOrder()).toEqual([
      "dashboard", "sales", "purchases", "inventory", "search", "orders",
      "accounting", "zatca", "reports", "office", "data-export", "alerts", "shop-settings", "branch-requests",
    ]);
  });
  it("لا إدخال مكرر ولكل إدخال مقطع", () => {
    const o = operationsNavOrder();
    expect(new Set(o).size).toBe(o.length);
    for (const k of o) expect(NAV_SEC_OF[k], k).toBeDefined();
  });
  it("المقاطع متجاورة (لا يتكرر عنوان مقطع)", () => {
    const seq = operationsNavOrder().map((k) => NAV_SEC_OF[k]);
    const collapsed = seq.filter((s, i) => i === 0 || s !== seq[i - 1]);
    expect(new Set(collapsed).size).toBe(collapsed.length);
    expect(collapsed).toEqual(["ops", "market", "finance", "admin"]);
    expect(NAV_SEC_TITLE.ops).toBeNull();
  });
  it("المبيعات: الفاتورة ثم نقاط البيع أولًا، والتقارير في الآخر", () => {
    const k = operationsChildKeys("sales");
    expect(k.slice(0, 2)).toEqual(["sales-invoice", "pos"]);
    expect(k.slice(-2)).toEqual(["sales-items", "pos-ledger"]);
    expect(k).toHaveLength(17);
  });
  it("المشتريات: أوامر الشراء قبل الفواتير", () => {
    const k = operationsChildKeys("purchases");
    expect(k.indexOf("purchase-orders")).toBeLessThan(k.indexOf("purchase-invoices"));
  });
  it("الحسابات: الإعداد المحاسبي في الآخر ولوحة التحكم أولًا", () => {
    const k = operationsChildKeys("accounting");
    expect(k[0]).toBe("dashboard");
    expect(k.slice(-2)).toEqual(["chart", "opening"]);
    expect(k).toHaveLength(20);
  });
  it("كل صفحة كانت موجودة ما زالت موجودة مرة واحدة", () => {
    for (const g of ["sales", "purchases", "inventory", "accounting", "reports"]) {
      const k = operationsChildKeys(g);
      expect(new Set(k).size, g).toBe(k.length);
    }
    expect(operationsChildKeys("inventory")).toHaveLength(13);
    expect(operationsChildKeys("reports")).toHaveLength(10);
  });
  it("محاور العائلات تبقى ضمن مجموعاتها", () => {
    const all = ["sales", "purchases", "inventory", "accounting", "reports"].flatMap((g) => operationsChildKeys(g));
    for (const f of TAB_FAMILIES) {
      const hubKey = f.hub.startsWith("accounting:") ? f.hub.slice(11) : f.hub;
      expect(all, f.key).toContain(hubKey);
    }
  });
});
