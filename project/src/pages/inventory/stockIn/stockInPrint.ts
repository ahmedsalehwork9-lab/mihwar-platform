// =============================================================
// stockInPrint.ts — سند إدخال بضاعة (A4) بنفس تصميم سند الإخراج: مع خانتي توقيع المسلِّم وأمين المخزن. قراءة فقط.
// =============================================================
import type { PrintOrg } from "../../sales/salesInvoiceApi";
import { browserStore, loadPrintPrefs, makeT } from "../../branchSettings/printPrefs";
import { buildQuotationFormHTML, type FormMeta } from "../../print/quotationForm";
import { IN_STATUS_TXT, inLabel, reasonText, r2, type InRow } from "./stockInLogic";
import type { InItemRow } from "./stockInApi";

const META: FormMeta = {
  titleEn: "Stock In Voucher", titleAr: "سند إدخال بضاعة", numberEn: "Voucher No", numberAr: "رقم السند",
  partyEn: "Source", partyAr: "المصدر", left: ["Delivered by", "المسلِّم"], right: ["Received by (storekeeper)", "المستلِم (أمين المخزن)"], banks: false, typeEn: "Stock in", typeAr: "إدخال بضاعة",
  plain: { priceEn: "Unit cost", priceAr: "التكلفة", amountEn: "Value", amountAr: "القيمة", totalEn: "Total value at cost", totalAr: "إجمالي القيمة بالتكلفة" },
};

export function buildStockInHTML(r: InRow, items: InItemRow[], org: PrintOrg, currency: string, lang: "ar" | "en", accountLabel: string): string {
  const pp = loadPrintPrefs(browserStore(), r.branchId);
  const T = makeT(pp, lang);
  const qItems = items.map((i) => ({ code: i.code || null, description: i.name || "—", qty: i.qty, unit_price: i.unitCost, line_total: r2(i.qty * i.unitCost) }));
  const total = r2(qItems.reduce((a, i) => a + i.line_total, 0));
  const st = IN_STATUS_TXT[r.status];
  const notes = [r.notes, r.status === "cancelled" && r.cancelReason ? T(`Cancelled: ${r.cancelReason}`, `سبب الإلغاء: ${r.cancelReason}`) : ""].filter(Boolean).join(" — ");
  return buildQuotationFormHTML({
    number: inLabel(r.no, r.year), date: r.date,
    info: [[T("Branch", "الفرع"), r.branchName], [T("Reason", "السبب"), reasonText(r.reason, lang)], [T("Credit account", "الحساب الدائن"), accountLabel], [T("Status", "الحالة"), lang === "en" ? st.en : st.ar]],
    customer: { name: r.source || T("Internal", "داخلي") }, items: qItems, subtotal: total, discount: 0, taxRate: 0, tax: 0, total, taxInclusive: false,
    meta: META, banks: [], notes: notes || null, currency, branchId: r.branchId,
  }, org, lang, pp);
}
