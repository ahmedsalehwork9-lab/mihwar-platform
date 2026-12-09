// =============================================================
// src/pages/print/docTemplates.ts
// قوالب طباعة الدورة المستندية — محرك واحد بتسع أنواع مستندات، ثنائي اللغة (عربي/English/ثنائي) RTL/LTR.
// المبيعات: عرض سعر → فاتورة مبيعات → سند قبض → مرتجع مبيعات.  المشتريات: أمر شراء → فاتورة مشتريات → سند صرف → مرتجع مشتريات.  + قيد يومية.
// =============================================================
import type { PrintOrg } from "../sales/salesInvoiceApi";
import { loadPrintPrefs, browserStore, makeT, resolveDocLang, type PrintPrefs } from "../branchSettings/printPrefs";
import { esc, money, printFooterHTML, printHeaderHTML } from "./brandPrint";
import { documentHTML, itemsTableHTML, type CellV, type Col } from "./printCore";
import { amountInWords, wordsCurrency } from "./tafqeet";
import { invoiceTitle, qrAllowed, zatcaQrHTML, qrTimestamp } from "./zatca";
import { PRO_CSS, proMainHTML } from "./voucherPro";
import { QUOTE_META, buildQuotationFormHTML, inferInclusive, type FormMeta } from "./quotationForm";

export type DocKind = "quotation" | "sales_invoice" | "sales_return" | "receipt_voucher" | "purchase_order" | "purchase_invoice" | "purchase_return" | "payment_voucher" | "journal_voucher";
export type DocLayout = "items" | "voucher" | "journal";
export type DocMeta = { kind: DocKind; layout: DocLayout; en: string; ar: string; stage: "sales" | "purchases" | "accounting"; step: number; accent: string; partyEn: string; partyAr: string; numberEn: string; numberAr: string; sigs: [string, string][] };
const S = (en: string, ar: string): [string, string] => [en, ar];
export const DOC_KINDS: DocMeta[] = [
  { kind: "quotation", layout: "items", en: "Quotation", ar: "عرض سعر", stage: "sales", step: 1, accent: "#007BFF", partyEn: "Customer", partyAr: "العميل", numberEn: "Quotation No", numberAr: "رقم العرض", sigs: [S("Prepared by", "أعدّه"), S("Customer acceptance", "موافقة العميل")] },
  { kind: "sales_invoice", layout: "items", en: "Tax Invoice — Sales", ar: "فاتورة ضريبية — مبيعات", stage: "sales", step: 2, accent: "#0B1F44", partyEn: "Customer", partyAr: "العميل", numberEn: "Invoice No", numberAr: "رقم الفاتورة", sigs: [S("Salesperson", "المندوب"), S("Receiver signature", "توقيع المستلم")] },
  { kind: "receipt_voucher", layout: "voucher", en: "Receipt Voucher", ar: "سند قبض", stage: "sales", step: 3, accent: "#059669", partyEn: "Received from", partyAr: "استلمنا من", numberEn: "Voucher No", numberAr: "رقم السند", sigs: [S("Accountant", "المحاسب"), S("Payer signature", "توقيع الدافع"), S("Cashier", "أمين الصندوق")] },
  { kind: "sales_return", layout: "items", en: "Credit Note — Sales Return", ar: "إشعار دائن — مرتجع مبيعات", stage: "sales", step: 4, accent: "#d97706", partyEn: "Customer", partyAr: "العميل", numberEn: "Note No", numberAr: "رقم الإشعار", sigs: [S("Prepared by", "أعدّه"), S("Customer signature", "توقيع العميل")] },
  { kind: "purchase_order", layout: "items", en: "Purchase Order", ar: "أمر شراء", stage: "purchases", step: 1, accent: "#007BFF", partyEn: "Supplier", partyAr: "المورد", numberEn: "Order No", numberAr: "رقم الأمر", sigs: [S("Purchasing", "المشتريات"), S("Approved by", "اعتماد")] },
  { kind: "purchase_invoice", layout: "items", en: "Tax Invoice — Purchases", ar: "فاتورة ضريبية — مشتريات", stage: "purchases", step: 2, accent: "#0B1F44", partyEn: "Supplier", partyAr: "المورد", numberEn: "Invoice No", numberAr: "رقم الفاتورة", sigs: [S("Prepared by", "أعدّه"), S("Storekeeper", "أمين المستودع")] },
  { kind: "payment_voucher", layout: "voucher", en: "Payment Voucher", ar: "سند صرف", stage: "purchases", step: 3, accent: "#dc2626", partyEn: "Paid to", partyAr: "صرفنا إلى", numberEn: "Voucher No", numberAr: "رقم السند", sigs: [S("Accountant", "المحاسب"), S("Receiver signature", "توقيع المستلم"), S("Approved by", "اعتماد")] },
  { kind: "purchase_return", layout: "items", en: "Debit Note — Purchase Return", ar: "إشعار مدين — مرتجع مشتريات", stage: "purchases", step: 4, accent: "#d97706", partyEn: "Supplier", partyAr: "المورد", numberEn: "Note No", numberAr: "رقم الإشعار", sigs: [S("Prepared by", "أعدّه"), S("Approved by", "اعتماد")] },
  { kind: "journal_voucher", layout: "journal", en: "Journal Voucher", ar: "قيد يومية", stage: "accounting", step: 1, accent: "#7c3aed", partyEn: "Reference", partyAr: "المرجع", numberEn: "Entry No", numberAr: "رقم القيد", sigs: [S("Prepared by", "أعدّه"), S("Reviewed by", "راجعه"), S("Approved by", "اعتماد")] },
];
export const metaOf = (k: DocKind): DocMeta => DOC_KINDS.find((m) => m.kind === k) as DocMeta;
/** هوية النموذج الموحّد (نفس تصميم عرض السعر) لكل مستند أصناف. البنوك تظهر في عرض السعر وفاتورة المبيعات فقط. */
export function formMetaOf(k: DocKind): FormMeta {
  if (k === "quotation") return QUOTE_META;
  const m = metaOf(k);
  return { titleEn: m.en, titleAr: m.ar, numberEn: m.numberEn, numberAr: m.numberAr, partyEn: m.partyEn, partyAr: m.partyAr, left: m.sigs[0] ?? ["Prepared by", "أعدّه"], right: m.sigs[m.sigs.length - 1] ?? ["Received by", "المستلم"], banks: k === "sales_invoice", typeEn: m.en, typeAr: m.ar };
}

