// =============================================================
// src/pages/accounting/journal/accountInference.ts
// استنتاج الحساب من نص حر (وصف السطر / اسم الحساب / وصف القيد) بمطابقة كلمات اسم الحساب في دليل الحسابات.
// دوال نقية. لا يخمّن بصمت: يعيد «غموض» عند تعادل مرشحين، و«لا شيء» عند ضعف التطابق.
// =============================================================
import { normalizeText } from "../../lib/smartSearch";

export type InfAccount = { id: number; code: string; name: string; nameEn?: string; isGroup: boolean; active: boolean };
export type InferResult =
  | { kind: "ok"; acc: InfAccount; score: number }
  | { kind: "ambiguous"; options: InfAccount[] }
  | { kind: "none" };

/** كلمات عامة لا تميّز حسابًا عن آخر. */
const STOP = new Set(["مصروفات", "مصروف", "حساب", "حسابات", "من", "في", "عن", "على", "الى", "و", "the", "of", "and", "expense", "expenses", "account"]);
export const MIN_SCORE = 0.6;
const CLOSE = 0.1;

export function infTokens(s: string): string[] {
  const out: string[] = [];
  for (const raw of normalizeText(s).split(/[^\p{L}\p{N}]+/u)) {
    let t = raw; if (t.length > 5 && t.startsWith("وال")) t = t.slice(3); else if (t.length > 4 && t.startsWith("ال")) t = t.slice(2); else if (t.length > 4 && t.startsWith("و")) t = t.slice(1);
    if (t.length > 1 && !STOP.has(t)) out.push(t);
  }
  return [...new Set(out)];
}
/** تطابق تام، أو بادئة مشتركة بشرط ألا تقل الكلمة الأقصر عن 4 أحرف (ايجار ↔ ايجارات)، حتى لا تتطابق «بنك» مع «بنكية». */
const same = (a: string, b: string): boolean => a === b || (Math.min(a.length, b.length) >= 4 && (a.startsWith(b) || b.startsWith(a)));

/** نسبة كلمات اسم الحساب الموجودة في النص (0..1). تطابق الاسم كاملًا داخل النص = 1. */
export function scoreName(textTokens: string[], textNorm: string, name: string): number {
  const nt = infTokens(name); if (!nt.length) return 0;
  const nn = normalizeText(name).trim(); if (nn.length >= 3 && textNorm.includes(nn)) return 1;
  let hit = 0; for (const a of nt) if (textTokens.some((t) => same(t, a))) hit++;
  return hit / nt.length;
}

export function inferAccount(text: string, pool: InfAccount[]): InferResult {
  const textNorm = normalizeText(text); const tt = infTokens(text); if (!tt.length) return { kind: "none" };
  const scored = pool.map((a) => ({ a, s: Math.max(scoreName(tt, textNorm, a.name), a.nameEn ? scoreName(tt, textNorm, a.nameEn) : 0) })).filter((x) => x.s >= MIN_SCORE).sort((x, y) => y.s - x.s || x.a.code.localeCompare(y.a.code));
  if (!scored.length) return { kind: "none" };
  const best = scored[0].s; const near = scored.filter((x) => x.s >= best - CLOSE);
  return near.length > 1 ? { kind: "ambiguous", options: near.slice(0, 3).map((x) => x.a) } : { kind: "ok", acc: scored[0].a, score: best };
}
