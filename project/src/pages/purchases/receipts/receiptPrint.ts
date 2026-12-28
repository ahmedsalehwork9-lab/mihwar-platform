// =============================================================
// src/pages/purchases/receipts/receiptPrint.ts
// سند استلام بضاعة (A4) بنفس تصميم سندات المخزون: مرجع أمر الشراء، المورد، المطلوب/المستلَم/المتبقي. قراءة فقط.
// =============================================================
import type { PrintOrg } from "../../sales/salesInvoiceApi";
import { browserStore, loadPrintPrefs, makeT } from "../../branchSettings/printPrefs";
import { buildQuotationFormHTML, type FormMeta } from "../../print/quotationForm";
import type { ReceiptLine, ReceiptRow } from "./receiptsLogic";

const META: FormMeta = {
  titleEn: "Goods Receipt Note", titleAr: "سند استلام بضاعة", numberEn: "Receipt No", numberAr: "رقم الاستلام",
  partyEn: "Supplier", partyAr: "المورد", left: ["Received by", "المستلِم"], right: ["Delivered by", "المسلِّم"], banks: false, typeEn: "Goods receipt", typeAr: "استلام بضاعة",
  plain: { priceEn: "Order cost", priceAr: "تكلفة الأمر", amountEn: "Value", amountAr: "القيمة", totalEn: "Total received value at order cost", totalAr: "إجمالي قيمة المستلَم بتكلفة الأمر" },
};
const q3 = (n: number): string => String(Math.round(n * 1000) / 1000);

export function buildReceiptHTML(r: ReceiptRow, lines: ReceiptLine[], org: PrintOrg, currency: string, lang: "ar" | "en"): string {
  const branchId = r.po?.branch_id ?? null;
  const pp = loadPrintPrefs(browserStore(), branchId);
  const T = makeT(pp, lang);
  const items = lines.map((l) => ({
    code: l.code || null,
    description: `${l.name || "—"} — ${T(`ordered ${q3(l.ordered)}, received to date ${q3(l.receivedToDate)}, remaining ${q3(l.remaining)}`, `مطلوب ${q3(l.ordered)}، مستلَم حتى الآن ${q3(l.receivedToDate)}، متبقٍ ${q3(l.remaining)}`)}`,
    qty: l.qty, unit_price: l.cost, line_total: l.value,
  }));
  const total = Math.round(items.reduce((a, i) => a + i.line_total, 0) * 100) / 100;
  const cancelled = r.grn.status === "cancelled";
  const notes = [r.grn.notes, cancelled ? T(`Cancelled: ${r.grn.cancel_reason ?? ""}`, `ملغى: ${r.grn.cancel_reason ?? ""}`) : ""].filter(Boolean).join(" — ");
  return buildQuotationFormHTML({
    number: r.label, date: r.grn.date,
    info: [[T("Purchase order", "أمر الشراء"), r.poLabel], [T("Status", "الحالة"), cancelled ? T("Cancelled", "ملغى") : T("Posted", "مسجَّل")]],
    customer: { name: r.supplier || "—" }, items, subtotal: total, discount: 0, taxRate: 0, tax: 0, total, taxInclusive: false,
    meta: META, banks: [], notes: notes || null, currency, branchId,
  }, org, lang, pp);
}
