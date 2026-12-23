// =============================================================
// src/pages/sales/substitutesLogic.ts
// اقتراح بدائل لصنف نفد، بالاستنتاج من بيانات الأصناف الموجودة (بلا إدخال يدوي ولا حقول جديدة):
//  1) نفس رقم القطعة بصيغة مختلفة (فواصل/مسافات)           → «مطابق»
//  2) تقاطع أرقام مرجعية (OEM/بديل/متوافق…) في الخصائص أو الكود → «رقم مرجعي»
//  3) تشابه الاسم + نفس الفئة (+ نفس الموديل)                  → «مشابه»
// دوال نقية؛ الترتيب بالأعلى درجة ثم الأكثر توفرًا.
// =============================================================
import { normalizeText } from "../lib/smartSearch";

export type SubProduct = { id: number; code: string; name: string; brand: string; model: string; category: string; qty: number; price: number; attributes: Record<string, unknown> | null };
export type SubReason = "manual" | "code" | "oem" | "similar";
export type Substitute = { product: SubProduct; score: number; reason: SubReason; shared: string[] };

export const normCode = (s: unknown): string => String(s ?? "").toLowerCase().replace(/[^0-9a-zء-ي]/g, "");
const REF_KEY = /(oem|part|ref|origin|alt|compat|cross|interchange|بديل|متوافق|اصل|أصل|مرجع|رقم)/i;
const STOP = new Set(["قطعه", "قطعة", "جديد", "اصلي", "أصلي", "تجاري", "طقم", "the", "for", "new", "set", "part", "جديده", "مع", "من", "في"]);

/** كل الأرقام المرجعية للصنف: كوده + قيم الخصائص التي مفتاحها يدل على رقم مرجعي (تُقسَّم بالفواصل والمسافات). */
export function refNumbers(p: Pick<SubProduct, "code" | "attributes">): Set<string> {
  const out = new Set<string>(); const c = normCode(p.code); if (c.length >= 4) out.add(c);
  for (const [k, v] of Object.entries(p.attributes ?? {})) {
    if (k === "unit" || !REF_KEY.test(k)) continue;
    for (const part of String(v ?? "").split(/[,;|/\n،]+/)) { const n = normCode(part); if (n.length >= 4) out.add(n); }
  }
  return out;
}
export function nameTokens(name: string): string[] {
  return [...new Set(normalizeText(name).split(/\s+/).filter((t) => t.length > 1 && !STOP.has(t)))];
}
const jaccard = (a: string[], b: string[]): { j: number; shared: string[] } => {
  const sb = new Set(b); const shared = a.filter((x) => sb.has(x)); const uni = new Set([...a, ...b]).size;
  return { j: uni ? shared.length / uni : 0, shared };
};

export function scoreSubstitute(base: SubProduct, cand: SubProduct): Substitute | null {
  if (cand.id === base.id) return null;
  const bc = normCode(base.code), cc = normCode(cand.code);
  if (bc && cc === bc) { return base.code.trim().toLowerCase() === cand.code.trim().toLowerCase() ? null : { product: cand, score: 100, reason: "code", shared: [cand.code] }; }
  const br = refNumbers(base), cr = refNumbers(cand); const common = [...br].filter((x) => cr.has(x));
  if (common.length) return { product: cand, score: 90, reason: "oem", shared: common };
  const sameCat = !!base.category && normalizeText(base.category) === normalizeText(cand.category);
  const { j, shared } = jaccard(nameTokens(base.name), nameTokens(cand.name));
  const sameModel = !!base.model && normalizeText(base.model) === normalizeText(cand.model);
  const enough = shared.length >= 2 || (shared.length >= 1 && j >= 0.75);
  if (enough && j >= 0.4 && (sameCat || sameModel || (!base.category && !cand.category))) return { product: cand, score: Math.round(50 + 30 * j + (sameModel ? 5 : 0) + (sameCat ? 4 : 0)), reason: "similar", shared };
  return null;
}

/** أفضل البدائل المتوفرة (qty>0 افتراضيًا). */
export function rankSubstitutes(base: SubProduct, candidates: SubProduct[], opts: { limit?: number; availableOnly?: boolean } = {}): Substitute[] {
  const { limit = 5, availableOnly = true } = opts;
  return candidates.filter((c) => !availableOnly || c.qty > 0).map((c) => scoreSubstitute(base, c)).filter((x): x is Substitute => x != null)
    .sort((a, b) => b.score - a.score || b.product.qty - a.product.qty || a.product.name.localeCompare(b.product.name)).slice(0, limit);
}
export const REASON_TXT: Record<SubReason, { en: string; ar: string }> = { manual: { en: "Confirmed alternative", ar: "بديل مؤكَّد" }, code: { en: "Same part no.", ar: "نفس رقم القطعة" }, oem: { en: "Matching reference no.", ar: "رقم مرجعي مطابق" }, similar: { en: "Similar item", ar: "صنف مشابه" } };

/** بدائل مؤكَّدة متوفرة في فروع أخرى (لا في الفرع الحالي). */
export type ElsewhereAlt = { code: string; name: string; total: number; branches: { name: string; qty: number }[] };
export function groupElsewhere(rows: { shop_id: number; product_code: string; product_name: string; quantity: number }[], names: Map<number, string>): ElsewhereAlt[] {
  const m = new Map<string, ElsewhereAlt>();
  for (const r of rows) {
    const qty = Number(r.quantity) || 0; if (qty <= 0) continue;
    const k = String(r.product_code ?? "").trim().replace(/\s+/g, " ").toLowerCase(); if (!k) continue;
    const cur = m.get(k) ?? { code: r.product_code, name: r.product_name, total: 0, branches: [] };
    cur.total += qty; cur.branches.push({ name: names.get(Number(r.shop_id)) ?? `#${r.shop_id}`, qty }); m.set(k, cur);
  }
  return [...m.values()].map((a) => ({ ...a, branches: a.branches.sort((x, y) => y.qty - x.qty) })).sort((a, b) => b.total - a.total);
}
