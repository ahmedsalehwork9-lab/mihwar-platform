// =============================================================
// src/pages/sales/salesReturnPrint.ts
// مستند مرتجع مبيعات / إشعار دائن (A4) ثنائي اللغة RTL/LTR — بنفس هوية فاتورة المبيعات.
// يقرأ بيانات المرتجع المحفوظة فقط؛ لا يغيّر أي بيانات محاسبية.
// Sales return / credit note printable document (same look as the sales invoice).
// =============================================================
import type { GLSalesReturn } from "../lib/accountingDb";
import type { PrintOrg } from "./salesInvoiceApi";
import { browserStore, loadPrintPrefs, makeT, resolveDocLang, signatureHTML } from "../branchSettings/printPrefs";
import { esc, printFooterHTML, printHeaderHTML } from "../print/brandPrint";
import { documentHTML, itemsTableHTML, totalsTableHTML, type Col, type CellV } from "../print/printCore";
import { amountInWords, wordsCurrency } from "../print/tafqeet";

const money = (n: number): string => (Number(n) || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const salesReturnLabel = (r: Pick<GLSalesReturn, "return_year" | "return_no">): string =>
  `SR-${r.return_year}-${String(r.return_no).padStart(4, "0")}`;

export function buildSalesReturnHTML(r: GLSalesReturn, org: PrintOrg, currency: string, lang: "ar" | "en"): string {
  const pp = loadPrintPrefs(browserStore(), r.branch_id ?? null);
  const { ar } = resolveDocLang(pp, lang); const T = makeT(pp, lang);
  const items = Array.isArray(r.items) ? r.items : [];
  const cols: Col[] = [{ label: "#", width: "8mm", align: "center" }, { label: T("Item", "الصنف"), align: "start" }, { label: T("Returned qty", "الكمية المرتجعة"), num: true }, { label: T("Price", "السعر") }, { label: T("Total", "الإجمالي") }];
  const rows: CellV[][] = items.map((it, i) => [String(i + 1), it.description || "—", String(it.qty ?? ""), Number(it.unit_price) || 0, Number(it.line_total) || 0]);
  const sub = Number(r.subtotal) || 0, tax = Number(r.tax_amount) || 0;
  // نسبة الضريبة للعرض مشتقّة من القيم المخزّنة للمرتجع (لا تُعاد حسابها من الإعداد المركزي)
  const rate = sub > 0 ? Math.round((tax / sub) * 10000) / 100 : 0;
  const no = salesReturnLabel(r);
  const origNo = `${r.original_invoice_no}/${r.original_invoice_year}`;
  const settle = r.refund_mode === "cash" ? T("Cash refund", "رد نقدي") : T("Credit note (customer balance)", "إشعار دائن (رصيد العميل)");
  const totals = totalsTableHTML([
    { label: T("Total before VAT", "الإجمالي قبل الضريبة"), value: money(sub) },
    { label: `${T("VAT", "الضريبة")} (${rate}%)`, value: money(tax) },
    { label: T("Total returned", "إجمالي المرتجع"), value: `${money(Number(r.total) || 0)} ${esc(currency)}`, grand: true },
  ], ar);
  const words = amountInWords(Number(r.total) || 0, wordsCurrency(currency), ar ? "ar" : "en");
  const main = `
  <h2 class="doc-title">${esc(T("Credit Note — Sales Return", "إشعار دائن — مرتجع مبيعات"))}</h2>
  <div class="meta">
    <div>${esc(T("Return No", "رقم المرتجع"))}: <b dir="ltr">${esc(no)}</b> · ${esc(T("Date", "التاريخ"))}: ${esc(r.date)}<br>${esc(T("Original invoice", "الفاتورة الأصلية"))}: <b dir="ltr">${esc(origNo)}</b></div>
    <div>${esc(T("Customer", "العميل"))}: <b>${esc(r.customer_name || T("Cash customer", "عميل نقدي"))}</b><br>${esc(T("Settlement", "طريقة التسوية"))}: ${esc(settle)}</div>
  </div>
  ${itemsTableHTML(cols, rows)}
  <div class="sum-row no-split"><div></div>${totals}</div>
  ${words ? `<div class="words no-split"><b>${esc(T("Amount in words", "المبلغ كتابةً"))}:</b> ${esc(words)}</div>` : ""}
  ${r.notes ? `<p style="font-size:11pt"><b>${esc(T("Reason / notes", "السبب / ملاحظات"))}:</b> ${esc(r.notes)}</p>` : ""}
  ${signatureHTML(pp, esc(T("Customer signature", "توقيع العميل")))}`;
  return documentHTML({ title: `${T("Credit Note", "إشعار دائن")} ${no}`, lang: resolveDocLang(pp, lang).lang, ar, pp, header: printHeaderHTML({ org, pp, ar, T }), main, footer: printFooterHTML({ pp, T }) });
}
