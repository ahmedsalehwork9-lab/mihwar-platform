// =============================================================
// itemMatch.ts — مطابقة وصف بند فاتورة المورد بأصناف المخزون (دوال نقية): كلمات البحث، مفتاح التذكّر، الترتيب بدرجة ثقة.
// =============================================================
import { normalizeText } from "../../lib/smartSearch";

export type Cand = { id: number; product_code: string | null; product_name: string; price: number; quantity: number };
export type Ranked = { cand: Cand; conf: number; common: number; codeHit: boolean };

const STOP = new Set(["من", "في", "مع", "على", "the", "and", "for", "with", "of", "ml", "pcs", "قطعه", "عدد"]);
const isYearish = (x: string): boolean => /^(19|20)\d{2}$/.test(x);
const clean = (s: string): string => normalizeText(s.normalize("NFKC")).replace(/[^\p{L}\p{N}]+/gu, " ").replace(/\s+/g, " ").trim();

/** مفتاح تذكّر الربط لوصف المورد (مُطبَّع ومقصوص). */
export const descKey = (desc: string): string => clean(desc).slice(0, 120);
export const tokensOf = (s: string): string[] => clean(s).split(" ").filter((x) => x && !STOP.has(x) && (x.length >= 2 || /\d/.test(x)));
/** كلمات الاستعلام من الخادم: الأطول والأندر أولًا (حتى 3). */
export function queryTokens(desc: string): string[] {
  const t = [...new Set(tokensOf(desc).filter((x) => x.length >= 3 || (/\d/.test(x) && x.length >= 2)))];
  return t.sort((a, b) => Number(/\d/.test(b)) - Number(/\d/.test(a)) || b.length - a.length).slice(0, 3);
}
/** أكواد محتملة داخل الوصف (فيها أرقام وطولها ≥ 4) بحالتها الأصلية. */
export const codeLike = (desc: string): string[] => [...new Set((desc.match(/[A-Za-z0-9][A-Za-z0-9\-_/.]{3,}/g) ?? []).filter((x) => /\d/.test(x)))].slice(0, 3);

/** كود صنف مُطبَّع: حروف كبيرة وأرقام فقط (يتجاهل الشرطات والمسافات). */
export const codeNorm = (c: string): string => c.normalize("NFKC").toUpperCase().replace(/[^\p{L}\p{N}]+/gu, "");
/** أرقام الكود فقط مجمّعة (8-98095588-CH → 898095588 ، C-898095588-0 → 8980955880). */
export const codeDigits = (c: string): string => c.normalize("NFKC").replace(/\D/g, "");
/** حروف الكود (بادئة/لاحقة النوع): C-898095588-0 → C ، 8-98095588-CH → CH. */
export const codeAlpha = (c: string): string => c.normalize("NFKC").toUpperCase().replace(/[^\p{L}]/gu, "");
/** نص بحث للخادم: أطول مقطع رقمي (≥6) فيصيب الكود مهما اختلفت الشرطات والبادئة (98095588 داخل C-898095588-0). */
export function coreQuery(c: string): string {
  const segs = c.normalize("NFKC").split(/[^\p{L}\p{N}]+/u).filter((x) => /^\d{6,}$/.test(x));
  return segs.sort((x, y) => y.length - x.length)[0] ?? c.trim();
}
export type CodeLevel = "exact" | "core" | "none";
/** exact: الكود مطابق؛ core: الأرقام متطابقة أو أحدها بادئة الآخر (≥8 أرقام) — يتجاهل بادئة النوع ولاحقة الرقم. */
export function codeLevel(code: string, cand: { product_code: string | null }): CodeLevel {
  if (!code.trim() || !cand.product_code) return "none";
  if (codeNorm(code) === codeNorm(cand.product_code)) return "exact";
  const a = codeDigits(code), b = codeDigits(cand.product_code); const [s, l] = a.length <= b.length ? [a, b] : [b, a];
  return s.length >= 8 && l.startsWith(s) ? "core" : "none";
}
const tagFit = (a: string, b: string): boolean => a.length > 0 && b.length > 0 && (a.startsWith(b) || b.startsWith(a));
/** مطابقة بالكود المطبوع في السطر: صنف واحد مطابق (تام أو بالجوهر) → اختيار تلقائي؛ أكثر من واحد → اقتراحات فقط. */
export function decideByCode<T extends { id: number; product_code: string | null }>(code: string, cands: T[]): { pick: T | null; matches: T[]; level: CodeLevel } {
  const seen = new Set<number>(); const rows: { c: T; lv: CodeLevel }[] = [];
  for (const c of cands) { if (seen.has(c.id)) continue; seen.add(c.id); const lv = codeLevel(code, c); if (lv !== "none") rows.push({ c, lv }); }
  const exact = rows.filter((r) => r.lv === "exact"); let use = exact.length ? exact : rows;
  // أكثر من صنف بنفس الأرقام (مثل C/IR/J): نُقدّم من تطابقت بادئته مع حروف الكود المطبوع (CH ↔ C)
  if (use.length > 1) { const tag = codeAlpha(code); const fit = use.filter((r) => tagFit(tag, codeAlpha(r.c.product_code ?? ""))); if (fit.length) use = fit; }
  return { pick: use.length === 1 ? use[0]!.c : null, matches: use.map((r) => r.c), level: use[0]?.lv ?? "none" };
}

