// =============================================================
// src/pages/accounting/journal/accountInference.ts
// استنتاج الحساب من نص حر (اسم الحساب / وصف السطر / بيان القيد) بمطابقة كلمات اسم الحساب في دليل الحسابات.
// - يفهم الصيغ البديلة في الاسم: «المبيعات / إيراد النشاط» (بديلان) و«الصندوق (النقدية)» (الأساسي قبل القوس).
// - مرادفات شائعة للنص فقط: نقدًا/كاش ← الصندوق، تحويل/شبكة/مدى ← البنك، rent ← إيجار …
// دوال نقية. لا يخمّن بصمت: «غموض» عند تعادل مرشحين (يُحسم بالاختيار)، و«لا شيء» عند ضعف التطابق.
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
export const MAX_OPTIONS = 5;

export function infTokens(s: string): string[] {
  const out: string[] = [];
  for (const raw of normalizeText(s).split(/[^\p{L}\p{N}]+/u)) {
    let t = raw; if (t.length > 5 && t.startsWith("وال")) t = t.slice(3); else if (t.length > 4 && t.startsWith("ال")) t = t.slice(2); else if (t.length > 4 && t.startsWith("و")) t = t.slice(1);
    if (t.length > 1 && !STOP.has(t)) out.push(t);
  }
  return [...new Set(out)];
}

/** مرادفات تُضاف إلى كلمات النص (لا إلى أسماء الحسابات). المفاتيح تُطبَّع عند التحميل. */
const SYN_RAW: Record<string, string[]> = {
  صندوق: ["نقدا", "نقدي", "نقديه", "نقد", "كاش", "cash", "خزنه", "خزينه"],
  بنك: ["تحويل", "حواله", "شبكه", "مدى", "فيزا", "visa", "bank", "transfer"],
  ايجار: ["rent", "اجار"],
  رواتب: ["salary", "salaries", "payroll", "راتب", "اجور"],
  كهرباء: ["electricity"], مياه: ["water", "مياة"], انترنت: ["internet"], هاتف: ["phone"],
  بنزين: ["fuel", "petrol", "وقود"], مبيعات: ["sales", "بيع"], مشتريات: ["purchases", "شراء"],
  صيانه: ["maintenance"], تسويق: ["marketing", "advertising", "اعلان"], رسوم: ["fees", "fee"],
};
const SYN = new Map<string, string[]>();
for (const [canon, alts] of Object.entries(SYN_RAW)) for (const a of alts) { const k = normalizeText(a).trim(); SYN.set(k, [...(SYN.get(k) ?? []), normalizeText(canon).trim()]); }

/** كلمات النص مع مرادفاتها. */
export function textTokens(s: string): string[] {
  const base = infTokens(s); const out = [...base];
  for (const t of base) for (const c of SYN.get(t) ?? []) out.push(c);
  return [...new Set(out)];
}

/** تطابق تام، أو بادئة مشتركة بشرط ألا تقل الكلمة الأقصر عن 4 أحرف (ايجار ↔ ايجارات)، حتى لا تتطابق «بنك» مع «بنكية». */
const same = (a: string, b: string): boolean => a === b || (Math.min(a.length, b.length) >= 4 && (a.startsWith(b) || b.startsWith(a)));

/** صيغ الاسم المعتمدة للمطابقة: كل بديل بين «/» على حدة، والأساسي قبل القوس إن وُجد، والاسم كاملًا. */
export function nameVariants(name: string): string[] {
  const v = new Set<string>([name]);
  for (const part of name.split("/")) { const p = part.trim(); if (p) { v.add(p); const noParen = p.replace(/\(.*?\)/g, " ").trim(); if (noParen) v.add(noParen); } }
  return [...v];
}

function scoreVariant(tt: string[], textNorm: string, name: string): number {
  const nt = infTokens(name); if (!nt.length) return 0;
  const nn = normalizeText(name).trim(); if (nn.length >= 3 && textNorm.includes(nn)) return 1;
  let hit = 0; for (const a of nt) if (tt.some((t) => same(t, a))) hit++;
  return hit / nt.length;
}
/** نسبة كلمات اسم الحساب الموجودة في النص (0..1)، بأفضل صيغة للاسم. */
export function scoreName(tt: string[], textNorm: string, name: string): number {
  let best = 0; for (const v of nameVariants(name)) best = Math.max(best, scoreVariant(tt, textNorm, v)); return best;
}

export function inferAccount(text: string, pool: InfAccount[]): InferResult {
  const textNorm = normalizeText(text); const tt = textTokens(text); if (!tt.length) return { kind: "none" };
  const scored = pool.map((a) => ({ a, s: Math.max(scoreName(tt, textNorm, a.name), a.nameEn ? scoreName(tt, textNorm, a.nameEn) : 0) })).filter((x) => x.s >= MIN_SCORE).sort((x, y) => y.s - x.s || x.a.code.localeCompare(y.a.code));
  if (!scored.length) return { kind: "none" };
  const best = scored[0].s; let near = scored.filter((x) => x.s >= best - CLOSE);
  // عند التعادل يُفضَّل الحساب الورقي (بلا فروع في القائمة) على من تحته فروع.
  const leaves = near.filter((x) => !pool.some((o) => o.code !== x.a.code && o.code.startsWith(x.a.code)));
  if (leaves.length > 0 && leaves.length < near.length) near = leaves;
  return near.length > 1 ? { kind: "ambiguous", options: near.slice(0, MAX_OPTIONS).map((x) => x.a) } : { kind: "ok", acc: near[0].a, score: near[0].s };
}
