import { describe, it, expect, vi } from "vitest";
vi.mock("../lib/supabase", () => ({ supabase: {} }));
import { buildDeliveryNoteHTML, type DeliveryPrintData } from "./deliveryNote";
import { DEFAULT_PREFS } from "../branchSettings/printPrefs";

const org = { name: "منشأة <اختبار>", tax_number: "3000", commercial_registration: null, phone: null, address: null, logo_url: null };
const d: DeliveryPrintData = { number: "DN-2026-0001", date: "2026-12-23", invoiceNo: "INV-5", customer: "عميل & شركاه", items: [{ code: "A1", description: "فلتر <b>", unit: "قطعة", qty: 2, invoiced: 5, before: 1 }] };
describe("buildDeliveryNoteHTML", () => {
  it("يعرض الكميات بلا أي أسعار ويهرّب النص", () => {
    const h = buildDeliveryNoteHTML(d, org, "ar", { ...DEFAULT_PREFS, docLang: "ar" });
    expect(h).toContain("مذكرة تسليم"); expect(h).toContain("DN-2026-0001"); expect(h).toContain("&lt;b&gt;"); expect(h).toContain("عميل &amp; شركاه");
    expect(h).not.toMatch(/سعر الوحدة|Unit price|الضريبة|VAT amount/); expect(h).not.toContain("CANCELLED");
  });
  it("الإنجليزي والثنائي والرصيد والإلغاء", () => {
    const en = buildDeliveryNoteHTML({ ...d, showBalance: true, cancelled: true }, org, "en", { ...DEFAULT_PREFS, docLang: "en" });
    expect(en).toContain("Delivery Note"); expect(en).toContain("Delivered before"); expect(en).toContain("CANCELLED"); expect(en).toContain('dir="ltr"');
    const bi = buildDeliveryNoteHTML(d, org, "ar", { ...DEFAULT_PREFS, docLang: "bi" });
    expect(bi).toContain("مذكرة تسليم / Delivery Note");
  });
  it("خانتا توقيع", () => expect((buildDeliveryNoteHTML(d, org, "ar", { ...DEFAULT_PREFS, docLang: "ar" }).match(/الاسم \/ التوقيع/g) ?? []).length).toBe(2));
});
