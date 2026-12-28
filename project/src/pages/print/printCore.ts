// =============================================================
// src/pages/print/printCore.ts
// محرك الطباعة الموحّد: CSS واحد لكل المستندات (A4، نص أسود، رأس جدول #e5e5e5، حدود 1px أسود، 12pt)،
// هيكل صفحة يمنع تداخل التذييل الثابت مع المحتوى، تكرار رأس الجدول، منع كسر الصف، ترقيم الصفحات،
// وطباعة عبر iframe مخفي (بعد تحميل الخطوط). المنطق المحاسبي غير مُمسّ — هذا عرض فقط.
// =============================================================
import type { PrintPrefs } from "../branchSettings/printPrefs";
import { pageCss } from "../branchSettings/printPrefs";
import { esc } from "./brandPrint";

export const FONT_LINK = `<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Cairo:wght@400;600;700;800&family=Tajawal:wght@400;500;700&display=swap" rel="stylesheet">`;

/** CSS موحّد للمستندات. يُضاف بعد pageCss(pp) فيتحكم @page فيه الورق. */
export const UNIFIED_CSS = `
*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
html,body{margin:0;padding:0;background:#fff}
body{font-family:'Cairo','Tajawal','Segoe UI',Tahoma,sans-serif;font-size:12pt;line-height:1.45;color:#000}
table{border-collapse:collapse;width:100%}
th,td{border:1px solid #000;padding:4px 6px;color:#000;font-size:12pt}
th{background:#e5e5e5;font-weight:700;text-align:center}
thead{display:table-header-group}tfoot{display:table-footer-group}
tr,.no-split{break-inside:avoid;page-break-inside:avoid}
.shell,.shell>tbody>tr>td,.shell>tfoot>tr>td{border:0;padding:0}
.shell>tfoot>tr>td{height:14mm}
.doc-title{font-size:15pt;font-weight:800;margin:0 0 6px}
.meta{display:flex;justify-content:space-between;gap:12px;font-size:11pt;margin-bottom:8px}
.items-wrap table{height:105mm;border-bottom:1px solid #000}
.items-wrap tr.fill{height:100%}
.items-wrap tr.fill td{padding:0;border-top:0;border-bottom:0}
.num{direction:ltr;unicode-bidi:plaintext;text-align:center;font-variant-numeric:tabular-nums}
.totals{width:auto;min-width:260px;margin-top:8px}
.totals td{border:1px solid #000}
.totals .grand td{font-weight:800;background:#e5e5e5}
.words{margin-top:8px;font-size:11pt;border:1px solid #000;padding:4px 8px}
.sum-row{display:flex;justify-content:space-between;align-items:flex-start;gap:16px}
.print-footer{position:fixed;bottom:0;left:0;right:0;text-align:center;font-size:9pt;color:#000;border-top:1px solid #000;padding-top:2px}
@page{@bottom-center{content:counter(page) " / " counter(pages);direction:ltr;unicode-bidi:isolate;font-size:9pt;font-family:'Cairo','Segoe UI',sans-serif}}
@media screen{body{padding:12mm;max-width:210mm;margin:0 auto}}
`;

export type ShellOpts = { title: string; lang: "ar" | "en"; ar: boolean; pp: PrintPrefs; header: string; main: string; footer: string; landscape?: boolean; extraCss?: string };

/** صفحة HTML كاملة: ترويسة أولى فقط + محتوى + مسافة تحفظ مكان التذييل الثابت. */
export function documentHTML(o: ShellOpts): string {
  return `<!doctype html><html lang="${o.lang}" dir="${o.ar ? "rtl" : "ltr"}"><head><meta charset="utf-8"><title>${esc(o.title)}</title>${FONT_LINK}
<style>${o.landscape && o.pp.paper !== "80mm" ? pageCss(o.pp).replace("size:A4", "size:A4 landscape") : pageCss(o.pp)}${UNIFIED_CSS}${o.extraCss ?? ""}</style></head><body>
<table class="shell"><tbody><tr><td>${o.header}${o.main}</td></tr></tbody><tfoot><tr><td></td></tr></tfoot></table>
${o.footer ? `<div class="print-footer">${o.footer}</div>` : ""}
</body></html>`;
}

