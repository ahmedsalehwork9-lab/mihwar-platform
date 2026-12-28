// =============================================================
// src/pages/inventory/goodsIssue/issuePrint.ts
// سند إخراج بضاعة (A4) بنفس تصميم سند التحويل: مع خانتي توقيع المسلِّم والمستلِم. قراءة فقط.
// =============================================================
import type { PrintOrg } from "../../sales/salesInvoiceApi";
import { browserStore, loadPrintPrefs, makeT } from "../../branchSettings/printPrefs";
import { buildQuotationFormHTML, type FormMeta } from "../../print/quotationForm";
import { ISSUE_STATUS_TXT, issueLabel, reasonText, r2, type IssueRow } from "./issueLogic";
import type { IssueItemRow } from "./issueApi";

const META: FormMeta = {
  titleEn: "Goods Issue Voucher", titleAr: "سند إخراج بضاعة", numberEn: "Voucher No", numberAr: "رقم السند",
  partyEn: "Issue", partyAr: "الإخراج", left: ["Issued by", "المسلِّم"], right: ["Received by", "المستلِم"], banks: false, typeEn: "Goods issue", typeAr: "إخراج بضاعة",
  plain: { priceEn: "Unit cost", priceAr: "التكلفة", amountEn: "Value", amountAr: "القيمة", totalEn: "Total value at cost", totalAr: "إجمالي القيمة بالتكلفة" },
};

export function buildIssueHTML(r: IssueRow, items: IssueItemRow[], org: PrintOrg, currency: string, lang: "ar" | "en", accountLabel: string): string {
  const pp = loadPrintPrefs(browserStore(), r.branchId);
  const T = makeT(pp, lang);
  const qItems = items.map((i) => ({ code: i.code || null, description: i.name || "—", qty: i.qty, unit_price: i.cost, line_total: r2(i.qty * i.cost) }));
  const total = r2(qItems.reduce((a, i) => a + i.line_total, 0));
  const st = ISSUE_STATUS_TXT[r.status];
  const notes = [r.notes, r.status === "cancelled" && r.cancelReason ? T(`Cancelled: ${r.cancelReason}`, `سبب الإلغاء: ${r.cancelReason}`) : ""].filter(Boolean).join(" — ");
  return buildQuotationFormHTML({
    number: issueLabel(r.no, r.year), date: r.date,
    info: [[T("Branch", "الفرع"), r.branchName], [T("Reason", "السبب"), reasonText(r.reason, lang)], [T("Charged to", "يُحمَّل على"), accountLabel], [T("Status", "الحالة"), lang === "en" ? st.en : st.ar]],
    customer: { name: r.recipient || T("Internal", "داخلي") }, items: qItems, subtotal: total, discount: 0, taxRate: 0, tax: 0, total, taxInclusive: false,
    meta: META, banks: [], notes: notes || null, currency, branchId: r.branchId,
  }, org, lang, pp);
}
