// =============================================================
// src/pages/purchases/print/purchasePrint.ts
// طباعة فاتورة المشتريات (A4) بنفس قالب فاتورة المبيعات: ترويسة المنشأة، جدول الأصناف،
// ثم إجمالي قبل الضريبة / الضريبة (٪) / الإجمالي / المدفوع / المتبقي. ثنائي اللغة RTL/LTR.
// =============================================================
import type { PrintOrg } from "../../sales/salesInvoiceApi";
import { browserStore, loadPrintPrefs, makeT } from "../../branchSettings/printPrefs";
import { buildQuotationFormHTML, type FormMeta } from "../../print/quotationForm";

export type PurchasePrintItem = { description?: string; qty?: number; unit_cost?: number; line_total?: number };
export type PurchasePrintInv = {
  branch_id?: number | null; invoice_no: number | null; invoice_year: number; date: string; due_date?: string | null; supplier_name: string | null; supplier_invoice_no?: string | null;
  items: PurchasePrintItem[]; subtotal: number; tax_rate: number; tax_amount: number; tax_inclusive?: boolean; total: number; paid_amount: number; notes?: string | null;
};
export type PurchasePrintExtra = { paymentLabel: string; currency: string; currencyCode?: string };

export const purchaseLabel = (year: number, no: number): string => `PI-${year}-${String(no).padStart(4, "0")}`;

const PURCHASE_META: FormMeta = { titleEn: "Tax Invoice — Purchases", titleAr: "فاتورة ضريبية — مشتريات", numberEn: "Invoice No", numberAr: "رقم الفاتورة", partyEn: "Supplier", partyAr: "المورد", left: ["Prepared by", "أعدّه"], right: ["Receiver signature", "توقيع المستلم"], banks: false, typeEn: "Purchase invoice", typeAr: "فاتورة مشتريات" };

export function buildPurchaseInvoiceHTML(inv: PurchasePrintInv, org: PrintOrg, ex: PurchasePrintExtra, lang: "ar" | "en"): string {
  const pp = loadPrintPrefs(browserStore(), inv.branch_id ?? null);
  const T = makeT(pp, lang);
  const total = Number(inv.total) || 0; const paid = Number(inv.paid_amount) || 0; const remaining = Math.max(0, Math.round((total - paid) * 100) / 100);
  const no = inv.invoice_no ? purchaseLabel(inv.invoice_year, inv.invoice_no) : T("Draft preview", "معاينة — غير مرحّلة");
  const info: [string, string][] = [
    ...(inv.supplier_invoice_no ? [[T("Supplier invoice no.", "رقم فاتورة المورد"), inv.supplier_invoice_no] as [string, string]] : []),
    ...(inv.due_date ? [[T("Due date", "تاريخ الاستحقاق"), inv.due_date] as [string, string]] : []),
    [T("Payment", "الدفع"), ex.paymentLabel],
    ...(inv.tax_inclusive ? [[T("VAT", "الضريبة"), T("Prices include VAT", "الأسعار شاملة الضريبة")] as [string, string]] : []),
  ];
  return buildQuotationFormHTML({
    number: no, date: inv.date, info, customer: { name: inv.supplier_name || T("Cash supplier", "مورد نقدي") },
    items: (inv.items || []).map((it) => ({ description: it.description || "—", qty: Number(it.qty) || 0, unit_price: Number(it.unit_cost) || 0, line_total: Number(it.line_total) || 0 })),
    subtotal: Number(inv.subtotal) || 0, discount: 0, taxRate: Number(inv.tax_rate) || 0, tax: Number(inv.tax_amount) || 0, total, taxInclusive: !!inv.tax_inclusive,
    paid, remaining, currencyCode: ex.currencyCode, meta: PURCHASE_META, banks: [], notes: inv.notes, currency: ex.currency, branchId: inv.branch_id ?? null,
  }, org, lang, pp);
}
