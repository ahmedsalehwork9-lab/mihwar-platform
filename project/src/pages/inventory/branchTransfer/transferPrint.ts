// =============================================================
// src/pages/inventory/branchTransfer/transferPrint.ts
// سند تحويل مخزني بين الفروع (A4) بنفس تصميم عرض السعر/الفاتورة. قراءة فقط، لا يغيّر أي بيانات.
// =============================================================
import type { PrintOrg } from "../../sales/salesInvoiceApi";
import { browserStore, loadPrintPrefs, makeT } from "../../branchSettings/printPrefs";
import { buildQuotationFormHTML, type FormMeta } from "../../print/quotationForm";
import { STATUS_TXT, transferLabel, type TransferRow } from "./transferLogic";
import type { TransferItemRow } from "./transferApi";

const META: FormMeta = {
  titleEn: "Stock Transfer Note", titleAr: "سند تحويل مخزني بين الفروع", numberEn: "Transfer No", numberAr: "رقم التحويل",
  partyEn: "Transfer", partyAr: "التحويل", left: ["Sent by", "أرسله"], right: ["Received by", "استلمه"], banks: false, typeEn: "Stock transfer", typeAr: "تحويل مخزني",
  plain: { priceEn: "Unit cost", priceAr: "التكلفة", amountEn: "Value", amountAr: "القيمة", totalEn: "Total value at cost", totalAr: "إجمالي القيمة بالتكلفة" },
};

export function buildTransferHTML(r: TransferRow, items: TransferItemRow[], org: PrintOrg, currency: string, lang: "ar" | "en"): string {
  const pp = loadPrintPrefs(browserStore(), r.fromBranch);
  const T = makeT(pp, lang);
  const qItems = items.map((i) => ({ code: i.code || null, description: (i.name || "—") + (i.received != null && i.received < i.qty ? T(` — sent ${i.qty}, received ${i.received}, shortage ${Math.round((i.qty - i.received) * 1000) / 1000} returned to sender`, ` — مرسل ${i.qty}، مستلم ${i.received}، النقص ${Math.round((i.qty - i.received) * 1000) / 1000} عاد للمرسِل`) : ""), qty: i.received ?? i.qty, unit_price: i.cost, line_total: Math.round((i.received ?? i.qty) * i.cost * 100) / 100 }));
  const total = Math.round(qItems.reduce((a, i) => a + i.line_total, 0) * 100) / 100;
  const st = STATUS_TXT[r.status];
  return buildQuotationFormHTML({
    number: transferLabel(r.no, r.year), date: r.sentAt.slice(0, 10),
    info: [[T("From branch", "من فرع"), r.fromName], [T("To branch", "إلى فرع"), r.toName], [T("Status", "الحالة"), lang === "en" ? st.en : st.ar], ...(r.receivedAt ? [[T("Received on", "تاريخ الاستلام"), r.receivedAt.slice(0, 10)] as [string, string]] : [])],
    customer: { name: T(`From branch «${r.fromName}» to branch «${r.toName}»`, `من فرع «${r.fromName}» إلى فرع «${r.toName}»`) }, items: qItems, subtotal: total, discount: 0, taxRate: 0, tax: 0, total, taxInclusive: false,
    meta: META, banks: [], notes: r.notes || null, currency, branchId: r.fromBranch,
  }, org, lang, pp);
}
