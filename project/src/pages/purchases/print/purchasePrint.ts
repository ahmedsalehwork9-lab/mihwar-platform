// =============================================================
// src/pages/purchases/print/purchasePrint.ts
// طباعة فاتورة المشتريات (A4) بنفس قالب فاتورة المبيعات: ترويسة المنشأة، جدول الأصناف،
// ثم إجمالي قبل الضريبة / الضريبة (٪) / الإجمالي / المدفوع / المتبقي. ثنائي اللغة RTL/LTR.
// =============================================================
import type { PrintOrg } from "../../sales/salesInvoiceApi";
import { browserStore, loadPrintPrefs, makeT, resolveDocLang, signatureHTML } from "../../branchSettings/printPrefs";
import { esc, printFooterHTML, printHeaderHTML } from "../../print/brandPrint";
import { documentHTML, itemsTableHTML, totalsTableHTML, type CellV, type Col } from "../../print/printCore";
import { amountInWords, wordsCurrency } from "../../print/tafqeet";

export type PurchasePrintItem = { description?: string; qty?: number; unit_cost?: number; line_total?: number };
export type PurchasePrintInv = {
  branch_id?: number | null; invoice_no: number | null; invoice_year: number; date: string; due_date?: string | null; supplier_name: string | null; supplier_invoice_no?: string | null;
  items: PurchasePrintItem[]; subtotal: number; tax_rate: number; tax_amount: number; tax_inclusive?: boolean; total: number; paid_amount: number; notes?: string | null;
};
export type PurchasePrintExtra = { paymentLabel: string; currency: string; currencyCode?: string };

const money = (n: number): string => (Number(n) || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const purchaseLabel = (year: number, no: number): string => `PI-${year}-${String(no).padStart(4, "0")}`;

export function buildPurchaseInvoiceHTML(inv: PurchasePrintInv, org: PrintOrg, ex: PurchasePrintExtra, lang: "ar" | "en"): string {
  const pp = loadPrintPrefs(browserStore(), inv.branch_id ?? null);
  const { ar, lang: dl } = resolveDocLang(pp, lang); const T = makeT(pp, lang);
  const paid = Number(inv.paid_amount) || 0; const remaining = Math.max(0, Math.round(((Number(inv.total) || 0) - paid) * 100) / 100);
  const cols: Col[] = [{ label: "#", width: "8mm", align: "center" }, { label: T("Item", "الصنف"), align: "start" }, { label: T("Qty", "الكمية") }, { label: T("Unit cost", "التكلفة") }, { label: T("Total", "الإجمالي") }];
  const rows: CellV[][] = (inv.items || []).map((it, i) => [String(i + 1), it.description || "—", String(it.qty ?? ""), Number(it.unit_cost) || 0, Number(it.line_total) || 0]);
  const no = inv.invoice_no ? purchaseLabel(inv.invoice_year, inv.invoice_no) : T("Draft preview", "معاينة — غير مرحّلة");
  const extra = [inv.supplier_invoice_no ? `${esc(T("Supplier invoice no.", "رقم فاتورة المورد"))}: ${esc(inv.supplier_invoice_no)}` : "", inv.due_date ? `${esc(T("Due date", "تاريخ الاستحقاق"))}: ${esc(inv.due_date)}` : "",
    inv.tax_inclusive ? esc(T("Prices include VAT", "الأسعار شاملة الضريبة")) : ""].filter(Boolean).join(" · ");
  const totals = totalsTableHTML([
    { label: T("Total before VAT", "الإجمالي قبل الضريبة"), value: money(inv.subtotal) },
    { label: `${T("VAT", "الضريبة")} (${inv.tax_rate}%)`, value: money(inv.tax_amount) },
    { label: T("Total", "الإجمالي"), value: `${money(inv.total)} ${esc(ex.currency)}`, grand: true },
    { label: T("Paid", "المدفوع"), value: money(paid) },
    { label: T("Remaining", "المتبقي"), value: money(remaining) },
  ], ar);
  const words = amountInWords(Number(inv.total) || 0, wordsCurrency(ex.currency, ex.currencyCode), ar ? "ar" : "en");
  const main = `
  <h2 class="doc-title">${esc(T("Tax Invoice — Purchases", "فاتورة ضريبية — مشتريات"))}</h2>
  <div class="meta">
    <div>${esc(T("Invoice No", "رقم الفاتورة"))}: <b>${esc(no)}</b> · ${esc(T("Date", "التاريخ"))}: ${esc(inv.date)}</div>
    <div>${esc(T("Supplier", "المورد"))}: <b>${esc(inv.supplier_name || T("Cash supplier", "مورد نقدي"))}</b> · ${esc(ex.paymentLabel)}</div></div>
  ${extra ? `<div style="font-size:11pt;margin-bottom:6px">${extra}</div>` : ""}
  ${itemsTableHTML(cols, rows)}
  <div class="sum-row no-split"><div></div>${totals}</div>
  ${words ? `<div class="words no-split"><b>${esc(T("Amount in words", "المبلغ كتابةً"))}:</b> ${esc(words)}</div>` : ""}
  ${inv.notes ? `<p style="font-size:11pt"><b>${esc(T("Notes", "ملاحظات"))}:</b> ${esc(inv.notes)}</p>` : ""}
  ${signatureHTML(pp, esc(T("Receiver signature", "توقيع المستلم")))}`;
  return documentHTML({ title: `${T("Purchase invoice", "فاتورة مشتريات")} ${no}`, lang: dl, ar, pp, header: printHeaderHTML({ org, pp, ar, T }), main, footer: printFooterHTML({ pp, T }) });
}
