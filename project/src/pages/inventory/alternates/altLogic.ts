// =============================================================
// src/pages/inventory/alternates/altLogic.ts — البدائل المؤكَّدة يدويًا (على مستوى كود الصنف) + اقتراحات من رقم القطعة. دوال نقية.
// تطبيع الكود مطابق لدالة الخادم gl__alt_norm: lower + trim + دمج المسافات.
// =============================================================
export type AltLink = { id: number; a: string; b: string; note: string };
export type AltItem = { id: number; branchId: number; code: string; name: string; qty: number };
export type CodeGroup = { key: string; code: string; name: string; total: number; byBranch: Map<number, number> };

export const normCodeKey = (s: unknown): string => String(s ?? "").trim().replace(/\s+/g, " ").toLowerCase();
export const orderPair = (x: string, y: string): [string, string] => { const a = normCodeKey(x), b = normCodeKey(y); return a < b ? [a, b] : [b, a]; };

/** رقم القطعة: أول سلسلة من 8–10 أرقام غير ملتصقة بأرقام أخرى (T-894390777-0 → 894390777). null إن لم توجد */
export function coreNumber(code: string): string | null {
  const m = /(?<!\d)(\d{8,10})(?!\d)/.exec(String(code ?? ""));
  return m ? m[1] : null;
}

/** يجمع صفوف الأصناف (لكل فرع) في مجموعة لكل كود مطبَّع */
export function groupByCode(items: AltItem[]): Map<string, CodeGroup> {
  const m = new Map<string, CodeGroup>();
  for (const i of items) {
    const key = normCodeKey(i.code); if (!key) continue;
    let g = m.get(key); if (!g) { g = { key, code: i.code.trim(), name: i.name, total: 0, byBranch: new Map() }; m.set(key, g); }
    g.total += i.qty; g.byBranch.set(i.branchId, (g.byBranch.get(i.branchId) ?? 0) + i.qty);
  }
  return m;
}

/** أكواد البدائل المؤكَّدة لكود معيّن (مفاتيح مطبَّعة) مع معرّف الرابط والملاحظة */
export function alternatesOf(code: string, links: AltLink[]): { key: string; linkId: number; note: string }[] {
  const k = normCodeKey(code); const out: { key: string; linkId: number; note: string }[] = [];
  for (const l of links) { if (l.a === k) out.push({ key: l.b, linkId: l.id, note: l.note }); else if (l.b === k) out.push({ key: l.a, linkId: l.id, note: l.note }); }
  return out;
}

export type AltSuggestion = { key: string; code: string; name: string; total: number };

/** اقتراحات من نفس رقم القطعة، لم تُؤكَّد بعد. للمراجعة اليدوية فقط، لا تُعامَل كبدائل قبل التأكيد. */
export function suggestFromCore(code: string, groups: Map<string, CodeGroup>, links: AltLink[]): AltSuggestion[] {
  const core = coreNumber(code); if (!core) return [];
  const self = normCodeKey(code); const confirmed = new Set(alternatesOf(code, links).map((x) => x.key));
  const out: AltSuggestion[] = [];
  for (const g of groups.values()) { if (g.key === self || confirmed.has(g.key) || coreNumber(g.code) !== core) continue; out.push({ key: g.key, code: g.code, name: g.name, total: g.total }); }
  return out.sort((x, y) => y.total - x.total || x.code.localeCompare(y.code));
}

/** عدد البدائل المؤكَّدة لكل كود (للعرض في القوائم) */
export function alternateCounts(links: AltLink[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const l of links) { m.set(l.a, (m.get(l.a) ?? 0) + 1); m.set(l.b, (m.get(l.b) ?? 0) + 1); }
  return m;
}
