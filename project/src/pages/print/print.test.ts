import { describe, expect, it } from "vitest";
import { amountInWords, wordsCurrency, knownCurrency, integerToArabic, integerToEnglish, toMinor } from "./tafqeet";
import { printFooterHTML, printHeaderHTML } from "./brandPrint";
import { DEFAULT_PREFS } from "../branchSettings/printPrefs";
import { zatcaBase64, zatcaBytes, isSaudiVatNumber, zatcaQrHTML } from "./zatca";
import { DEFAULT_VAT_RATE, effectiveRate, splitInclusive, vatOf } from "./vat";
import { buildInvoiceHTML } from "../sales/salesInvoicePrint";
import { buildDocHTML, DOC_KINDS, sampleDoc } from "./docTemplates";
import { buildReportHTML, LANDSCAPE_COLS } from "../accounting/shared/printReport";
import { statementHtml, openPrint as _op } from "../accounting/treasury/print";
import { qrAllowed } from "./zatca";
import { buildPurchaseInvoiceHTML } from "../purchases/print/purchasePrint";
import { legacyDocumentHTML } from "./printCore";
import { qrDataUrl } from "./zatca";
import { generateVerificationQR } from "../orders/utils/generateVerificationQR";
import { buildSalesReturnHTML } from "../sales/salesReturnPrint";
import type { GLSalesInvoice, GLSalesReturn } from "../lib/accountingDb";
import type { PrintOrg } from "../sales/salesInvoiceApi";

describe("tafqeet (Arabic)", () => {
  const ar = (n: number): string => amountInWords(n, "SAR", "ar");
  it("basic values", () => {
    expect(ar(1)).toBe("فقط ريال سعودي واحد لا غير");
    expect(ar(2)).toBe("فقط ريالان سعوديان لا غير");
    expect(ar(3)).toBe("فقط ثلاثة ريالات سعودية لا غير");
    expect(ar(11)).toBe("فقط أحد عشر ريالاً سعودياً لا غير");
    expect(ar(100)).toBe("فقط مائة ريالاً سعودياً لا غير".replace("مائة ريالاً سعودياً", "مائة ريالاً سعودياً"));
  });
  it("composite + halalas", () => {
    expect(ar(1234.5)).toBe("فقط ألف ومائتان وأربعة وثلاثون ريالاً سعودياً وخمسون هللة لا غير");
    expect(ar(0.75)).toBe("فقط خمس وسبعون هللة لا غير");
    expect(ar(0.01)).toBe("فقط هللة واحدة لا غير");
    expect(ar(2000)).toBe("فقط ألفان ريالاً سعودياً لا غير".replace("ألفان ريالاً سعودياً", "ألفان ريالاً سعودياً"));
  });
  it("scales", () => {
    expect(integerToArabic(1000)).toBe("ألف");
    expect(integerToArabic(2000)).toBe("ألفان");
    expect(integerToArabic(3000)).toBe("ثلاثة آلاف");
    expect(integerToArabic(11000)).toBe("أحد عشر ألفاً");
    expect(integerToArabic(100000)).toBe("مائة ألف");
    expect(integerToArabic(1000000)).toBe("مليون");
    expect(integerToArabic(2500000)).toBe("مليونان وخمسمائة ألف");
  });
  it("rounding is exact in halalas", () => {
    expect(toMinor(1.005)).toBe(101);
    expect(toMinor(19.99)).toBe(1999);
    expect(toMinor(0.1 + 0.2)).toBe(30);
  });
  it("rejects out of range", () => {
    expect(() => integerToArabic(1e12)).toThrow();
  });
});

describe("tafqeet (English)", () => {
  it("works", () => {
    expect(amountInWords(1234.5, "SAR", "en")).toBe("One thousand two hundred thirty-four Saudi Riyals and fifty Halalas only");
    expect(amountInWords(1, "SAR", "en")).toBe("One Saudi Riyal only");
    expect(integerToEnglish(1000000)).toBe("one million");
  });
});

