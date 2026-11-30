// =============================================================
// src/pages/print/voucherPro.ts
// القالب «المتطور» للسندات (قيد يومية / سند قبض / سند صرف). إضافة فقط: لا يُستعمل إلا إذا اختار الفرع «تصميم السندات = متطور»،
// والقالب الكلاسيكي في docTemplates.ts يبقى كما هو بلا أي تعديل. يلتزم بقواعد الطباعة الموحّدة (A4، نص أسود، حدود 1px، رمادي فقط للخلفيات).
// عرض فقط — لا يحسب ولا يغيّر أي قيد. Advanced print design for vouchers (opt-in per branch; classic stays the default).
// =============================================================
import { esc, money } from "./brandPrint";
import { itemsTableHTML, type Col } from "./printCore";
import { amountInWords, wordsCurrency } from "./tafqeet";
import type { DocData, DocMeta } from "./docTemplates";

/** CSS إضافي للقالب المتطور (يُضاف بعد الموحّد). كل الأصناف بادئتها vp- فلا تمسّ غيرها. */
export const PRO_CSS = `
.vp-head{display:flex;align-items:stretch;border:1.5px solid #000;margin:0 0 8px;break-inside:avoid}
.vp-head .t{flex:1;padding:6px 12px;border-top:5px solid var(--vp-accent,#000)}
.vp-head .t h2{margin:0;font-size:17pt;font-weight:800;line-height:1.25}
.vp-head .t small{font-size:9.5pt;font-weight:600}
.vp-head .n{min-width:44mm;padding:6px 12px;text-align:center;background:#f2f2f2;border-inline-start:1.5px solid #000;display:flex;flex-direction:column;justify-content:center}
.vp-head .n small{font-size:9pt;font-weight:600}
.vp-head .n b{font-size:14pt;direction:ltr;unicode-bidi:plaintext}
.vp-stamp{display:inline-block;border:2px solid #000;padding:0 8px;margin-inline-start:8px;font-size:10pt;font-weight:800;letter-spacing:.04em;transform:rotate(-3deg)}
.vp-kv th{width:17%;text-align:start;background:#f2f2f2;font-weight:700;font-size:10.5pt}
.vp-kv td{text-align:start;width:33%}
.vp-kv td[colspan]{width:auto}
.vp-amt{margin:8px 0;border:2px solid #000;break-inside:avoid}
.vp-amt .a{display:flex;justify-content:space-between;align-items:center;padding:8px 14px}
.vp-amt .a span{font-size:12pt;font-weight:700}
.vp-amt .a b{font-size:22pt;direction:ltr;unicode-bidi:plaintext;font-variant-numeric:tabular-nums}
.vp-amt .w{border-top:1px solid #000;background:#f2f2f2;padding:4px 14px;font-size:11pt}
.vp-sec{font-size:11.5pt;font-weight:800;margin:10px 0 4px}
.vp-t .items-wrap table{height:auto;border-bottom:1px solid #000}
.vp-t .items-wrap tr.fill{display:none}
.vp-t td.num{text-align:end}
.vp-t td.vp-code{direction:ltr;unicode-bidi:plaintext;text-align:center;white-space:nowrap}
.vp-tot td,.vp-tot th{font-weight:800;background:#f2f2f2}
.vp-bal{display:inline-block;border:1.5px solid #000;padding:0 8px;font-size:10pt;font-weight:800}
.vp-bal.bad{background:#000;color:#fff}
.vp-desc{border:1px solid #000;padding:6px 10px;margin-top:8px;font-size:11pt;white-space:pre-wrap;break-inside:avoid}
.vp-sig{display:flex;gap:14px;margin-top:22px;break-inside:avoid}
.vp-sig>div{flex:1;border:1px solid #000;min-height:22mm;padding:3px 8px;font-size:10pt;font-weight:700;display:flex;flex-direction:column;justify-content:space-between}
.vp-sig>div i{font-style:normal;font-weight:400;font-size:9pt;border-top:1px dotted #000;padding-top:2px;text-align:center}
`;

export const hasDigit = (s: string): boolean => /\d/.test(s);
/** يفصل «1101 الصندوق» أو «1101 · الصندوق» إلى كود واسم. بلا كود → الاسم كاملًا. */
export function splitAccount(a: string): { code: string; name: string } {
  const m = /^\s*(\d[\w.]*(?:-\d[\w.]*)*)\s*(?:[·—–:-]\s*)?(.*)$/.exec(a ?? "");
  return m && hasDigit(m[1]) ? { code: m[1], name: m[2].trim() || m[1] } : { code: "", name: (a ?? "").trim() };
}
/** إجماليا المدين والدائن والفرق مقرَّبًا لهللة. */
export function lineTotals(lines: { debit: number; credit: number }[]): { debit: number; credit: number; diff: number; balanced: boolean } {
  const r = (n: number): number => Math.round(n * 100) / 100;
  const debit = r(lines.reduce((a, l) => a + (Number(l.debit) || 0), 0)); const credit = r(lines.reduce((a, l) => a + (Number(l.credit) || 0), 0));
  const diff = r(debit - credit); return { debit, credit, diff, balanced: Math.abs(diff) < 0.005 };
}

type ProCtx = { d: DocData; m: DocMeta; T: (en: string, ar: string) => string; ar: boolean };

