// =============================================================
// labelsLogic.ts — ملصقات الرف: باركود EAN-13 داخلي، خطة توليد الباركود للأصناف التي بلا باركود (باركود واحد لكل كود صنف داخل المنشأة)، وبناء HTML الطباعة.
// منطق نقيّ بلا React/قاعدة بيانات.
// =============================================================
import { esc } from "../../print/brandPrint";
import { smartMatch } from "../../lib/smartSearch";
import { code128Svg, encodable } from "./code128";

export type LabelItem = { id: number; shop_id: number; code: string; name: string; brand: string; barcode: string; price: number; qty: number; shelf: string };

/** رقم التحقق لـ EAN-13 من 12 خانة. */
export function ean13Check(body12: string): number {
  let s = 0; for (let i = 0; i < 12; i++) s += Number(body12[i]) * (i % 2 === 0 ? 1 : 3);
  return (10 - (s % 10)) % 10;
}
/** باركود داخلي: يبدأ بـ 2 (نطاق الاستعمال الداخلي) + 11 خانة تسلسل + رقم تحقق. */
export function makeInternalEan(seq: number): string {
  if (!Number.isInteger(seq) || seq < 1 || seq > 99999999999) throw new Error("seq out of range");
  const body = "2" + String(seq).padStart(11, "0"); return body + ean13Check(body);
}
export function isInternalEan(code: string): boolean { return /^2\d{12}$/.test(code) && ean13Check(code.slice(0, 12)) === Number(code[12]); }
/** أكبر تسلسل مستعمل في الباركودات الداخلية الصحيحة (0 إن لا يوجد). */
export function maxInternalSeq(barcodes: (string | null | undefined)[]): number {
  let m = 0; for (const b of barcodes) { const c = (b ?? "").trim(); if (isInternalEan(c)) m = Math.max(m, Number(c.slice(1, 12))); }
  return m;
}

