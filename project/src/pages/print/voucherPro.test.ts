import { describe, expect, it } from "vitest";
import { buildDocHTML, DOC_KINDS, sampleDoc, type DocKind } from "./docTemplates";
import { lineTotals, splitAccount } from "./voucherPro";
import { DEFAULT_PREFS, isDefaultPrefs, validPrefs, type PrintPrefs } from "../branchSettings/printPrefs";
import type { PrintOrg } from "../sales/salesInvoiceApi";

const org: PrintOrg = { name: "منشأة الاختبار", tax_number: "310122393500003", commercial_registration: "1010", phone: "0500000000", address: "الرياض", logo_url: null };
const PRO: PrintPrefs = { ...DEFAULT_PREFS, docStyle: "pro" };
const VOUCHERS: DocKind[] = ["journal_voucher", "receipt_voucher", "payment_voucher"];

describe("voucherPro — لا كسر", () => {
  it("الافتراضي كلاسيكي: ناتج كل المستندات بلا أي أثر للقالب المتطور", () => {
    for (const m of DOC_KINDS) for (const ui of ["ar", "en"] as const) {
      const h = buildDocHTML(sampleDoc(m.kind, ui === "ar", "SAR"), org, ui, DEFAULT_PREFS);
      expect(h).not.toContain("vp-"); expect(h).not.toContain('data-style="pro"');
    }
  });
  it("تصميم pro لا يمس الفواتير وأوامر الشراء (items)", () => {
    for (const m of DOC_KINDS.filter((x) => x.layout === "items")) {
      const a = buildDocHTML(sampleDoc(m.kind, true, "SAR"), org, "ar", PRO); const b = buildDocHTML(sampleDoc(m.kind, true, "SAR"), org, "ar", DEFAULT_PREFS);
      expect(a).toBe(b);
    }
  });
  it("الإيصال الحراري 80mm يبقى كلاسيكيًا حتى مع pro", () => {
    const h = buildDocHTML(sampleDoc("receipt_voucher", true, "SAR"), org, "ar", { ...PRO, paper: "80mm" });
    expect(h).not.toContain("vp-");
  });
  it("التفضيلات: pro يُحفظ، وغيره يسقط، والافتراضي يبقى افتراضيًا", () => {
    expect(validPrefs({ ...DEFAULT_PREFS, docStyle: "pro" })?.docStyle).toBe("pro");
    expect(validPrefs({ ...DEFAULT_PREFS, docStyle: "x" })).toEqual(DEFAULT_PREFS);
    expect(validPrefs(DEFAULT_PREFS)).toEqual(DEFAULT_PREFS);
    expect(isDefaultPrefs(DEFAULT_PREFS)).toBe(true); expect(isDefaultPrefs(PRO)).toBe(false);
    expect(isDefaultPrefs({ ...DEFAULT_PREFS, docStyle: undefined })).toBe(true);
  });
});

describe("voucherPro — المحتوى", () => {
  for (const k of VOUCHERS) for (const ui of ["ar", "en"] as const) it(`${k}/${ui}: هيكل متطور + قواعد الطباعة الموحّدة`, () => {
    const h = buildDocHTML(sampleDoc(k, ui === "ar", "SAR"), org, ui, PRO);
    expect(h).toContain('data-style="pro"'); expect(h).toContain(`data-doc="${k}"`); expect(h).toContain("data-print-header");
    expect(h).toContain("@page{size:A4;margin:12mm}"); expect(h).toContain(ui === "ar" ? 'dir="rtl"' : 'dir="ltr"');
    expect(h).toContain("vp-head"); expect(h).toContain("vp-sig"); expect(h).toContain("2026-0001");
    if (k === "journal_voucher" || h.includes("vp-t")) expect(h).toContain(".vp-t .items-wrap tr.fill{display:none}"); // صف التعبئة مخفي فلا يتمدد الجدول
  });
  it("السند يعرض المبلغ كتابةً والقيد المحاسبي ومؤشر التوازن", () => {
    const d = sampleDoc("receipt_voucher", true, "SAR"); d.lines = [{ account: "1101 · الصندوق", debit: 1500, credit: 0 }, { account: "1103 العملاء", debit: 0, credit: 1500 }];
    const h = buildDocHTML(d, org, "ar", PRO);
    expect(h).toContain("فقط ألف وخمسمائة ريال"); expect(h).toContain("القيد المحاسبي"); expect(h).toContain("متوازن ✓");
    expect(h).toContain('class="vp-code"'); expect(h).toContain("1,500.00");
  });
  it("القيد غير المتوازن يُعلَّم مع الفرق", () => {
    const d = sampleDoc("journal_voucher", false, "SAR"); d.lines = [{ account: "1101 Cash", debit: 10, credit: 0 }, { account: "4100 Sales", debit: 0, credit: 4 }];
    const h = buildDocHTML(d, org, "en", PRO); expect(h).toContain("UNBALANCED"); expect(h).toContain("6.00"); expect(h).not.toContain("Balanced ✓");
  });
  it("القيد لا يطبع المبلغ كتابةً (كالكلاسيكي) ومسودة تُختم", () => {
    const d = sampleDoc("journal_voucher", false, "SAR"); d.draft = true;
    const h = buildDocHTML(d, org, "en", PRO); expect(h).not.toContain("Amount in words"); expect(h).toContain("vp-stamp");
  });
  it("ثنائي اللغة وتهريب HTML", () => {
    const d = sampleDoc("payment_voucher", true, "SAR"); d.partyName = '<img src=x onerror=alert(1)>'; d.description = "<script>x</script>";
    const h = buildDocHTML(d, org, "ar", { ...PRO, docLang: "bi" });
    expect(h).not.toContain("<img src=x"); expect(h).not.toContain("<script>x"); expect(h).toContain("سند صرف / Payment Voucher");
  });
  it("30 سطرًا = 30 صفًا بلا تعبئة", () => {
    const d = sampleDoc("journal_voucher", false, "SAR"); d.lines = Array.from({ length: 30 }, (_, i) => ({ account: `${1000 + i} Acc`, debit: i % 2 ? 0 : 5, credit: i % 2 ? 5 : 0 }));
    expect(buildDocHTML(d, org, "en", PRO).match(/<tr><td class="" style="text-align:center">\d+<\/td>/g)?.length).toBe(30);
  });
});

describe("voucherPro — أدوات", () => {
  it("splitAccount", () => {
    expect(splitAccount("1101 الصندوق")).toEqual({ code: "1101", name: "الصندوق" });
    expect(splitAccount("1101 · الصندوق")).toEqual({ code: "1101", name: "الصندوق" });
    expect(splitAccount("210101-مورد")).toEqual({ code: "210101", name: "مورد" });
    expect(splitAccount("الصندوق")).toEqual({ code: "", name: "الصندوق" });
    expect(splitAccount("")).toEqual({ code: "", name: "" });
  });
  it("lineTotals يقرّب لهللة ويتحمّل الكسور", () => {
    expect(lineTotals([{ debit: 0.1, credit: 0 }, { debit: 0.2, credit: 0 }, { debit: 0, credit: 0.3 }]).balanced).toBe(true);
    expect(lineTotals([{ debit: 10, credit: 0 }, { debit: 0, credit: 9.99 }])).toMatchObject({ diff: 0.01, balanced: false });
  });
});
