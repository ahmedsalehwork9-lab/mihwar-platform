// =============================================================
// src/pages/accounting/shared/printReport.ts
// طباعة تقارير جدولية موحّدة (نفس مظهر القوائم المالية): ترويسة المؤسسة + عنوان + جدول + إجماليات.
// buildReportHTML دالة نقية قابلة للاختبار؛ openPrint تفتح نافذة الطباعة.
// =============================================================
import type { PrintOrg } from "../../sales/salesInvoiceApi";
import { browserStore, loadPrintPrefs } from "../../branchSettings/printPrefs";
import { printFooterHTML, printHeaderHTML } from "../../print/brandPrint";
import { documentHTML, printInWindow } from "../../print/printCore";

export type ReportCol = { label: string; align?: "start" | "end" | "center"; mono?: boolean; ltr?: boolean; /** يحفظ المسافات البادئة (إزاحة هرمية) */ pre?: boolean };
export type Cell = string | number | null | undefined;
export type ReportOpts = {
  title: string; subtitle?: string; orgName: string; taxNumber?: string | null; logoUrl?: string | null; address?: string | null;
  dir: "rtl" | "ltr"; cols: ReportCol[]; rows: Cell[][]; totals?: Cell[] | null; note?: string | null; lang?: "ar" | "en";
  /** فهارس صفوف تُعرض كعناوين أقسام تمتد على كل الأعمدة (الخلية الأولى فقط). */
  sectionRows?: number[];
  /** فهارس صفوف تُعرض بخط ثقيل وخلفية رمادية (إجماليات فرعية). */
  strongRows?: number[];
};

export const esc = (s: unknown): string => String(s ?? "").replace(/[&<>"]/g, (c) => (c === "&" ? "&amp;" : c === "<" ? "&lt;" : c === ">" ? "&gt;" : "&quot;"));
export const fmtNum = (n: number): string => (Math.round(n * 100) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const cellText = (c: Cell): string => (typeof c === "number" ? fmtNum(c) : esc(c ?? ""));

/** أكثر من هذا العدد من الأعمدة → A4 أفقي (الاستثناء الوحيد من العمودي). */
export const LANDSCAPE_COLS = 7;

export function buildReportHTML(o: ReportOpts): string {
  const ar = o.dir === "rtl";
  const pp = loadPrintPrefs(browserStore(), null);
  const T = (en: string, a: string): string => (ar ? a : en);
  const sec = new Set(o.sectionRows || []); const strongSet = new Set(o.strongRows || []);
  const al = (a?: string): string => (a === "end" ? "end" : a === "center" ? "center" : "start");
  const th = (c: ReportCol): string => `<th style="text-align:${al(c.align)}">${esc(c.label)}</th>`;
  const td = (v: Cell, c: ReportCol, strong = false): string => {
    const isNum = typeof v === "number"; const align = c.align ?? (isNum ? "end" : "start");
    const ltr = c.ltr || isNum || c.mono;
    return `<td style="text-align:${al(align)};${ltr ? "direction:ltr;unicode-bidi:plaintext;white-space:nowrap;" : ""}${isNum || c.mono ? "font-variant-numeric:tabular-nums;" : ""}${c.pre ? "white-space:pre;" : ""}${strong ? "font-weight:800;background:#e5e5e5;" : ""}">${cellText(v)}</td>`;
  };
  const body = o.rows.map((r, i) => sec.has(i)
    ? `<tr><td colspan="${o.cols.length}" style="background:#e5e5e5;font-weight:800">${cellText(r[0])}</td></tr>`
    : `<tr>${o.cols.map((c, k) => td(r[k], c, strongSet.has(i))).join("")}</tr>`).join("");
  const foot = o.totals ? `<tr class="no-split">${o.cols.map((c, k) => td(o.totals![k], c, true)).join("")}</tr>` : "";
  const org: PrintOrg = { name: o.orgName, tax_number: o.taxNumber ?? null, commercial_registration: null, phone: null, address: o.address ?? null, logo_url: o.logoUrl ?? null };
  const main = `<h2 class="doc-title">${esc(o.title)}</h2>${o.subtitle ? `<div style="font-size:11pt;margin-bottom:8px">${esc(o.subtitle)}</div>` : ""}
<table style="font-size:10.5pt"><thead><tr>${o.cols.map(th).join("")}</tr></thead><tbody>${body}${foot}</tbody></table>${o.note ? `<div style="margin-top:10px;font-size:10.5pt">${esc(o.note)}</div>` : ""}`;
  return documentHTML({ title: o.title, lang: ar ? "ar" : "en", ar, pp, header: printHeaderHTML({ org, pp, ar, T }), main, footer: printFooterHTML({ pp, T }), landscape: o.cols.length > LANDSCAPE_COLS });
}

/** عدة تقارير متماثلة (مثل كشوف حساب عملاء) في مستند طباعة واحد: كل تقرير في صفحة/صفحات مستقلة بترويسته. */
export function buildReportBatchHTML(list: ReportOpts[]): string {
  if (!list.length) return "";
  const docs = list.map((o) => buildReportHTML(o));
  const mains = docs.map((h) => (h.match(/<table class="shell"><tbody><tr><td>([\s\S]*)<\/td><\/tr><\/tbody>\s*<tfoot>/) ?? [])[1] ?? "");
  const first = docs[0]!;
  const joined = mains.map((m, i) => `<div style="${i < mains.length - 1 ? "page-break-after:always;break-after:page;" : ""}">${m}</div>`).join("");
  return first.replace(mains[0]!, joined);
}

/** تفتح نافذة الطباعة (بعد جاهزية الخطوط). تُرجع false عند حجب النوافذ المنبثقة. */
export function openPrint(html: string): boolean { return printInWindow(html); }