export type Col = { label: string; align?: "start" | "center" | "end"; num?: boolean; width?: string };
export type CellV = string | number | null | undefined;
const fmt2 = (n: number): string => (Number(n) || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** جدول أصناف موحّد. القيم الرقمية تُنسَّق وتُعرض LTR؛ النص يُهرَّب. */
export function itemsTableHTML(cols: Col[], rows: CellV[][]): string {
  const th = cols.map((c) => `<th${c.width ? ` style="width:${c.width}"` : ""}>${esc(c.label)}</th>`).join("");
  const body = rows.map((r) => `<tr>${cols.map((c, k) => {
    const v = r[k]; const isNum = typeof v === "number" || c.num;
    const txt = typeof v === "number" ? fmt2(v) : esc(v ?? "");
    const al = c.align ?? (isNum ? "center" : "start");
    return `<td class="${isNum ? "num" : ""}" style="text-align:${al}">${txt}</td>`;
  }).join("")}</tr>`).join("");
  const fill = `<tr class="fill">${cols.map(() => "<td></td>").join("")}</tr>`;
  return `<div class="items-wrap"><table><thead><tr>${th}</tr></thead><tbody>${body}${fill}</tbody></table></div>`;
}

export type TotalRow = { label: string; value: string; grand?: boolean };
export function totalsTableHTML(rows: TotalRow[], ar: boolean): string {
  return `<table class="totals no-split" style="margin-${ar ? "right" : "left"}:0">${rows.map((r) => `<tr${r.grand ? ' class="grand"' : ""}><td>${esc(r.label)}</td><td class="num" style="text-align:end">${r.value}</td></tr>`).join("")}</table>`;
}

// التقاط HTML بدل الطباعة (للإرسال بواتساب/إيميل): بُنى الطباعة القائمة تبقى كما هي ويُعاد استعمالها.
let captureSink: ((html: string) => void) | null = null;
/** يشغّل دالة طباعة ويعيد الـHTML الذي كانت ستطبعه دون فتح نافذة الطباعة. null إن لم تطبع شيئًا. */
export async function captureHtml(run: () => unknown): Promise<string | null> {
  let got: string | null = null; const prev = captureSink; captureSink = (h) => { got = h; };
  try { await run(); } finally { captureSink = prev; }
  return got;
}

/** طباعة عبر iframe مخفي بعد جاهزية الخطوط. */
export function printHTML(html: string): void {
  if (captureSink) { captureSink(html); return; }
  const iframe = document.createElement("iframe");
  iframe.setAttribute("style", "position:fixed;right:0;bottom:0;width:0;height:0;border:0;");
  document.body.appendChild(iframe);
  const win = iframe.contentWindow; const doc = win?.document;
  if (!win || !doc) { document.body.removeChild(iframe); return; }
  doc.open(); doc.write(html); doc.close();
  let done = false;
  const go = (): void => {
    if (done) return; done = true;
    try { win.focus(); win.print(); } catch { /* ignore */ }
    window.setTimeout(() => { try { document.body.removeChild(iframe); } catch { /* ignore */ } }, 1500);
  };
  const fonts = (doc as Document & { fonts?: { ready: Promise<unknown> } }).fonts;
  const timer = window.setTimeout(go, 1500);
  if (fonts) void fonts.ready.then(() => { window.clearTimeout(timer); window.setTimeout(go, 150); }).catch(() => undefined);
  else { window.clearTimeout(timer); window.setTimeout(go, 350); }
}

/** يفتح نافذة جديدة ويطبع بعد جاهزية الخطوط. false = حُجبت النوافذ المنبثقة. */
export function printInWindow(html: string): boolean {
  if (captureSink) { captureSink(html); return true; }
  const w = window.open("", "_blank"); if (!w) return false;
  w.document.write(html); w.document.close();
  let done = false;
  const go = (): void => { if (done) return; done = true; try { w.focus(); w.print(); } catch { /* ignore */ } };
  const fonts = (w.document as Document & { fonts?: { ready: Promise<unknown> } }).fonts;
  const timer = window.setTimeout(go, 1500);
  if (fonts) void fonts.ready.then(() => { window.clearTimeout(timer); window.setTimeout(go, 150); }).catch(() => undefined);
  else { window.clearTimeout(timer); window.setTimeout(go, 350); }
  return true;
}

/**
 * طبقة توحيد للتقارير القديمة التي تُبنى كـ HTML بأنماط مضمّنة وتُستعمل أيضًا لتصدير Excel (لذا لا يُعدَّل HTML نفسه):
 * نص أسود، رأس الجدول #e5e5e5، حدود 1px أسود، بلا خلفيات داكنة، تكرار رأس الجدول، منع كسر الصف، ترقيم صفحات.
 */
export const LEGACY_OVERRIDE_CSS = `
body,body *{color:#000!important;text-shadow:none!important;box-shadow:none!important}
body *[style*="background"]{background:#fff!important}
body th,body th[style*="background"]{background:#e5e5e5!important;font-weight:700}
body table{border-collapse:collapse}
body th,body td{border:1px solid #000!important;font-size:inherit}
body *[style*="border-bottom"],body *[style*="border-top"]{border-color:#000!important}
body td[style*="font-weight:800"],body td[style*="font-weight:700"],body td b{background-color:transparent}
`;

export function legacyDocumentHTML(o: { title: string; dir: "rtl" | "ltr"; lang: "ar" | "en"; body: string; landscape?: boolean }): string {
  const pg = o.landscape ? "@page{size:A4 landscape;margin:12mm}" : "@page{size:A4;margin:12mm}";
  return `<!doctype html><html dir="${o.dir}" lang="${o.lang}" style="color-scheme:light;background:#fff"><head><meta charset="utf-8"><meta name="color-scheme" content="light"><title>${esc(o.title)}</title>${FONT_LINK}
<style>${pg}${UNIFIED_CSS.replace(/@media screen\{[^}]*\}\}?/, "")}${LEGACY_OVERRIDE_CSS}body{padding:0!important;margin:0!important;font-family:'Cairo','Tajawal','Segoe UI',Tahoma,sans-serif}</style></head><body>${o.body}</body></html>`;
}