describe("VAT central", () => {
  it("default 15 and helpers", () => {
    expect(DEFAULT_VAT_RATE).toBe(15);
    expect(vatOf(100)).toBe(15);
    expect(splitInclusive(115)).toEqual({ net: 100, vat: 15 });
    expect(effectiveRate(5)).toBe(5);
    expect(effectiveRate(0)).toBe(0);
    expect(effectiveRate(null)).toBe(15);
    expect(effectiveRate(Number.NaN)).toBe(15);
  });
});

describe("ZATCA phase 1 TLV", () => {
  const sample = { seller: "Bobs Records", vatNumber: "310122393500003", timestamp: "2022-04-25T15:30:00Z", total: 1000, vat: 150 };
  it("matches the independently computed reference", () => {
    expect(zatcaBase64(sample)).toBe("AQxCb2JzIFJlY29yZHMCDzMxMDEyMjM5MzUwMDAwMwMUMjAyMi0wNC0yNVQxNTozMDowMFoEBzEwMDAuMDAFBjE1MC4wMA==");
  });
  it("tags 1..5 in order, UTF-8 Arabic seller length in bytes", () => {
    const b = zatcaBytes({ ...sample, seller: "مؤسسة" });
    expect(b[0]).toBe(1);
    expect(b[1]).toBe(new TextEncoder().encode("مؤسسة").length);
  });
  it("vat number check", () => {
    expect(isSaudiVatNumber("310122393500003")).toBe(true);
    expect(isSaudiVatNumber("123")).toBe(false);
  });
  it("renders an svg, and nothing when seller data is missing", () => {
    expect(zatcaQrHTML(sample)).toContain("<svg");
    expect(zatcaQrHTML({ ...sample, vatNumber: "" })).toBe("");
    expect(zatcaQrHTML(null)).toBe("");
  });
});

const org: PrintOrg = { name: "مؤسسة الاختبار", tax_number: "310122393500003", commercial_registration: "1010", phone: "0500000000", email: "a@b.com", country: "SA", address: "الرياض", logo_url: null };
const mkInv = (n: number): GLSalesInvoice => {
  const items = Array.from({ length: n }, (_, i) => ({ description: `صنف ${i + 1}`, product_code: `P${i}`, qty: 2, unit_price: 10, line_total: 20 }));
  return { id: 1, organization_id: 1, branch_id: null, invoice_no: 7, invoice_year: 2026, date: "2026-11-29", party_id: null, customer_name: "عميل", payment_type: "cash", treasury_account_id: null, paid_amount: 20 * n * 1.15, subtotal: 20 * n, tax_rate: 15, tax_amount: 3 * n, tax_inclusive: false, total: 23 * n, items, notes: null, entry_id: null, status: "posted", created_at: "2026-11-29T08:00:00.123Z" } as unknown as GLSalesInvoice;
};
const ex = { paymentLabel: "نقدي", currency: "SAR" };

describe("sales invoice document", () => {
  for (const n of [1, 30]) {
    it(`renders ${n} item(s) with the unified rules`, () => {
      const h = buildInvoiceHTML(mkInv(n), org, ex, "ar");
      expect(h).toContain("@page{size:A4;margin:12mm}");
      expect(h).toContain("print-color-adjust:exact");
      expect(h).toContain("thead{display:table-header-group}");
      expect(h).toContain("break-inside:avoid");
      expect(h).toContain("#e5e5e5");
      expect(h).toContain("border:1px solid #000");
      expect(h).toContain("font-size:12pt");
      expect(h).toContain('dir="rtl"');
      expect(h.match(/<tr><td class="num">\d+<\/td><td dir="ltr"/g)?.length).toBe(n);
      expect(h).toContain("data-zatca-qr");
      expect(h).toContain("المبلغ كتابةً");
      expect(h).toContain("البريد الإلكتروني");
      expect(h).toContain("الرقم الضريبي");
      expect(h).toContain("(15%)");
      expect(h).not.toContain("api.qrserver.com");
    });
  }
  it("email is on its own line, separate from phone", () => {
    const h = buildInvoiceHTML(mkInv(1), { ...org, country: "EG" }, ex, "en"); // السعودية تُطبع بالعربية إلزامًا
    expect(h).toMatch(/Phone: <span dir="ltr">0500000000<\/span><\/div>\s*<div[^>]*>Email:/);
  });
  it("draft preview (no invoice number) has no QR", () => {
    const d = { ...mkInv(1), invoice_no: 0 } as unknown as GLSalesInvoice;
    expect(buildInvoiceHTML(d, org, ex, "ar")).not.toContain("data-zatca-qr");
  });
  it("historical rate is displayed as stored, not replaced by the central default", () => {
    const old = { ...mkInv(1), tax_rate: 5 } as unknown as GLSalesInvoice;
    expect(buildInvoiceHTML(old, org, ex, "en")).toContain("(5%)");
  });
  it("escapes HTML in item names", () => {
    const x = mkInv(1); (x.items as unknown as Array<{ description: string }>)[0].description = "<img src=x onerror=alert(1)>";
    const h = buildInvoiceHTML(x, org, ex, "en");
    expect(h).not.toContain("<img src=x");
    expect(h).toContain("&lt;img");
  });
  it("English layout is LTR with English words", () => {
    const h = buildInvoiceHTML(mkInv(1), { ...org, country: "EG" }, ex, "en");
    expect(h).toContain('dir="ltr"');
    expect(h).toContain("Amount in words");
    expect(h).toContain("Saudi Riyals");
  });
});

