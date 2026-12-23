// =============================================================
// src/pages/sales/salesInvoicePrint.ts
// طباعة فاتورة المبيعات (A4) ثنائية اللغة RTL/LTR. تستعمل بيانات الفاتورة المحفوظة فقط.
// =============================================================
import type { GLSalesInvoice } from "../lib/accountingDb";
import type { PrintOrg } from "./salesInvoiceApi";
import { browserStore, loadPrintPrefs, makeT, saudiDocPrefs } from "../branchSettings/printPrefs";
import { invoiceLabel } from "../branchSettings/docNumbers";
import { buildQuotationFormHTML, inferInclusive, type FormMeta } from "../print/quotationForm";
import { effectiveRate } from "../print/vat";
import { invoiceTitle, issueTime, qrAllowed, qrSvg, zatcaQrHTML } from "../print/zatca";
import { buyerForPrint, orgForPrint } from "./issueSnapshot";

type Item = { description?: string; product_code?: string | null; qty?: number; unit_price?: number; line_total?: number };

export type PrintExtra = { dueDate?: string | null; customerRef?: string | null; salesperson?: string | null; discountTotal?: number; paymentLabel: string; currency: string; /** رمز ISO للمبلغ كتابةً (إن اختلف عن الرمز المعروض) */ currencyCode?: string; customerCenter?: string | null; customerTax?: string | null; customerPhone?: string | null; customerAddress?: string | null; /** QR المرحلة الثانية الموقّع (Base64) */ zatcaQr?: string | null; /** الفرع مفعّل لكن تعذّر الإصدار: لا يُطبع QR */ zatcaFailed?: boolean };

/** وقت الفاتورة لرمز QR: وقت الإنشاء المخزّن إن وُجد وإلا تاريخ الفاتورة (UTC). */
export function invoiceTimestamp(inv: Pick<GLSalesInvoice, "date" | "created_at"> & { issued_at?: string | null }): string {
  const t = (inv.issued_at || inv.created_at) ? Date.parse((inv.issued_at || inv.created_at) as string) : NaN;
  return Number.isNaN(t) ? `${inv.date}T00:00:00Z` : new Date(t).toISOString().replace(/\.\d{3}Z$/, "Z");
}

const INVOICE_META: FormMeta = { titleEn: "Tax Invoice — Sales", titleAr: "فاتورة ضريبية — مبيعات", numberEn: "Invoice No", numberAr: "رقم الفاتورة", partyEn: "Customer", partyAr: "العميل", left: ["Prepared by", "أعدّه"], right: ["Receiver signature", "توقيع المستلم"], banks: true, typeEn: "Tax invoice", typeAr: "فاتورة ضريبية" };

export function buildInvoiceHTML(inv: GLSalesInvoice, liveOrg: PrintOrg, exLive: PrintExtra, langReq: "ar" | "en"): string {
  // لقطة الإصدار (إن وُجدت) تحكم البائع والمشتري ووقت الإصدار: إعادة الطباعة = نفس المستند
  const org = orgForPrint(liveOrg, inv.issue_snapshot); const buyer = buyerForPrint(inv.issue_snapshot, { tax: exLive.customerTax, address: exLive.customerAddress });
  const ex: PrintExtra = { ...exLive, customerTax: buyer.tax, customerAddress: buyer.address };
  // الفاتورة الضريبية في السعودية بالعربية إلزامًا: لا تُطبع بالإنجليزية وحدها (منشآت الدول الأخرى تتبع اللغة المطلوبة)
  const lang: "ar" | "en" = (org.country ?? "").toUpperCase() === "SA" ? "ar" : langReq;
  const pp = saudiDocPrefs(loadPrintPrefs(browserStore(), inv.branch_id ?? null), org.country, langReq);
  const T = makeT(pp, lang);
  const items = ((inv.items as unknown) as Item[]) || [];
  const paid = Number(inv.paid_amount) || 0;
  const total = Number(inv.total) || 0; const tax = Number(inv.tax_amount) || 0;
  const remaining = Math.max(0, Math.round((total - paid) * 100) / 100);
  const rate = effectiveRate(inv.tax_rate);
  const qItems = items.map((it) => ({ code: it.product_code ?? null, description: it.description || "—", qty: Number(it.qty) || 0, unit_price: Number(it.unit_price) || 0, line_total: Number(it.line_total) || 0 }));
  const sumLines = qItems.reduce((a, i) => a + i.line_total, 0);
  const ttl = invoiceTitle(ex.customerTax, { en: "Sales", ar: "مبيعات" }); const itime = issueTime(inv.issued_at || inv.created_at);
  const info: [string, string][] = [
    ...(itime ? [[T("Issue time", "وقت الإصدار"), itime] as [string, string]] : []),
    ...(ex.dueDate ? [[T("Due date", "تاريخ الاستحقاق"), ex.dueDate] as [string, string]] : []),
    ...(ex.customerRef ? [[T("Customer ref", "مرجع العميل"), ex.customerRef] as [string, string]] : []),
    ...(ex.salesperson ? [[T("Salesperson", "مندوب المبيعات"), ex.salesperson] as [string, string]] : []),
    ...(ex.customerCenter ? [[T("Category / center", "الفئة / المركز"), ex.customerCenter] as [string, string]] : []),
    [T("Payment", "الدفع"), ex.paymentLabel],
  ];
  const qr = inv.invoice_no && ex.zatcaQr ? `<div data-zatca-qr style="break-inside:avoid">${qrSvg(ex.zatcaQr, 110)}</div>` : inv.invoice_no && qrAllowed(org) && !ex.zatcaFailed
    ? zatcaQrHTML({ seller: org.name ?? "", vatNumber: org.tax_number ?? "", timestamp: invoiceTimestamp(inv), total, vat: tax })
    : "";
  return buildQuotationFormHTML({
    number: inv.invoice_no ? invoiceLabel(Number(inv.invoice_no), Number(inv.invoice_year) || Number(String(inv.date).slice(0, 4)), pp.invPrefix) : T("Draft preview", "معاينة — غير مرحّلة"), date: inv.date, info,
    customer: { name: inv.customer_name || T("Cash customer", "عميل نقدي"), taxNo: ex.customerTax ?? null, phone: ex.customerPhone ?? null, address: ex.customerAddress ?? null },
    items: qItems, subtotal: Number(inv.subtotal) || 0, discount: ex.discountTotal ?? 0, preDiscount: ex.discountTotal ?? 0, taxRate: rate, tax, total, taxInclusive: inferInclusive(sumLines, total, tax),
    paid, remaining, qr, currencyCode: ex.currencyCode, meta: { ...INVOICE_META, titleEn: ttl.en, titleAr: ttl.ar }, banks: [], notes: inv.notes, currency: ex.currency, branchId: inv.branch_id ?? null
  }, org, lang, pp);
}

export { printHTML } from "../print/printCore";
