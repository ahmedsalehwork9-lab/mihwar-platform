// =============================================================
// src/pages/sales/salesReturnPrint.ts
// مستند مرتجع مبيعات / إشعار دائن (A4) ثنائي اللغة RTL/LTR — بنفس هوية فاتورة المبيعات.
// يقرأ بيانات المرتجع المحفوظة فقط؛ لا يغيّر أي بيانات محاسبية.
// Sales return / credit note printable document (same look as the sales invoice).
// =============================================================
import type { GLSalesReturn } from "../lib/accountingDb";
import type { PrintOrg } from "./salesInvoiceApi";
import { browserStore, loadPrintPrefs, makeT } from "../branchSettings/printPrefs";
import { invoiceLabelLong, returnLabelFor } from "../branchSettings/docNumbers";
import { buildQuotationFormHTML, inferInclusive, type FormMeta } from "../print/quotationForm";

export const salesReturnLabel = (r: Pick<GLSalesReturn, "return_year" | "return_no">, prefix?: string | null): string =>
  returnLabelFor(Number(r.return_no), Number(r.return_year), prefix);

const RETURN_META: FormMeta = { titleEn: "Credit Note — Sales Return", titleAr: "إشعار دائن — مرتجع مبيعات", numberEn: "Return No", numberAr: "رقم المرتجع", partyEn: "Customer", partyAr: "العميل", left: ["Prepared by", "أعدّه"], right: ["Customer signature", "توقيع العميل"], banks: false, typeEn: "Credit note", typeAr: "إشعار دائن" };

export function buildSalesReturnHTML(r: GLSalesReturn, org: PrintOrg, currency: string, lang: "ar" | "en"): string {
  const pp = loadPrintPrefs(browserStore(), r.branch_id ?? null);
  const T = makeT(pp, lang);
  const items = Array.isArray(r.items) ? r.items : [];
  const sub = Number(r.subtotal) || 0, tax = Number(r.tax_amount) || 0, total = Number(r.total) || 0;
  // نسبة الضريبة للعرض مشتقّة من القيم المخزّنة للمرتجع (لا تُعاد حسابها من الإعداد المركزي)
  const rate = sub > 0 ? Math.round((tax / sub) * 10000) / 100 : 0;
  const origNo = invoiceLabelLong(Number(r.original_invoice_no), Number(r.original_invoice_year), pp.invPrefix);
  const settle = r.refund_mode === "cash" ? T("Cash refund", "رد نقدي") : T("Credit note (customer balance)", "إشعار دائن (رصيد العميل)");
  const qItems = items.map((it) => ({ description: it.description || "—", qty: Number(it.qty) || 0, unit_price: Number(it.unit_price) || 0, line_total: Number(it.line_total) || 0 }));
  const sumLines = qItems.reduce((a, i) => a + i.line_total, 0);
  return buildQuotationFormHTML({
    number: salesReturnLabel(r, pp.invPrefix), date: r.date, info: [[T("Original invoice", "الفاتورة الأصلية"), origNo], [T("Reason for return", "سبب الإرجاع"), (r.notes ?? "").trim() || "—"], [T("Settlement", "طريقة التسوية"), settle]],
    customer: { name: r.customer_name || T("Cash customer", "عميل نقدي") },
    items: qItems, subtotal: sub, discount: 0, taxRate: rate, tax, total, taxInclusive: inferInclusive(sumLines, total, tax),
    meta: RETURN_META, banks: [], notes: null, currency, branchId: r.branch_id ?? null,
  }, org, lang, pp);
}