describe("sales return document", () => {
  const r = { id: 1, organization_id: 1, branch_id: null, return_no: 3, return_year: 2026, date: "2026-11-29", original_invoice_id: 1, original_invoice_no: 7, original_invoice_year: 2026, party_id: null, customer_name: "عميل", subtotal: 100, tax_amount: 15, total: 115, items: [{ description: "صنف", qty: 1, unit_price: 100, line_total: 100 }], refund_mode: "cash", refund_account_id: null, notes: null, entry_id: null, status: "posted" } as unknown as GLSalesReturn;
  it("uses unified css, words and stored VAT", () => {
    const h = buildSalesReturnHTML(r, org, "SAR", "ar");
    expect(h).toContain("@page{size:A4;margin:12mm}");
    expect(h).toContain("مائة وخمسة عشر ريالاً سعودياً");
    expect(h).toContain("(15%)");
  });
  it("prints the reason for return as a labeled row (credit note requirement)", () => {
    const h = buildSalesReturnHTML({ ...r, notes: "بضاعة تالفة" }, org, "SAR", "ar");
    expect(h).toContain("سبب الإرجاع"); expect(h).toContain("بضاعة تالفة");
    expect(buildSalesReturnHTML({ ...r, notes: "" }, { ...org, country: "EG" }, "SAR", "en")).toContain("Reason for return");
  });
});


describe("ZATCA is Saudi-only", () => {
  it("qrAllowed requires country SA and a VAT number", () => {
    expect(qrAllowed({ country: "SA", tax_number: "310122393500003" })).toBe(true);
    expect(qrAllowed({ country: "sa", tax_number: "310122393500003" })).toBe(true);
    expect(qrAllowed({ country: "EG", tax_number: "310122393500003" })).toBe(false);
    expect(qrAllowed({ country: null, tax_number: "310122393500003" })).toBe(false);
    expect(qrAllowed({ country: "SA", tax_number: "  " })).toBe(false);
  });
  it("sales invoice prints no QR for a non-Saudi organization", () => {
    expect(buildInvoiceHTML(mkInv(1), { ...org, country: "EG" }, ex, "ar")).not.toContain("data-zatca-qr");
    expect(buildInvoiceHTML(mkInv(1), { ...org, country: "AE" }, ex, "en")).not.toContain("data-zatca-qr");
  });
  it("docTemplates sales invoice: QR only for SA", () => {
    const d = sampleDoc("sales_invoice", false, "SAR");
    expect(buildDocHTML(d, org, "en")).toContain("data-zatca-qr");
    expect(buildDocHTML(d, { ...org, country: "EG" }, "en")).not.toContain("data-zatca-qr");
    expect(buildDocHTML(sampleDoc("quotation", false, "SAR"), org, "en")).not.toContain("data-zatca-qr");
  });
});

