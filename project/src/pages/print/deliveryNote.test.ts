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

describe("buildDeliveryNoteHTML — موقع الرف", () => {
  const pp = { ...DEFAULT_PREFS, docLang: "ar" as const };
  const mk = (shelves: (string | null)[]): DeliveryPrintData => ({ ...d, items: shelves.map((s, k) => ({ code: `C${k}`, description: `صنف${k}`, unit: "قطعة", qty: 1, shelf: s })) });
  it("بلا أي رف: لا عمود ولا إعادة ترتيب", () => {
    const h = buildDeliveryNoteHTML(mk([null, null]), org, "ar", pp);
    expect(h).not.toContain("الرف"); expect(h.indexOf("صنف0")).toBeLessThan(h.indexOf("صنف1"));
  });
  it("مع رف: عمود «الرف» والأسطر مرتبة طبيعيًا والبلا رف آخرًا", () => {
    const h = buildDeliveryNoteHTML(mk([null, "A-10", "A-2"]), org, "ar", pp);
    expect(h).toContain("الرف");
    const p = (s: string) => h.indexOf(s);
    expect(p("صنف2")).toBeLessThan(p("صنف1")); expect(p("صنف1")).toBeLessThan(p("صنف0"));
    expect(h).toContain("A-2"); expect(h).toContain("A-10");
  });
  it("الإنجليزي يسمّي العمود Shelf", () => {
    expect(buildDeliveryNoteHTML(mk(["B-1"]), org, "en", { ...DEFAULT_PREFS, docLang: "en" })).toContain("Shelf");
  });
});