const same = (a: string, b: string): boolean => a === b || (a.length >= 3 && b.length >= 3 && (a.startsWith(b) || b.startsWith(a)));

/** درجة 0..1: تداخل الكلمات (Dice مع قبول البادئة) + مكافأة ورود كود الصنف حرفيًا في الوصف. */
export function scoreDetail(desc: string, c: Cand): { conf: number; common: number; codeHit: boolean } {
  const noYear = (xs: string[]): string[] => { const k = xs.filter((x) => !isYearish(x)); return k.length ? k : xs; };   // 2009/2020 تطابق أصنافًا كثيرة غير ذات صلة
  const A = noYear(tokensOf(desc)), B = noYear(tokensOf(`${c.product_name} ${c.product_code ?? ""}`));
  if (!A.length || !B.length) return { conf: 0, common: 0, codeHit: false };
  let common = 0; const used = new Set<number>();
  for (const a of A) { const i = B.findIndex((b, k) => !used.has(k) && same(a, b)); if (i >= 0) { used.add(i); common++; } }
  let s = (2 * common) / (A.length + B.length);
  const code = c.product_code ? clean(c.product_code).replace(/ /g, "") : "";
  const codeHit = code.length >= 4 && clean(desc).replace(/ /g, "").includes(code); if (codeHit) s += 0.6;
  return { conf: Math.min(1, Math.round(s * 100) / 100), common, codeHit };
}
export const scoreMatch = (desc: string, c: Cand): number => scoreDetail(desc, c).conf;

export function rankCandidates(desc: string, cands: Cand[], max = 3): Ranked[] {
  const seen = new Set<number>(); const out: Ranked[] = [];
  for (const c of cands) { if (seen.has(c.id)) continue; seen.add(c.id); const d = scoreDetail(desc, c); if (d.conf >= 0.3 || d.codeHit) out.push({ cand: c, conf: d.conf, common: d.common, codeHit: d.codeHit }); }
  return out.sort((a, b) => b.conf - a.conf).slice(0, max);
}

export const AUTO_CONF = 0.85;
export type MatchDecision = { state: "auto" | "none"; pick: Cand | null };
/** يختار تلقائيًا فقط عند ثقة عالية وفارق واضح عن الثاني. */
export function decide(ranked: Ranked[]): MatchDecision {
  const a = ranked[0], b = ranked[1];
  if (a && a.conf >= AUTO_CONF && (a.codeHit || a.common >= 2) && (!b || a.conf - b.conf >= 0.15)) return { state: "auto", pick: a.cand };
  return { state: "none", pick: null };
}

// ───── ترتيب مقترحات «اختر الصنف للبند» ─────
/** كلمات الوصف المفيدة للبحث بالاسم: بلا سنوات الموديل (2009/2016) لأنها تطابق أصنافًا كثيرة غير ذات صلة. */
export const nameQueries = (desc: string): string[] => queryTokens(desc).filter((x) => !isYearish(x)).slice(0, 2);
/** نص البحث الابتدائي: جوهر الكود المطبوع إن وُجد، وإلا أول كلمة مفيدة من الوصف. */
export function assignSeed(desc: string, code?: string): string {
  const c = code?.trim(); if (c) return coreQuery(c);
  return nameQueries(desc)[0] ?? queryTokens(desc)[0] ?? "";
}
const commonPrefix = (a: string, b: string): number => { let i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++; return i; };
export type AssignTag = "exact" | "code" | "near" | "name";
/** يرتّب المرشحين: الكود الأقرب أولًا (تام ← جوهر ← أرقام متقاربة)، ثم الاسم الأقرب. */
export function rankForAssign<T extends { id: number; product_code: string | null; product_name: string; price: number; quantity: number }>(desc: string, code: string | undefined, cands: T[], max = 15): { cand: T; tag: AssignTag }[] {
  const pc = code?.trim() ?? ""; const digits = codeDigits(pc); const alpha = codeAlpha(pc); const seen = new Set<number>(); const rows: { cand: T; tag: AssignTag; lv: number; pre: number; tag2: number; conf: number }[] = [];
  for (const c of cands) {
    if (seen.has(c.id)) continue; seen.add(c.id);
    const conf = scoreDetail(desc, { id: c.id, product_code: c.product_code, product_name: c.product_name, price: c.price, quantity: c.quantity }).conf;
    let tag: AssignTag = "name"; let lv = 3; let pre = 0;
    if (pc && c.product_code) {
      const lvl = codeLevel(pc, c); const cp = commonPrefix(digits, codeDigits(c.product_code));
      if (lvl === "exact") { tag = "exact"; lv = 0; } else if (lvl === "core") { tag = "code"; lv = 1; } else if (cp >= 6) { tag = "near"; lv = 2; }
      if (lv < 3) pre = cp;
    }
    rows.push({ cand: c, tag, lv, pre, tag2: tag !== "name" && tagFit(alpha, codeAlpha(c.product_code ?? "")) ? 0 : 1, conf });
  }
  rows.sort((a, b) => a.lv - b.lv || b.pre - a.pre || a.tag2 - b.tag2 || b.conf - a.conf || a.cand.product_name.localeCompare(b.cand.product_name, "ar"));
  return rows.slice(0, max).map((r) => ({ cand: r.cand, tag: r.tag }));
}