describe("amount in words for other currencies", () => {
  it("accepts displayed symbols and handles 3-decimal dinars exactly", () => {
    expect(amountInWords(1, "ر.س", "ar")).toBe("فقط ريال سعودي واحد لا غير");
    expect(amountInWords(1.5, "KWD", "en")).toBe("One Kuwaiti Dinar and five hundred Fils only");
    expect(amountInWords(0.001, "KWD", "ar")).toBe("فقط فلس واحد لا غير");
    expect(amountInWords(2.25, "د.ك", "ar")).toBe("فقط ديناران كويتيان ومائتان وخمسون فلساً لا غير");
    expect(amountInWords(100, "QAR", "en")).toBe("One hundred Qatari Riyals only");
    expect(amountInWords(5, "ج.م", "ar")).toBe("فقط خمسة جنيهات مصرية لا غير");
  });
  it("unknown currency yields nothing instead of a wrong sentence", () => {
    expect(amountInWords(10, "XYZ", "ar")).toBe("");
  });
});

describe("document templates (quotation / vouchers / journal)", () => {
  for (const m of DOC_KINDS) {
    it(`${m.kind}: unified rules, Arabic and English`, () => {
      for (const ui of ["ar", "en"] as const) {
        const h = buildDocHTML(sampleDoc(m.kind, ui === "ar", "SAR"), org, ui);
        expect(h).toContain("@page{size:A4;margin:12mm}");
        expect(h).toContain("#e5e5e5");
        expect(h).toContain("border:1px solid #000");
        expect(h).toContain(ui === "ar" ? 'dir="rtl"' : 'dir="ltr"');
        expect(h).toContain(`data-doc="${m.kind}"`);
        expect(h).toContain("data-print-header");
        expect(h).not.toMatch(/background:#(14304d|0B1F44|007BFF|059669)/i);
      }
    });
  }
  it("vouchers and items documents carry the amount in words; journal does not", () => {
    expect(buildDocHTML(sampleDoc("receipt_voucher", true, "SAR"), org, "ar")).toContain("فقط ألف وخمسمائة ريال");
    expect(buildDocHTML(sampleDoc("quotation", false, "SAR"), org, "en")).toContain("Amount in words");
    expect(buildDocHTML(sampleDoc("journal_voucher", false, "SAR"), org, "en")).not.toContain("Amount in words");
  });
  it("30-line quotation keeps one row per item", () => {
    const d = sampleDoc("quotation", false, "SAR");
    d.items = Array.from({ length: 30 }, (_, i) => ({ description: `Item ${i}`, qty: 1, price: 10, total: 10 }));
    expect(buildDocHTML(d, org, "en").match(/<tr><td class="num">\d+<\/td><td dir="ltr"/g)?.length).toBe(30);
  });
  it("unbalanced journal is flagged", () => {
    const d = sampleDoc("journal_voucher", false, "SAR"); d.lines = [{ account: "A", debit: 10, credit: 0 }];
    expect(buildDocHTML(d, org, "en")).toContain("UNBALANCED");
  });
});

describe("tabular reports (central buildReportHTML)", () => {
  const mk = (cols: number, rows: number) => buildReportHTML({
    title: "تقرير", orgName: "منشأة", taxNumber: "310122393500003", dir: "rtl", lang: "ar",
    cols: Array.from({ length: cols }, (_, i) => ({ label: `c${i}` })), rows: Array.from({ length: rows }, (_, r) => Array.from({ length: cols }, (_, c) => (c === 0 ? `r${r}` : r * c))),
    totals: Array.from({ length: cols }, (_, c) => (c === 0 ? "الإجمالي" : 1)),
  });
  it("portrait by default, landscape only when wider than the limit", () => {
    expect(mk(LANDSCAPE_COLS, 1)).toContain("@page{size:A4;margin:12mm}");
    expect(mk(LANDSCAPE_COLS + 1, 1)).toContain("@page{size:A4 landscape;margin:12mm}");
  });
  it("1 and 30 rows render one row each (+ totals), header repeats via thead", () => {
    for (const n of [1, 30]) {
      const h = mk(4, n);
      expect(h.match(/<tr><td style/g)?.length).toBe(n);
      expect(h).toContain("<thead>");
      expect(h).toContain("thead{display:table-header-group}");
      expect(h).toContain("#e5e5e5");
    }
  });
  it("sections and strong rows, and indent preserved", () => {
    const h = buildReportHTML({ title: "t", orgName: "o", dir: "ltr", cols: [{ label: "A", pre: true }, { label: "B", align: "end" }], rows: [["Assets", ""], ["  cash", 5], ["Total", 5]], sectionRows: [0], strongRows: [2] });
    expect(h).toContain('colspan="2"');
    expect(h).toContain("white-space:pre");
    expect(h).toMatch(/font-weight:800;background:#e5e5e5;">Total/);
  });
  it("escapes titles", () => {
    expect(buildReportHTML({ title: "<b>x</b>", orgName: "o", dir: "ltr", cols: [{ label: "A" }], rows: [] })).not.toContain("<b>x</b>");
  });
});

describe("treasury statement html", () => {
  it("is plain markup with escaped data (CSS is applied by openPrint)", () => {
    const h = statementHtml({ rtl: true, org: "o", account: "<x>", from: "2026-01-01", to: "2026-01-31", opening: 0, closing: 5, totalIn: 5, totalOut: 0, generated: "g",
      rows: [{ date: "2026-01-02", ref: "R1", desc: "<img onerror=1>", counter: "c", receipt: 5, payment: 0, balance: 5 }],
      L: { title: "t", account: "a", period: "p", opening: "o", closing: "c", totalIn: "i", totalOut: "u", date: "d", ref: "r", desc: "de", counter: "co", receipt: "re", payment: "pa", balance: "ba", note: "n", generated: "g" } });
    expect(h).toContain("<thead>");
    expect(h).not.toContain("<img onerror");
    expect(typeof _op).toBe("function");
  });
});


describe("purchase invoice document", () => {
  const inv = (n: number) => ({ branch_id: null, invoice_no: 5, invoice_year: 2026, date: "2026-11-29", supplier_name: "مورد", items: Array.from({ length: n }, (_, i) => ({ description: `بند ${i}`, qty: 1, unit_cost: 10, line_total: 10 })), subtotal: 10 * n, tax_rate: 15, tax_amount: 1.5 * n, total: 11.5 * n, paid_amount: 0 });
  for (const n of [1, 30]) {
    it(`${n} item(s): unified rules, words, never a ZATCA QR`, () => {
      const h = buildPurchaseInvoiceHTML(inv(n), org, { paymentLabel: "آجل", currency: "ر.س" }, "ar");
      expect(h).toContain("@page{size:A4;margin:12mm}");
      expect(h).toContain("#e5e5e5");
      expect(h.match(/<tr><td class="num">\d+<\/td><td dir="ltr"/g)?.length).toBe(n);
      expect(h).toContain("المبلغ كتابةً");
      expect(h).not.toContain("data-zatca-qr");
    });
  }
});

describe("legacy reports wrapper (Excel-shared HTML is not modified)", () => {
  const h = legacyDocumentHTML({ title: "<t>", dir: "rtl", lang: "ar", body: "<table><tr><th style=\"background:#14304d;color:#fff\">x</th></tr></table>" });
  it("forces black text, grey header, 1px black borders, A4", () => {
    expect(h).toContain("@page{size:A4;margin:12mm}");
    expect(h).toContain("color:#000!important");
    expect(h).toContain("#e5e5e5!important");
    expect(h).toContain("1px solid #000!important");
    expect(h).toContain("<title>&lt;t&gt;</title>");
    expect(h).toContain("background:#14304d");
  });
  it("landscape option", () => {
    expect(legacyDocumentHTML({ title: "t", dir: "ltr", lang: "en", body: "", landscape: true })).toContain("A4 landscape");
  });
});

describe("local QR (no external service)", () => {
  it("verification QR is an inline svg data URL", () => {
    const u = generateVerificationQR("https://example.com/verify/12");
    expect(u.startsWith("data:image/svg+xml")).toBe(true);
    expect(u).not.toContain("qrserver");
    expect(qrDataUrl("x")).toContain("svg");
  });
});


describe("amount in words follows the organization's currency (never defaults to Saudi)", () => {
  const eg = { ...org, country: "EG" };
  it("Egyptian invoice: pounds, even if the config code says SAR but the displayed symbol is EGP", () => {
    const h = buildInvoiceHTML(mkInv(1), eg, { paymentLabel: "x", currency: "ج.م", currencyCode: "SAR" }, "ar");
    expect(h).toContain("جنيه");
    expect(h).not.toContain("سعودي");
  });
  it("Egyptian invoice in English", () => {
    expect(buildInvoiceHTML(mkInv(1), eg, { paymentLabel: "x", currency: "EGP" }, "en")).toContain("Egyptian Pounds");
  });
  it("sales return, purchase invoice and docTemplates use their own currency", () => {
    const r = { id: 1, organization_id: 1, branch_id: null, return_no: 1, return_year: 2026, date: "2026-11-29", original_invoice_id: 1, original_invoice_no: 1, original_invoice_year: 2026, party_id: null, customer_name: "c", subtotal: 100, tax_amount: 14, total: 114, items: [], refund_mode: "cash", refund_account_id: null, notes: null, entry_id: null, status: "posted" } as unknown as GLSalesReturn;
    expect(buildSalesReturnHTML(r, eg, "ج.م", "ar")).toContain("جنيهاً مصرياً");
    expect(buildSalesReturnHTML(r, eg, "ج.م", "ar")).toContain("(14%)");
    expect(buildDocHTML(sampleDoc("receipt_voucher", true, "AED"), eg, "ar")).toContain("درهم");
    expect(buildDocHTML(sampleDoc("receipt_voucher", true, "AED"), eg, "ar")).not.toContain("سعودي");
  });
  it("unknown/empty currency prints no words instead of assuming SAR", () => {
    expect(amountInWords(10, "", "ar")).toBe("");
    expect(wordsCurrency("", "")).toBe("");
    expect(wordsCurrency("???", undefined)).toBe("");
    expect(knownCurrency("ج.م")).toBe("EGP");
    expect(wordsCurrency("غير معروف", "KWD")).toBe("KWD");
  });
});

describe("ترويسة الطباعة الموحّدة: بيانات الشركة ثم الشعار على الجهة المقابلة", () => {
  const o = { ...org, logo_url: "https://example.com/l.png" } as typeof org;
  for (const ui of ["ar", "en"] as const) {
    it(`${ui}: بيانات الشركة تسبق الشعار، ولا علامة للبرنامج في الترويسة`, () => {
      const h = printHeaderHTML({ org: o, pp: { ...DEFAULT_PREFS, showLogo: true, showBrand: true } as never, ar: ui === "ar", T: (en, ar) => (ui === "ar" ? ar : en) });
      expect(h.indexOf("data-print-company")).toBeGreaterThan(-1);
      expect(h.indexOf("data-print-company")).toBeLessThan(h.indexOf("data-print-logo"));
      expect(h).not.toContain('data-brand="program"'); expect(h).not.toContain("MIHWAR CLOUD");
      expect(h).toContain(ui === "ar" ? "text-align:right" : "text-align:left");
    });
  }
  it("بلا شعار: لا عنصر شعار ولا علامة برنامج في الترويسة، والتذييل يحمل العلامة", () => {
    const h = printHeaderHTML({ org, pp: { ...DEFAULT_PREFS, showLogo: false, showBrand: true } as never, ar: true, T: (_e, a) => a });
    expect(h).not.toContain("data-print-logo"); expect(h).not.toContain('data-brand="program"');
    expect(printFooterHTML({ pp: { ...DEFAULT_PREFS, showBrand: true } as never, T: (_e, a) => a })).toContain("MIHWAR CLOUD ERP");
  });
  it("بلا شعار ولا علامة: الجهة المقابلة فارغة بلا أخطاء", () => {
    const h = printHeaderHTML({ org, pp: { ...DEFAULT_PREFS, showLogo: false, showBrand: false } as never, ar: false, T: (e) => e });
    expect(h).toContain("data-print-header"); expect(h).not.toContain("data-print-logo");
  });
});