export type CodeRow = { id: number; shop_id: number; product_code: string | null; barcode: string | null };
export type Assignment = { code: string; barcode: string; ids: number[]; reused: boolean };
/** يوزّع باركودًا لكل كود صنف بلا باركود: يعيد استعمال باركود موجود لنفس الكود (من أي فرع)، وإلا يولّد جديدًا. الأصناف بلا كود تُتجاهل. */
export function planBarcodes(rows: CodeRow[], startSeq: number): { assignments: Assignment[]; nextSeq: number; skippedNoCode: number } {
  const byCode = new Map<string, CodeRow[]>(); let skipped = 0;
  for (const r of rows) { const c = (r.product_code ?? "").trim(); if (!c) { if (!(r.barcode ?? "").trim()) skipped++; continue; } const a = byCode.get(c) ?? []; a.push(r); byCode.set(c, a); }
  const out: Assignment[] = []; let seq = startSeq;
  for (const [code, rs] of [...byCode.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const need = rs.filter((r) => !(r.barcode ?? "").trim()); if (!need.length) continue;
    const have = rs.find((r) => (r.barcode ?? "").trim());
    if (have) out.push({ code, barcode: (have.barcode as string).trim(), ids: need.map((r) => r.id), reused: true });
    else { seq += 1; out.push({ code, barcode: makeInternalEan(seq), ids: need.map((r) => r.id), reused: false }); }
  }
  return { assignments: out, nextSeq: seq, skippedNoCode: skipped };
}

export type ClearGroup = { barcode: string; ids: number[] };
/** خطة حذف الباركود المولَّد: فقط الباركودات الداخلية الصالحة (2xxxxxxxxxxxx). تُحذف من كل صفوف المنشأة التي تحمل نفس الكود ونفس الباركود حرفيًّا. */
export function planClear(items: Pick<LabelItem, "code" | "barcode">[], rows: CodeRow[]): { groups: ClearGroup[]; skippedManual: number } {
  const wanted = new Set<string>(); let skippedManual = 0;
  for (const i of items) { const b = i.barcode.trim(); if (!b) continue; if (isInternalEan(b)) wanted.add(b); else skippedManual++; }
  const m = new Map<string, number[]>();
  for (const r of rows) { const b = (r.barcode ?? "").trim(); if (b && wanted.has(b)) { const a = m.get(b) ?? []; a.push(r.id); m.set(b, a); } }
  return { groups: [...m.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([barcode, ids]) => ({ barcode, ids })), skippedManual };
}

/** النص الذي يُرمَّز: الباركود إن وُجد وإلا كود الصنف؛ null إن لم يصلح للترميز (مثل كود عربي). */
export function labelText(i: Pick<LabelItem, "barcode" | "code">): string | null {
  const b = i.barcode.trim(); if (b && encodable(b)) return b;
  const c = i.code.trim(); return c && encodable(c) ? c : null;
}
export const matchLabelItem = (i: LabelItem, q: string): boolean => smartMatch(q, i.code, i.name, i.brand, i.barcode, i.shelf);

export type SizeKey = "50x30" | "40x25" | "60x40" | "a4-3x8";
export const SIZES: Record<SizeKey, { w: number; h: number; ar: string; en: string; sheet?: { cols: number; rows: number; mt: number; ml: number } }> = {
  "50x30": { w: 50, h: 30, ar: "رول 50×30 مم", en: "Roll 50×30 mm" },
  "40x25": { w: 40, h: 25, ar: "رول 40×25 مم", en: "Roll 40×25 mm" },
  "60x40": { w: 60, h: 40, ar: "رول 60×40 مم", en: "Roll 60×40 mm" },
  "a4-3x8": { w: 63.5, h: 33.9, ar: "ورقة A4 (3×8)", en: "A4 sheet (3×8)", sheet: { cols: 3, rows: 8, mt: 13, ml: 9.75 } },
};
export type Opts = { size: SizeKey; showName: boolean; showCode: boolean; showPrice: boolean; showShelf: boolean; priceSuffix: string; currency: string; dir: "rtl" | "ltr" };
export type Copies = Map<number, number>;
export type Expanded = { item: LabelItem; text: string };

/** يوسّع الأصناف حسب النسخ، ويفصل ما لا يُطبع: بلا نص صالح للترميز، أو بلا سعر عند إظهار السعر. */
export function expand(items: LabelItem[], copies: Copies, showPrice: boolean): { labels: Expanded[]; noCode: LabelItem[]; noPrice: LabelItem[] } {
  const labels: Expanded[] = [], noCode: LabelItem[] = [], noPrice: LabelItem[] = [];
  for (const it of items) {
    const n = Math.max(0, Math.min(500, Math.floor(copies.get(it.id) ?? 0))); if (!n) continue;
    const text = labelText(it); if (!text) { noCode.push(it); continue; }
    if (showPrice && !(it.price > 0)) { noPrice.push(it); continue; }
    for (let k = 0; k < n; k++) labels.push({ item: it, text });
  }
  return { labels, noCode, noPrice };
}

const money = (n: number): string => (Math.round(n * 100) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function buildLabelsHTML(labels: Expanded[], o: Opts): string {
  const S = SIZES[o.size]; const compact = S.h < 30;
  const fs = compact ? 7 : 8.5; const bh = Math.max(8, S.h * (o.showPrice ? 0.34 : 0.42));
  const cell = (l: Expanded): string => {
    const i = l.item;
    return `<div class="l">${o.showName ? `<div class="n">${esc(i.name)}</div>` : ""}<div class="b">${code128Svg(l.text, { moduleW: 1, height: 40 }).replace('height="40"', `height="${bh}mm" style="width:100%;height:${bh}mm"`)}</div>`
      + `<div class="t">${o.showCode ? `<span dir="ltr">${esc(l.text)}</span>` : ""}${o.showShelf && i.shelf ? `<span>${esc(i.shelf)}</span>` : ""}</div>`
      + (o.showPrice ? `<div class="p"><b dir="ltr">${money(i.price)}</b> <small>${esc(o.currency)}${o.priceSuffix ? " · " + esc(o.priceSuffix) : ""}</small></div>` : "") + `</div>`;
  };
  const sheet = S.sheet;
  const page = sheet ? `@page{size:A4;margin:${sheet.mt}mm ${sheet.ml}mm}` : `@page{size:${S.w}mm ${S.h}mm;margin:0}`;
  const wrap = sheet ? `.g{display:grid;grid-template-columns:repeat(${sheet.cols},${S.w}mm);grid-auto-rows:${S.h}mm}` : ".g{display:block}";
  const css = `${page}*{box-sizing:border-box}body{margin:0;font-family:Tahoma,Arial,sans-serif;color:#000;background:#fff}${wrap}`
    + `.l{width:${S.w}mm;height:${S.h}mm;padding:1mm 1.5mm;overflow:hidden;display:flex;flex-direction:column;justify-content:space-between;${sheet ? "" : "page-break-after:always;"}break-inside:avoid;font-size:${fs}pt;line-height:1.15}`
    + `.n{font-weight:700;max-height:2.4em;overflow:hidden}.b{width:100%}.b svg{display:block}.t{display:flex;justify-content:space-between;gap:2mm;font-size:${fs - 1}pt}.p{text-align:center;font-size:${fs + 4}pt}.p small{font-size:${fs - 1}pt}`;
  return `<!doctype html><html dir="${o.dir}"><head><meta charset="utf-8"><title>Labels</title><style>${css}</style></head><body><div class="g">${labels.map(cell).join("")}</div></body></html>`;
}
