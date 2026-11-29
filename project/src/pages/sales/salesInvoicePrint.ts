// =============================================================
// src/pages/sales/salesInvoicePrint.ts
// طباعة فاتورة المبيعات (A4) ثنائية اللغة RTL/LTR. تستعمل بيانات الفاتورة المحفوظة فقط.
// =============================================================
import type { GLSalesInvoice } from "../lib/accountingDb";
import type { PrintOrg } from "./salesInvoiceApi";
import { browserStore, loadPrintPrefs, makeT, resolveDocLang, signatureHTML } from "../branchSettings/printPrefs";
import { esc, printFooterHTML, printHeaderHTML } from "../print/brandPrint";
import { documentHTML, itemsTableHTML, totalsTableHTML, type Col, type CellV } from "../print/printCore";
import { amountInWords, wordsCurrency } from "../print/tafqeet";
import { effectiveRate } from "../print/vat";
import { qrAllowed, zatcaQrHTML } from "../print/zatca";

type Item = { description?: string; product_code?: string | null; qty?: number; unit_price?: number; line_total?: number; discount_pct?: number; discount_amount?: number; list_price?: number };

const money = (n: number): string => (Number(n) || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export type PrintExtra = { dueDate?: string | null; customerRef?: string | null; salesperson?: string | null; discountTotal?: number; paymentLabel: string; currency: string; /** رمز ISO للمبلغ كتابةً (إن اختلف عن الرمز المعروض) */ currencyCode?: string };

/** وقت الفاتورة لرمز QR: وقت الإنشاء المخزّن إن وُجد وإلا تاريخ الفاتورة (UTC). */
export function invoiceTimestamp(inv: Pick<GLSalesInvoice, "date" | "created_at">): string {
  const t = inv.created_at ? Date.parse(inv.created_at) : NaN;
  return Number.isNaN(t) ? `${inv.date}T00:00:00Z` : new Date(t).toISOString().replace(/\.\d{3}Z$/, "Z");
}

export function buildInvoiceHTML(inv: GLSalesInvoice, org: PrintOrg, ex: PrintExtra, lang: "ar" | "en"): string {
  const pp = loadPrintPrefs(browserStore(), inv.branch_id ?? null);
  const { ar } = resolveDocLang(pp, lang); const T = makeT(pp, lang);
  const items = ((inv.items as unknown) as Item[]) || [];
  const paid = Number(inv.paid_amount) || 0;
  const remaining = Math.max(0, Math.round(((Number(inv.total) || 0) - paid) * 100) / 100);
  const hasDisc = items.some((it) => (Number(it.discount_amount) || 0) > 0);
  const cols: Col[] = [{ label: "#", width: "8mm", align: "center" }, { label: T("Item", "الصنف"), align: "start" }, { label: T("Qty", "الكمية"), num: true }, { label: T("Price", "السعر") }, ...(hasDisc ? [{ label: T("Discount", "الخصم") }] : []), { label: T("Total", "الإجمالي") }];
  const rows: CellV[][] = items.map((it, i) => {
    const disc = Number(it.discount_amount) || 0;
    const name = `${it.description || "—"}${it.product_code ? `  [${it.product_code}]` : ""}`;
    return [String(i + 1), name, Number(it.qty) || 0, Number(it.list_price ?? it.unit_price) || 0, ...(hasDisc ? [disc > 0 ? `${money(disc)}${it.discount_pct ? ` (${it.discount_pct}%)` : ""}` : "—"] : []), Number(it.line_total) || 0];
  });
  // الكمية تُعرض كما هي (قد تكون كسرية) — لا فواصل عشرية إجبارية
  rows.forEach((r) => { r[2] = String(r[2]); });
  const rate = effectiveRate(inv.tax_rate);
  const invNo = inv.invoice_no ? esc(inv.invoice_no) : esc(T("Draft preview", "معاينة — غير مرحّلة"));
  const extra = [
    ex.dueDate ? `${esc(T("Due date", "تاريخ الاستحقاق"))}: ${esc(ex.dueDate)}` : "",
    ex.customerRef ? `${esc(T("Customer ref", "مرجع العميل"))}: ${esc(ex.customerRef)}` : "",
    ex.salesperson ? `${esc(T("Salesperson", "مندوب المبيعات"))}: ${esc(ex.salesperson)}` : "",
  ].filter(Boolean).join(" · ");
  const totals = totalsTableHTML([
    { label: T("Total before VAT", "الإجمالي قبل الضريبة"), value: money(inv.subtotal) },
    ...((ex.discountTotal ?? 0) > 0 ? [{ label: T("Total discount", "إجمالي الخصم"), value: money(ex.discountTotal ?? 0) }] : []),
    { label: `${T("VAT", "الضريبة")} (${rate}%)`, value: money(inv.tax_amount) },
    { label: T("Total", "الإجمالي"), value: `${money(inv.total)} ${esc(ex.currency)}`, grand: true },
    { label: T("Paid", "المدفوع"), value: money(paid) },
    { label: T("Remaining", "المتبقي"), value: money(remaining) },
  ], ar);
  const qr = inv.invoice_no && qrAllowed(org)
    ? zatcaQrHTML({ seller: org.name ?? "", vatNumber: org.tax_number ?? "", timestamp: invoiceTimestamp(inv), total: Number(inv.total) || 0, vat: Number(inv.tax_amount) || 0 })
    : "";
  const words = amountInWords(Number(inv.total) || 0, wordsCurrency(ex.currency, ex.currencyCode), ar ? "ar" : "en");
  const main = `
  <h2 class="doc-title">${esc(T("Tax Invoice — Sales", "فاتورة ضريبية — مبيعات"))}</h2>
  <div class="meta">
    <div>${esc(T("Invoice No", "رقم الفاتورة"))}: <b>${invNo}</b> · ${esc(T("Date", "التاريخ"))}: ${esc(inv.date)}</div>
    <div>${esc(T("Customer", "العميل"))}: <b>${esc(inv.customer_name || T("Cash customer", "عميل نقدي"))}</b> · ${esc(ex.paymentLabel)}</div>
  </div>
  ${extra ? `<div style="font-size:11pt;margin-bottom:6px">${extra}</div>` : ""}
  ${itemsTableHTML(cols, rows)}
  <div class="sum-row no-split"><div>${qr}</div>${totals}</div>
  ${words ? `<div class="words no-split"><b>${esc(T("Amount in words", "المبلغ كتابةً"))}:</b> ${esc(words)}</div>` : ""}
  ${inv.notes ? `<p style="font-size:11pt"><b>${esc(T("Notes", "ملاحظات"))}:</b> ${esc(inv.notes)}</p>` : ""}
  ${signatureHTML(pp, esc(T("Receiver signature", "توقيع المستلم")))}`;
  return documentHTML({ title: `${T("Invoice", "فاتورة")} ${inv.invoice_no ?? ""}`, lang: resolveDocLang(pp, lang).lang, ar, pp, header: printHeaderHTML({ org, pp, ar, T }), main, footer: printFooterHTML({ pp, T }) });
}

export { printHTML } from "../print/printCore";