function kvTable(rows: [string, string][], descLabel: string, desc: string | null | undefined): string {
  const cells: string[] = [];
  for (let i = 0; i < rows.length; i += 2) {
    const a = rows[i]; const b = rows[i + 1];
    cells.push(b ? `<tr><th>${esc(a[0])}</th><td>${a[1]}</td><th>${esc(b[0])}</th><td>${b[1]}</td></tr>` : `<tr><th>${esc(a[0])}</th><td colspan="3">${a[1]}</td></tr>`);
  }
  if (desc) cells.push(`<tr><th>${esc(descLabel)}</th><td colspan="3">${esc(desc)}</td></tr>`);
  return `<table class="vp-kv no-split">${cells.join("")}</table>`;
}

function linesTable({ d, T }: ProCtx): string {
  const ls = d.lines ?? []; if (!ls.length) return "";
  const t = lineTotals(ls);
  const cols: Col[] = [{ label: "#", width: "8mm", align: "center" }, { label: T("Code", "الكود"), width: "20mm", align: "center" }, { label: T("Account", "الحساب"), align: "start" }, { label: T("Note", "البيان"), align: "start" }, { label: T("Debit", "مدين"), align: "end", width: "28mm" }, { label: T("Credit", "دائن"), align: "end", width: "28mm" }];
  // الكود يُعرض كنص LTR (ليس رقمًا مُنسَّقًا) — نمرّره كسلسلة ثم نضيف الصنف بعد البناء
  const rows = ls.map((l, i) => { const a = splitAccount(l.account); return [String(i + 1), a.code || "—", a.name || "—", l.note ?? "", l.debit ? l.debit : "—", l.credit ? l.credit : "—"]; });
  const tbl = itemsTableHTML(cols, rows).replace(/<td class="" style="text-align:center">([^<]*)<\/td><td class="" style="text-align:start">/g, (_m, c: string) => `<td class="vp-code" style="text-align:center">${c}</td><td class="" style="text-align:start">`);
  const badge = t.balanced ? `<span class="vp-bal">${esc(T("Balanced ✓", "متوازن ✓"))}</span>` : `<span class="vp-bal bad">${esc(T("UNBALANCED", "غير متوازن"))} — ${esc(T("difference", "الفرق"))} ${money(Math.abs(t.diff))}</span>`;
  return `<div class="vp-sec">${esc(T("Accounting entry", "القيد المحاسبي"))}</div><div class="vp-t">${tbl}
<table class="vp-tot no-split" style="margin-top:4px"><tr><th style="text-align:start">${esc(T("Total", "الإجمالي"))} &nbsp; ${badge}</th><td class="num" style="width:28mm;text-align:end">${money(t.debit)}</td><td class="num" style="width:28mm;text-align:end">${money(t.credit)}</td></tr></table></div>`;
}

/** جسم المستند المتطور (بين الترويسة والتذييل). */
export function proMainHTML(c: ProCtx): string {
  const { d, m, T } = c;
  const no = d.number ? esc(d.number) : esc(T("Preview — unposted", "معاينة — غير مرحّلة"));
  const stamp = d.draft ? `<span class="vp-stamp">${esc(T("DRAFT", "مسودة"))}</span>` : "";
  const head = `<div class="vp-head" style="--vp-accent:${/^#[0-9a-f]{6}$/i.test(m.accent) ? m.accent : "#000"}"><div class="t"><h2>${esc(T(m.en, m.ar))}${stamp}</h2></div><div class="n"><small>${esc(T(m.numberEn, m.numberAr))}</small><b>${no}</b></div></div>`;
  const kv: [string, string][] = [];
  kv.push([T("Date", "التاريخ"), `<b dir="ltr">${esc(d.date)}</b>`]);
  if (m.layout === "voucher") {
    kv.push([T(m.partyEn, m.partyAr), esc(d.partyName || "—")]);
    kv.push([T("Payment method", "طريقة الدفع"), esc(d.method || "—")]);
  } else if (d.partyName) kv.push([T(m.partyEn, m.partyAr), esc(d.partyName)]);
  if (d.dueDate) kv.push([T("Due date", "تاريخ الاستحقاق"), `<b dir="ltr">${esc(d.dueDate)}</b>`]);
  for (const [k, v] of d.refs ?? []) kv.push([k, esc(v)]);
  const info = kvTable(kv, T("Description", "البيان"), m.layout === "voucher" ? d.description : null);
  let mid = "";
  if (m.layout === "voucher") {
    const words = d.total > 0 ? amountInWords(d.total, wordsCurrency(d.currency), c.ar ? "ar" : "en") : "";
    mid = `<div class="vp-amt"><div class="a"><span>${esc(T("Amount", "المبلغ"))}</span><b>${money(d.total)} ${esc(d.currency)}</b></div>${words ? `<div class="w"><b>${esc(T("Amount in words", "المبلغ كتابةً"))}:</b> ${esc(words)}</div>` : ""}</div>`;
  } else if (d.description) mid = `<div class="vp-desc"><b>${esc(T("Description", "البيان"))}:</b> ${esc(d.description)}</div>`;
  const notes = d.notes ? `<div class="vp-desc"><b>${esc(T("Notes", "ملاحظات"))}:</b> ${esc(d.notes)}</div>` : "";
  const sigs = `<div class="vp-sig">${m.sigs.map(([en, a]) => `<div><span>${esc(T(en, a))}</span><i>${esc(T("Name / signature / date", "الاسم / التوقيع / التاريخ"))}</i></div>`).join("")}</div>`;
  return `${head}${info}${mid}${linesTable(c)}${notes}${sigs}`;
}
