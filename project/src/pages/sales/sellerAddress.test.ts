import { describe, expect, it, vi } from "vitest";

const rows: Record<string, unknown> = {};
vi.mock("../lib/supabase", () => ({
  supabase: { from: (t: string) => { const q: Record<string, unknown> = {}; const chain = { select: () => chain, eq: () => chain, not: () => chain, order: () => chain, limit: () => Promise.resolve({ data: [] }), maybeSingle: () => Promise.resolve({ data: rows[t] ?? null }) }; return Object.assign(q, chain); } },
}));
import { fetchPrintOrg } from "./salesInvoiceApi";

describe("عنوان البائع للطباعة", () => {
  it("يرجع للعنوان الوطني عند فراغ address", async () => {
    rows.organizations = { name: "م", legal_name: "شركة", tax_number: "300000000000003", country: "SA" };
    rows.shops = { shop_name: "ف", address: " ", street_name: "شارع 1", building_number: "1234", district: "الحمراء", city: "جدة", logo_url: null };
    const o = await fetchPrintOrg(1, 5);
    expect(o.address).toBe("شارع 1، 1234، الحمراء، جدة"); expect(o.tax_number).toBe("300000000000003"); expect(o.name).toBe("شركة");
  });
  it("address الصريح يغلب", async () => {
    rows.shops = { shop_name: "ف", address: "الرياض - العليا", street_name: "ش", city: "جدة" };
    expect((await fetchPrintOrg(1, 5)).address).toBe("الرياض - العليا");
  });
  it("لا عنوان إطلاقًا → null", async () => {
    rows.shops = { shop_name: "ف", address: null };
    expect((await fetchPrintOrg(1, 5)).address).toBeNull();
  });
});
