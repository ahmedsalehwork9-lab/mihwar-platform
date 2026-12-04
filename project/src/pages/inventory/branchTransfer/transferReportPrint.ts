// =============================================================
// src/pages/inventory/branchTransfer/transferReportPrint.ts
// طباعة تقرير التحويلات بين الفروع (A4 أفقي). قراءة فقط، دالة نقية تُرجع HTML.
// =============================================================
import { esc } from "../../print/brandPrint";
import { STATUS_TXT } from "./transferLogic";
import type { ReportRow, ReportTotals } from "./transferReport";

const n2 = (n: number): string => (Math.round(n * 100) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const n3 = (n: number): string => (Math.round(n * 1000) / 1000).toLocaleString("en-US", { maximumFractionDigits: 3 });
export const REPORT_PRINT_MAX = 2000;

export function buildReportHTML(rows: ReportRow[], tot: ReportTotals, o: { orgName: string; from: string; to: string; currency: string; lang: "ar" | "en" }): string {
  const ar = o.lang === "ar"; const T = (en: string, a: string): string => (ar ? a : en);
  const shown = rows.slice(0, REPORT_PRINT_MAX);
  const head = [T("No.", "الرقم"), T("Date", "التاريخ"), T("From", "من"), T("To", "إلى"), T("Status", "الحالة"), T("Item", "الصنف"), T("Sent", "المرسل"), T("Received", "المستلم"), T("Shortage", "النقص"), T(`Value (${o.currency})`, `القيمة (${o.currency})`)];
  const body = shown.map((r) => `<tr><td dir="ltr">${esc(r.label)}</td><td dir="ltr">${esc(r.date)}</td><td>${esc(r.fromName)}</td><td>${esc(r.toName)}</td><td>${esc(STATUS_TXT[r.status][o.lang])}</td>`
    + `<td>${esc(r.code)} ${esc(r.name)}</td><td class="n">${n3(r.sent)}</td><td class="n">${r.received == null ? "—" : n3(r.received)}</td>`
    + `<td class="n"${r.shortage > 0 ? ' style="font-weight:700"' : ""}>${r.shortage > 0 ? n3(r.shortage) : "—"}</td><td class="n">${n2(r.sentValue)}</td></tr>`).join("");
  const kp: [string, string][] = [[T("Lines", "السطور"), String(tot.lines)], [T("Sent", "المرسل"), n3(tot.sent)], [T("Received", "المستلم"), n3(tot.received)], [T("Shortage", "النقص"), n3(tot.shortage)], [T("Shortage value", "قيمة النقص"), n2(tot.shortageValue)], [T("Sent value", "قيمة المرسل"), n2(tot.sentValue)]];
  return `<!doctype html><html lang="${o.lang}" dir="${ar ? "rtl" : "ltr"}"><head><meta charset="utf-8"><title>${esc(T("Branch transfers report", "تقرير التحويلات بين الفروع"))}</title>
<style>@page{size:A4 landscape;margin:10mm}body{font-family:Tahoma,Arial,sans-serif;color:#000;font-size:9.5pt}h1{font-size:15pt;margin:0 0 2px}.sub{color:#333;margin-bottom:8px}
.k{display:flex;gap:8px;margin:8px 0}.k div{flex:1;border:1px solid #000;padding:4px 6px;text-align:center}.k b{display:block;font-size:11pt}
table{width:100%;border-collapse:collapse}th,td{border:1px solid #444;padding:3px 5px;text-align:start}th{background:#e8e8e8}td.n{text-align:end;font-variant-numeric:tabular-nums}tr{page-break-inside:avoid}thead{display:table-header-group}</style></head><body>
<h1>${esc(o.orgName)} — ${esc(T("Branch transfers report", "تقرير التحويلات بين الفروع"))}</h1><div class="sub">${esc(T("Period", "الفترة"))}: <span dir="ltr">${esc(o.from)} → ${esc(o.to)}</span></div>
<div class="k">${kp.map(([k, v]) => `<div>${esc(k)}<b>${esc(v)}</b></div>`).join("")}</div>
<table><thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>${body}</tbody></table>
${rows.length > shown.length ? `<p>${esc(T(`Showing first ${shown.length} of ${rows.length} rows.`, `تُعرض أول ${shown.length} من ${rows.length} سطر.`))}</p>` : ""}</body></html>`;
}
