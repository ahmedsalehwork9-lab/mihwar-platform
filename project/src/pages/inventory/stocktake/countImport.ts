// =============================================================
// src/pages/inventory/stocktake/countImport.ts
// استيراد كميات الجرد من ملف Excel/CSV (أعمدة: الكود + الكمية المعدودة). دوال نقية قابلة للاختبار.
// نفس الصنف في أكثر من صف (مواقع/أرفف) تُجمع كمياته. الكمية السالبة تُعدّ صفرًا مع تنبيه.
// =============================================================
import type { CountItem } from "./stocktakeLogic";

export type CountEntry = { line: number; code: string; qty: number | null; neg: boolean };
export type CountParse = { entries: CountEntry[]; ok: boolean };

const CODE_H = ["code", "product", "product_code", "internal reference", "default_code", "sku", "الكود", "كود", "رقم الصنف", "كود الصنف", "باركود", "barcode"];
const QTY_H = ["counted", "counted quantity", "quantity", "qty", "الكمية", "كمية", "الكمية المعدودة", "المعدود", "الجرد", "كمية الجرد", "الفعلي"];
const norm = (v: unknown): string => String(v ?? "").trim().toLowerCase();

export function parseCountRows(rows: unknown[][]): CountParse {
  if (rows.length < 2) return { entries: [], ok: false };
  const head = rows[0].map(norm);
  const ci = head.findIndex((h) => CODE_H.includes(h)); const qi = head.findIndex((h) => QTY_H.includes(h));
  if (ci < 0 || qi < 0) return { entries: [], ok: false };
  const entries: CountEntry[] = [];
  rows.slice(1).forEach((r, i) => {
    const code = String(r[ci] ?? "").trim(); if (!code) return;
    const txt = String(r[qi] ?? "").replace(/,/g, "").trim();
    const n = txt === "" ? NaN : Number(txt);
    entries.push({ line: i + 2, code, qty: Number.isFinite(n) ? Math.max(0, n) : null, neg: Number.isFinite(n) && n < 0 });
  });
  return { entries, ok: true };
}

export type CountApply = { matched: { id: number; qty: number }[]; unknown: CountEntry[]; invalid: CountEntry[]; negatives: CountEntry[]; merged: string[] };

export function applyCountEntries(entries: CountEntry[], items: CountItem[]): CountApply {
  const byCode = new Map<string, CountItem>();
  for (const it of items) { if (it.code) byCode.set(it.code.trim().toLowerCase(), it); }
  for (const it of items) { if (it.barcode) { const k = it.barcode.trim().toLowerCase(); if (!byCode.has(k)) byCode.set(k, it); } }
  const sum = new Map<number, number>(); const hits = new Map<number, number>();
  const unknown: CountEntry[] = []; const invalid: CountEntry[] = []; const negatives: CountEntry[] = [];
  for (const e of entries) {
    const it = byCode.get(e.code.toLowerCase());
    if (!it) { unknown.push(e); continue; }
    if (e.qty == null) { invalid.push(e); continue; }
    if (e.neg) negatives.push(e);
    sum.set(it.id, Math.round(((sum.get(it.id) ?? 0) + e.qty) * 1000) / 1000); hits.set(it.id, (hits.get(it.id) ?? 0) + 1);
  }
  const merged = [...hits.entries()].filter(([, n]) => n > 1).map(([id]) => items.find((x) => x.id === id)?.code ?? String(id));
  return { matched: [...sum.entries()].map(([id, qty]) => ({ id, qty })), unknown, invalid, negatives, merged };
}
