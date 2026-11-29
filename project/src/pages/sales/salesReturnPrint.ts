// =============================================================
// src/pages/sales/salesReturnPrint.ts
// مستند مرتجع مبيعات / إشعار دائن (A4) ثنائي اللغة RTL/LTR — بنفس هوية فاتورة المبيعات.
// يقرأ بيانات المرتجع المحفوظة فقط؛ لا يغيّر أي بيانات محاسبية.
// Sales return / credit note printable document (same look as the sales invoice).
// =============================================================
import type { GLSalesReturn } from "../lib/accountingDb";
import type { PrintOrg } from "./salesInvoiceApi";
import { browserStore, loadPrintPrefs, makeT, pageCss, resolveDocLang, signatureHTML } from "../branchSettings/printPrefs";
import { printFooterHTML, printHeaderHTML } from "../print/brandPrint";

const esc = (s: unknown): string => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string));
const money = (n: number): string => (Number(n) || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const salesReturnLabel = (r: Pick<GLSalesReturn, "return_year" | "return_no">): string =>
  `SR-${r.return_year}-${String(r.return_no).padStart(4, "0")}`;

export function buildSalesReturnHTML(r: GLSalesReturn, org: PrintOrg, currency: string, lang: "ar" | "en"): string {
  const pp = loadPrintPrefs(browserStore(), r.branch_id ?? null);
  const { ar } = resolveDocLang(pp, lang); const T = makeT(pp, lang);
  const dir = ar ? "rtl" : "ltr";
  const A = ar ? "right" : "left"; const Z = ar ? "left" : "right";
  const items = Array.isArray(r.items) ? r.items : [];
  const cell = "border:1px solid #e5e7eb;padding:5px 8px;text-align:center";
  const rows = items.map((it, i) => `<tr><td style="${cell}">${i + 1}</td>
      <td style="border:1px solid #e5e7eb;padding:5px 8px;text-align:${A}">${esc(it.description || "—")}</td>
      <td style="${cell}">${esc(it.qty)}</td><td style="${cell}">${money(Number(it.unit_price) || 0)}</td>
      <td style="${cell}">${money(Number(it.line_total) || 0)}</td></tr>`).join("");
  const heads = ["#", T("Item", "الصنف"), T("Returned qty", "الكمية المرتجعة"), T("Price", "السعر"), T("Total", "الإجمالي")]
    .map((h) => `<th style="border:1px solid #d1d5db;padding:6px 8px;background:#14304d;color:#fff">${esc(h)}</th>`).join("");
  const trow = (label: string, val: string, bold = false): string =>
    `<tr><td style="padding:3px 8px;text-align:${A};${bold ? "font-weight:800" : ""}">${esc(label)}</td><td style="padding:3px 8px;text-align:${Z};direction:ltr;${bold ? "font-weight:800" : ""}">${val}</td></tr>`;
  const sub = Number(r.subtotal) || 0, tax = Number(r.tax_amount) || 0;
  const rate = sub > 0 ? Math.round((tax / sub) * 10000) / 100 : 0;
  const no = salesReturnLabel(r);
  const origNo = `${r.original_invoice_no}/${r.original_invoice_year}`;
  const settle = r.refund_mode === "cash" ? T("Cash refund", "رد نقدي") : T("Credit note (customer balance)", "إشعار دائن (رصيد العميل)");
  return `<!doctype html><html lang="${resolveDocLang(pp, lang).lang}" dir="${dir}"><head><meta charset="utf-8"><title>${esc(T("Credit Note", "إشعار دائن"))} ${esc(no)}</title>
<style>${pageCss(pp)}</style></head>
<body style="font-family:'Segoe UI',Tahoma,sans-serif;padding:24px;color:#0f172a">
  ${printHeaderHTML({ org, pp, ar, T })}
  <h2 style="font-size:16px;margin:0 0 4px">${esc(T("Credit Note — Sales Return", "إشعار دائن — مرتجع مبيعات"))}</h2>
  <div style="display:flex;justify-content:space-between;gap:12px;font-size:12px;margin-bottom:10px">
    <div>${esc(T("Return No", "رقم المرتجع"))}: <b dir="ltr">${esc(no)}</b> · ${esc(T("Date", "التاريخ"))}: ${esc(r.date)}<br>${esc(T("Original invoice", "الفاتورة الأصلية"))}: <b dir="ltr">${esc(origNo)}</b></div>
    <div>${esc(T("Customer", "العميل"))}: <b>${esc(r.customer_name || T("Cash customer", "عميل نقدي"))}</b><br>${esc(T("Settlement", "طريقة التسوية"))}: ${esc(settle)}</div>
  </div>
  <table style="border-collapse:collapse;width:100%;font-size:12px;margin-bottom:10px"><tr>${heads}</tr>${rows}</table>
  <table style="margin-${ar ? "right" : "left"}:auto;font-size:12px;min-width:240px">
    ${trow(T("Total before VAT", "الإجمالي قبل الضريبة"), money(sub))}
    ${trow(`${T("VAT", "الضريبة")} (${rate}%)`, money(tax))}
    ${trow(T("Total returned", "إجمالي المرتجع"), `${money(Number(r.total) || 0)} ${esc(currency)}`, true)}
  </table>
  ${r.notes ? `<p style="font-size:12px"><b>${esc(T("Reason / notes", "السبب / ملاحظات"))}:</b> ${esc(r.notes)}</p>` : ""}
  ${signatureHTML(pp, esc(T("Customer signature", "توقيع العميل")))}
  ${printFooterHTML({ pp, T })}
</body></html>`;
}