export type DocItem = { description: string; code?: string | null; qty: number; price: number; total: number; discount?: number };
export type DocJLine = { account: string; debit: number; credit: number; note?: string | null };
export type DocData = {
  kind: DocKind; number: string | null; date: string; /** وقت إنشاء المستند (ISO) لطابع QR الزمني */ createdAt?: string | null; dueDate?: string | null; partyName?: string | null; partyTax?: string | null; partyPhone?: string | null;
  refs?: [string, string][]; items?: DocItem[]; lines?: DocJLine[];
  subtotal?: number; discount?: number; taxRate?: number; tax?: number; total: number; paid?: number; remaining?: number;
  method?: string | null; description?: string | null; notes?: string | null; currency: string; branchId?: number | null; draft?: boolean;
};

export function buildDocHTML(d: DocData, org: PrintOrg, ui: "ar" | "en", ppIn?: PrintPrefs): string {
  const pp = ppIn ?? loadPrintPrefs(browserStore(), d.branchId ?? null);
  const m = metaOf(d.kind); const { ar, bi, lang } = resolveDocLang(pp, ui); const T = makeT(pp, ui);
  const title = T(m.en, m.ar); const no = d.number ? esc(d.number) : esc(T("Preview — unposted", "معاينة — غير مرحّلة"));
  const meta = [`${esc(T(m.numberEn, m.numberAr))}: <b dir="ltr">${no}</b>`, `${esc(T("Date", "التاريخ"))}: <b dir="ltr">${esc(d.date)}</b>`, d.dueDate ? `${esc(T(d.kind === "quotation" ? "Valid until" : "Due date", d.kind === "quotation" ? "صالح حتى" : "تاريخ الاستحقاق"))}: <b dir="ltr">${esc(d.dueDate)}</b>` : "", ...(d.refs ?? []).map(([k, v]) => `${esc(k)}: <b>${esc(v)}</b>`)].filter(Boolean).join(" · ");
  const party = d.partyName ? `<div style="font-size:11pt;margin:2px 0 8px">${esc(T(m.partyEn, m.partyAr))}: <b>${esc(d.partyName)}</b>${d.partyTax ? ` · ${esc(T("VAT No", "الرقم الضريبي"))}: <span dir="ltr">${esc(d.partyTax)}</span>` : ""}${d.partyPhone ? ` · <span dir="ltr">${esc(d.partyPhone)}</span>` : ""}</div>` : "";
  const wordsTxt = d.total > 0 && m.layout !== "journal" ? amountInWords(d.total, wordsCurrency(d.currency), ar ? "ar" : "en") : "";
  const words = wordsTxt ? `<div class="words no-split"><b>${esc(T("Amount in words", "المبلغ كتابةً"))}:</b> ${esc(wordsTxt)}</div>` : "";
  // التصميم المتطور للسندات: اختياري لكل فرع. الافتراضي «كلاسيكي» = المسار القديم أدناه بلا أي تغيير. الإيصال الحراري 80mm يبقى كلاسيكيًا.
  if (pp.docStyle === "pro" && m.layout !== "items" && pp.paper !== "80mm") {
    const main = proMainHTML({ d, m, T, ar });
    return documentHTML({ title: `${title} ${d.number ?? ""}`, lang, ar, pp, header: printHeaderHTML({ org, pp, ar, T }), main, footer: printFooterHTML({ pp, T }), extraCss: PRO_CSS })
      .replace("<body>", `<body data-doc="${d.kind}" data-bi="${bi ? "1" : "0"}" data-style="pro">`);
  }
  if (m.layout === "items") {
    const items = d.items ?? []; const sumLines = items.reduce((a, i) => a + (Number(i.total) || 0), 0); const tax = d.tax ?? 0;
    const rem = d.remaining ?? (d.paid != null ? Math.max(0, Math.round((d.total - d.paid) * 100) / 100) : null);
    const qr = d.number && (d.kind === "sales_invoice" || d.kind === "sales_return") && qrAllowed(org)
      ? zatcaQrHTML({ seller: org.name ?? "", vatNumber: org.tax_number ?? "", timestamp: qrTimestamp(d.createdAt, d.date), total: d.total, vat: d.tax ?? 0 }) : "";
    const info: [string, string][] = [...(d.kind !== "quotation" && d.dueDate ? [[T("Due date", "تاريخ الاستحقاق"), d.dueDate] as [string, string]] : []), ...(d.refs ?? []), ...(d.method ? [[T("Payment method", "طريقة الدفع"), d.method] as [string, string]] : [])];
    const form = buildQuotationFormHTML({
      number: d.number ?? T("Preview — unposted", "معاينة — غير مرحّلة"), date: d.date, validUntil: d.kind === "quotation" ? d.dueDate : null, info,
      customer: { name: d.partyName || "—", taxNo: d.partyTax, phone: d.partyPhone },
      items: items.map((i) => ({ code: i.code, description: i.description, qty: i.qty, unit_price: i.price, line_total: i.total })),
      subtotal: d.subtotal ?? (tax ? d.total - tax : d.total), discount: d.discount ?? 0, taxRate: d.taxRate ?? 0, tax, total: d.total, taxInclusive: inferInclusive(sumLines, d.total, tax),
      paid: d.paid ?? null, remaining: rem, qr, meta: d.kind === "sales_invoice" ? { ...formMetaOf(d.kind), ...((t) => ({ titleEn: t.en, titleAr: t.ar }))(invoiceTitle(d.partyTax, { en: "Sales", ar: "مبيعات" })) } : formMetaOf(d.kind), banks: [], notes: d.notes, currency: d.currency, branchId: d.branchId, draft: d.draft,
    }, org, ui, pp);
    return form.replace("<body>", `<body data-doc="${d.kind}" data-bi="${bi ? "1" : "0"}">`);
  }
  let body = "";
  if (m.layout === "voucher") {
    const rows: [string, string][] = [[T(m.partyEn, m.partyAr), esc(d.partyName || "—")], [T("Payment method", "طريقة الدفع"), esc(d.method || "—")], [T("Description", "البيان"), esc(d.description || "—")]];
    body = `<div class="no-split" style="border:2px solid #000;padding:12px 16px;margin:8px 0 12px;display:flex;justify-content:space-between;align-items:center"><span style="font-size:12pt">${esc(T("Amount", "المبلغ"))}</span><b dir="ltr" style="font-size:22pt">${money(d.total)} ${esc(d.currency)}</b></div>
    <table class="no-split">${rows.map(([k, v]) => `<tr><th style="width:30%;text-align:start">${esc(k)}</th><td style="text-align:start">${v}</td></tr>`).join("")}</table>${words}`;
  } else {
    const ls = d.lines ?? []; const dr = ls.reduce((a, l) => a + (Number(l.debit) || 0), 0); const cr = ls.reduce((a, l) => a + (Number(l.credit) || 0), 0);
    const cols: Col[] = [{ label: "#", width: "8mm", align: "center" }, { label: T("Account", "الحساب"), align: "start" }, { label: T("Debit", "مدين") }, { label: T("Credit", "دائن") }];
    const rows: CellV[][] = ls.map((l, i) => [String(i + 1), `${l.account}${l.note ? ` — ${l.note}` : ""}`, l.debit ? l.debit : "—", l.credit ? l.credit : "—"]);
    const bal = Math.abs(dr - cr) < 0.005 ? "" : ` — ${esc(T("UNBALANCED", "غير متوازن"))}`;
    body = `${itemsTableHTML(cols, rows)}<table class="no-split" style="margin-top:6px"><tr><th style="text-align:start">${esc(T("Total", "الإجمالي"))}${bal}</th><td class="num" style="width:30%;font-weight:800">${money(dr)}</td><td class="num" style="width:30%;font-weight:800">${money(cr)}</td></tr></table>
    ${d.description ? `<p style="font-size:11pt"><b>${esc(T("Description", "البيان"))}:</b> ${esc(d.description)}</p>` : ""}`;
  }
  const sigs = `<div class="no-split" style="margin-top:36px;display:flex;justify-content:space-between;gap:16px">${m.sigs.map(([en, a]) => `<div style="flex:1;border-top:1px solid #000;padding-top:4px;font-size:10.5pt;text-align:center">${esc(T(en, a))}</div>`).join("")}</div>`;
  const main = `<div style="display:flex;justify-content:space-between;align-items:flex-end;margin-bottom:6px"><h2 class="doc-title" style="margin:0">${esc(title)}</h2>${d.draft ? `<span style="font-size:10.5pt;border:1px solid #000;padding:1px 8px">${esc(T("DRAFT", "مسودة"))}</span>` : ""}</div>
<div style="font-size:11pt;margin-bottom:6px">${meta}</div>${party}${body}
${d.notes ? `<p style="font-size:11pt"><b>${esc(T("Notes", "ملاحظات"))}:</b> ${esc(d.notes)}</p>` : ""}${sigs}`;
  const html = documentHTML({ title: `${title} ${d.number ?? ""}`, lang, ar, pp, header: printHeaderHTML({ org, pp, ar, T }), main, footer: printFooterHTML({ pp, T }) });
  return html.replace("<body>", `<body data-doc="${d.kind}" data-bi="${bi ? "1" : "0"}">`);
}

