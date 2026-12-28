// =============================================================
// deliveryNote.ts — نموذج طباعة «مذكرة تسليم». كميات فقط بلا أسعار. عربي/English/ثنائي حسب تفضيلات الطباعة.
// مستند متابعة: لا يحمل QR ضريبيًا. المذكرة الملغاة تُختم «ملغاة».
// =============================================================
import type { PrintOrg } from "../sales/salesInvoiceApi";
import { browserStore, loadPrintPrefs, makeT, resolveDocLang, type PrintPrefs } from "../branchSettings/printPrefs";
import { esc, printFooterHTML, printHeaderHTML } from "./brandPrint";
import { documentHTML, itemsTableHTML, type CellV, type Col } from "./printCore";
import { shelfCompare } from "../inventory/stocktake/stocktakeLogic";

export type DeliveryPrintLine = { code?: string | null; description?: string | null; unit?: string | null; qty: number; invoiced?: number | null; before?: number | null; shelf?: string | null };
export type DeliveryPrintData = {
  number: string; date: string; invoiceNo: string; invoiceDate?: string | null; customer: string; customerPhone?: string | null; branchLabel?: string | null;
  receiver?: string | null; receiverPhone?: string | null; driver?: string | null; vehicle?: string | null; notes?: string | null;
  items: DeliveryPrintLine[]; cancelled?: boolean; showBalance?: boolean; branchId?: number | null;
};

export function buildDeliveryNoteHTML(d: DeliveryPrintData, org: PrintOrg, ui: "ar" | "en", ppIn?: PrintPrefs): string {
  const pp = ppIn ?? loadPrintPrefs(browserStore(), d.branchId ?? null);
  const { ar, lang } = resolveDocLang(pp, ui); const T = makeT(pp, ui);
  const title = T("Delivery Note", "مذكرة تسليم");
  const cell = (k: string, v: string | null | undefined, ltr = false): string => `<td class="k" style="font-weight:700;white-space:nowrap">${esc(k)}</td><td${ltr ? ' dir="ltr" style="text-align:start"' : ""}>${esc(v || "—")}</td>`;
  const grid = `<table class="no-split" style="width:100%;margin:6px 0 10px"><tbody>
    <tr>${cell(T("Note No", "رقم المذكرة"), d.number, true)}${cell(T("Date", "التاريخ"), d.date, true)}</tr>
    <tr>${cell(T("Invoice No", "رقم الفاتورة"), d.invoiceNo, true)}${cell(T("Invoice date", "تاريخ الفاتورة"), d.invoiceDate, true)}</tr>
    <tr>${cell(T("Customer", "العميل"), d.customer)}${cell(T("Customer phone", "جوال العميل"), d.customerPhone, true)}</tr>
    <tr>${cell(T("Branch", "الفرع"), d.branchLabel)}${cell(T("Receiver", "المستلم"), d.receiver)}</tr>
    ${(d.receiverPhone || d.driver || d.vehicle) ? `<tr>${cell(T("Receiver phone", "جوال المستلم"), d.receiverPhone, true)}${cell(T("Driver / Vehicle", "السائق / السيارة"), [d.driver, d.vehicle].filter(Boolean).join(" — "))}</tr>` : ""}
  </tbody></table>`;
  const bal = !!d.showBalance;
  // موقع الرف: يظهر عمود «الرف» وتُرتَّب الأسطر حسب الرف (ترتيب التجهيز) فقط إن وُجد رف لصنف واحد على الأقل
  const hasShelf = d.items.some((i) => (i.shelf ?? "").trim() !== "");
  const lines = hasShelf ? [...d.items].sort((a, b) => shelfCompare(a.shelf, b.shelf)) : d.items;
  const cols: Col[] = [{ label: "#", width: "8mm", align: "center" }, ...(hasShelf ? [{ label: T("Shelf", "الرف"), align: "start" as const, width: "20mm" }] : []), { label: T("Code", "الكود"), align: "start", width: "28mm" }, { label: T("Item", "الصنف"), align: "start" }, { label: T("Unit", "الوحدة"), align: "center", width: "16mm" },
    ...(bal ? [{ label: T("Invoiced", "المفوتر"), align: "center" as const, width: "20mm" }, { label: T("Delivered before", "مسلَّم سابقًا"), align: "center" as const, width: "24mm" }] : []),
    { label: T("Delivered qty", "الكمية المسلَّمة"), align: "center", width: "26mm" }];
  const q = (n: number | null | undefined): string => (n == null ? "—" : (Math.round(n * 1000) / 1000).toLocaleString("en-US", { maximumFractionDigits: 3 }));
  const rows: CellV[][] = lines.map((i, k) => [String(k + 1), ...(hasShelf ? [(i.shelf ?? "").trim() || "—"] : []), i.code || "—", i.description || "—", i.unit || "—", ...(bal ? [q(i.invoiced), q(i.before)] : []), q(i.qty)]);
  const total = d.items.reduce((s, i) => s + (Number(i.qty) || 0), 0);
  const sig = (en: string, a: string): string => `<div style="flex:1;border:1px solid #000;padding:6px 10px;min-height:26mm"><div style="font-weight:700;font-size:10.5pt">${esc(T(en, a))}</div>
    <div style="margin-top:8mm;font-size:10pt;border-top:1px solid #000;padding-top:3px">${esc(T("Name / Signature", "الاسم / التوقيع"))}</div><div style="font-size:10pt;margin-top:3mm">${esc(T("Date", "التاريخ"))}: ____ / ____ / ________</div></div>`;
  const stamp = d.cancelled ? `<div style="position:fixed;top:42%;left:0;right:0;text-align:center;font-size:64pt;font-weight:800;color:rgba(200,0,0,.18);transform:rotate(-18deg);pointer-events:none">${esc(T("CANCELLED", "ملغاة"))}</div>` : "";
  const main = `${stamp}<div style="display:flex;justify-content:space-between;align-items:flex-end;margin-bottom:6px"><h2 class="doc-title" style="margin:0">${esc(title)}</h2>${d.cancelled ? `<span style="font-size:10.5pt;border:1px solid #000;padding:1px 8px">${esc(T("Cancelled", "ملغاة"))}</span>` : ""}</div>
${grid}${itemsTableHTML(cols, rows)}
<table class="no-split" style="margin-top:6px"><tr><th style="text-align:start">${esc(T("Total delivered quantity", "إجمالي الكمية المسلَّمة"))}</th><td class="num" style="width:30%;font-weight:800">${q(total)}</td></tr></table>
${d.notes ? `<p style="font-size:11pt"><b>${esc(T("Notes", "ملاحظات"))}:</b> ${esc(d.notes)}</p>` : ""}
<p style="font-size:10pt;margin:8px 0 0">${esc(T("The receiver acknowledges receiving the goods above in good condition.", "يقرّ المستلم باستلام البضاعة الموضحة أعلاه سليمة."))}</p>
<div class="no-split" style="margin-top:14px;display:flex;gap:14px">${sig("Delivered by", "المسلِّم")}${sig("Received by", "المستلم")}</div>`;
  return documentHTML({ title: `${title} ${d.number}`, lang, ar, pp, header: printHeaderHTML({ org, pp, ar, T }), main, footer: printFooterHTML({ pp, T }) }).replace("<body>", `<body data-doc="delivery_note" data-bi="${pp.docLang === "bi" ? "1" : "0"}">`);
}
