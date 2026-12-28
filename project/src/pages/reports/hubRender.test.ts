import { describe, expect, it, vi } from "vitest";
import * as React from "react";
import { createElement } from "react";
import { renderToString } from "react-dom/server";

vi.mock("../lib/supabase", () => ({ supabase: {} }));
vi.mock("../../context/AuthContext", () => ({ useAuth: () => ({ permissions: null, ownedShopId: 72, branches: [{ id: 72, name: "الثقبة" }, { id: 73, name: "دلة" }] }) }));
vi.mock("../lib/cafeExports", () => ({ EXPORTERS: {}, exportConsolidated: async () => ({ ok: true, rows: 0 }) }));

(globalThis as unknown as { React: typeof React }).React = React; // JSX كلاسيكي في بيئة الاختبار

describe("ReportsHubPage first render", () => {
  it("renders the dashboard shell: sidebar, filters and loading KPIs", async () => {
    const { LanguageProvider } = await import("../../context/LanguageContext");
    const { default: Page } = await import("../ReportsHubPage");
    const html = renderToString(createElement(LanguageProvider, null, createElement(Page, { setPage: () => undefined })));
    for (const id of ["hub-page", "hub-side", "hub-filters", "hub-head", "hub-search", "hk-revenue", "hk-low", "hub-branch"]) expect(html).toContain(id);
    expect(html).toContain("hub-side-financial");
    expect(html).not.toContain("hub-row-pnl"); // القائمة لا تظهر في اللوحة العامة
  });
});
