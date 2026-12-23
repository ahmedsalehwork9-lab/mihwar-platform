// =============================================================
// debitNotePrint.ts — مستند إشعار مدين (A4): عربي إلزامًا لمنشأة السعودية، QR بوقت الإصدار المخزَّن، والبائع/المشتري من لقطة الإصدار.
// =============================================================
import type { PrintOrg } from "../salesInvoiceApi";
import { orgForPrint } from "../issueSnapshot";
import { browserStore, loadPrintPrefs, makeT, saudiDocPrefs } from "../../branchSettings/printPrefs";
import { invoiceLabelLong } from "../../branchSettings/docNumbers";
import { buildQuotationFormHTML, inferInclusive, type FormMeta } from "../../print/quotationForm";
import { qrAllowed, qrSvg, zatcaQrHTML } from "../../print/zatca";
import type { ZatcaPrint } from "../salesReturnPrint";
import { debitLabel } from "./debitLogic";
import type { DebitNote } from "./debitApi";

const META: FormMeta = { titleEn: "Debit Note", titleAr: "إشعار مدين", numberEn: "Debit Note No", numberAr: "رقم الإشعار", partyEn: "Customer", partyAr: "العميل", left: ["Prepared by", "أعدّه"], right: ["Customer signature", "توقيع العميل"], banks: false, typeEn: "Debit note", typeAr: "إشعار مدين" };

export function debitIssueStamp(n: Pick<DebitNote, "issued_at" | "created_at" | "date">): string {
  const t = Date.parse(n.issued_at || n.created_at);
  return Number.isNaN(t) ? `${n.date}T00:00:00Z` : new Date(t).toISOString().replace(/\.\d{3}Z$/, "Z");
}

export function buildDebitNoteHTML(n: DebitNote, liveOrg: PrintOrg, currency: string, langReq: "ar" | "en", z?: ZatcaPrint): string {
  const org = orgForPrint(liveOrg, n.issue_snapshot);
  const lang: "ar" | "en" = (org.country ?? "").toUpperCase() === "SA" ? "ar" : langReq;
  const pp = saudiDocPrefs(loadPrintPrefs(browserStore(), n.branch_id ?? null), org.country, langReq); const T = makeT(pp, lang);
  const b = n.issue_snapshot?.buyer; const sub = Number(n.subtotal) || 0, tax = Number(n.tax_amount) || 0, total = Number(n.total) || 0;
  const rate = sub > 0 ? Math.round((tax / sub) * 10000) / 100 : 0;
  const items = (Array.isArray(n.items) ? n.items : []).map((it) => ({ description: it.description || "—", qty: Number(it.qty) || 0, unit_price: Number(it.unit_price) || 0, line_total: Number(it.line_total) || 0 }));
  const sumLines = items.reduce((a, i) => a + i.line_total, 0);
  const st = debitIssueStamp(n); const d = new Date(st); const p2 = (x: number): string => String(x).padStart(2, "0");
  const qr = z?.qr ? `<div data-zatca-qr style="break-inside:avoid">${qrSvg(z.qr, 110)}</div>` : qrAllowed(org) && !z?.failed ? zatcaQrHTML({ seller: org.name ?? "", vatNumber: org.tax_number ?? "", timestamp: st, total, vat: tax }) : "";
  return buildQuotationFormHTML({
    number: debitLabel(Number(n.debit_no), Number(n.debit_year), pp.invPrefix), date: n.date,
    info: [[T("Issue time", "وقت الإصدار"), `${p2(d.getHours())}:${p2(d.getMinutes())}`], [T("Original invoice", "الفاتورة الأصلية"), invoiceLabelLong(Number(n.original_invoice_no), Number(n.original_invoice_year), pp.invPrefix)], [T("Reason", "السبب"), (n.reason ?? "").trim() || "—"], [T("Settlement", "التسوية"), n.mode === "cash" ? T("Cash", "نقدًا") : T("On account", "على حساب العميل")]],
    customer: { name: n.customer_name || T("Cash customer", "عميل نقدي"), taxNo: b?.tax_number ?? null, address: [b?.address, b?.city].filter(Boolean).join("، ") || null },
    items, subtotal: sub, discount: 0, taxRate: rate, tax, total, taxInclusive: inferInclusive(sumLines, total, tax), qr,
    meta: META, banks: [], notes: null, currency, branchId: n.branch_id ?? null,
  }, org, lang, pp);
}