/** بيانات تجريبية لمعاينة كل قالب. */
export function sampleDoc(kind: DocKind, ar: boolean, currency: string): DocData {
  const T = (en: string, a: string): string => (ar ? a : en);
  const items: DocItem[] = [{ description: T("Front brake pads", "فحمات فرامل أمامية"), code: "BRK-001", qty: 4, price: 120, total: 480 }, { description: T("Engine oil 5W-30", "زيت محرك 5W-30"), code: "OIL-530", qty: 6, price: 65, total: 390 }];
  const base = { kind, number: "2026-0001", date: new Date().toISOString().slice(0, 10), currency, partyName: T("Sample party", "جهة تجريبية"), partyTax: "300000000000003" };
  const m = metaOf(kind);
  if (m.layout === "items") { const sub = 870; const tax = 130.5; return { ...base, items, subtotal: sub, taxRate: 15, tax, total: sub + tax, ...(kind === "sales_invoice" || kind === "purchase_invoice" ? { paid: 500 } : {}), dueDate: kind === "quotation" ? new Date(Date.now() + 14 * 864e5).toISOString().slice(0, 10) : null, notes: T("Sample document for preview only.", "مستند تجريبي للمعاينة فقط.") }; }
  if (m.layout === "voucher") return { ...base, total: 1500, method: T("Bank transfer", "تحويل بنكي"), description: T("Payment against invoice 2026-0001", "دفعة مقابل فاتورة 2026-0001") };
  return { ...base, total: 1000, description: T("Sample journal entry", "قيد يومية تجريبي"), lines: [{ account: "1101 · " + T("Cash", "الصندوق"), debit: 1000, credit: 0 }, { account: "4100 · " + T("Sales revenue", "إيراد المبيعات"), debit: 0, credit: 1000 }] };
}
