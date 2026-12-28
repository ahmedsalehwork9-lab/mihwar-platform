// =============================================================
// tagLogic.ts — قوائم المشروع/مركز التكلفة من القيود السابقة + كشف التهجئة المختلفة لنفس القيمة. (منطق نقي)
// =============================================================
export const normTag = (s: string): string =>
  String(s || "").toLowerCase().replace(/[ً-ٰٟـ]/g, "").replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").replace(/\s+/g, " ").trim();

/** قيم فريدة (حسب التطبيع) مرتبة بالأكثر استعمالًا ثم أبجديًا، بأول تهجئة صادفناها. */
export function distinctTags(values: (string | null | undefined)[]): string[] {
  const m = new Map<string, { v: string; n: number }>();
  for (const raw of values) {
    const v = String(raw ?? "").trim(); if (!v) continue;
    const k = normTag(v); const cur = m.get(k);
    if (cur) cur.n++; else m.set(k, { v, n: 1 });
  }
  return [...m.values()].sort((a, b) => b.n - a.n || a.v.localeCompare(b.v, "ar")).map((x) => x.v);
}

/** لو القيمة المكتوبة تطابق قيمة موجودة بعد التطبيع لكن بتهجئة مختلفة → نعيد الموجودة (اقتراح توحيد). */
export function similarTag(typed: string, existing: string[]): string | null {
  const k = normTag(typed); if (!k) return null;
  const hit = existing.find((e) => normTag(e) === k);
  return hit && hit !== typed.trim() ? hit : null;
}
