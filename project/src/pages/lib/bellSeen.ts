// src/pages/lib/bellSeen.ts
// حالة «جديد/مقروء» لتنبيهات الجرس الحيّة (نفاد/انخفاض المخزون، الطلبات المعلّقة). هذه التنبيهات تُحسب من البيانات الحالية ولا
// تُخزَّن كصفوف، فنحفظ محليًا مفاتيح ما رآه المستخدم: الجديد = مفتاح غير موجود في المحفوظ. لكل مستخدم/نطاق مجموعته.
export type SeenStore = Pick<Storage, "getItem" | "setItem">;
const PREFIX = "mihwar.bell.seen.v1:";

/** مفتاح التنبيه. المخزون المنخفض يتضمن الكمية فيُعاد التنبيه عند هبوطها أكثر. */
export const alertKey = (kind: "oos" | "ls" | "po", id: string | number, qty?: number | null): string => (kind === "ls" ? `ls-${id}-${qty ?? ""}` : `${kind}-${id}`);

export function loadSeen(scope: string, store?: SeenStore | null): Set<string> {
  try { const st = store ?? (typeof localStorage !== "undefined" ? localStorage : null); const raw = st?.getItem(PREFIX + scope); const a: unknown = raw ? JSON.parse(raw) : []; return new Set(Array.isArray(a) ? a.filter((x): x is string => typeof x === "string") : []); } catch { return new Set(); }
}
/** يحفظ مفاتيح التنبيهات الحالية كمرئية (ويُسقط ما زال: إن عاد النفاد لاحقًا يُعدّ جديدًا). */
export function saveSeen(scope: string, keys: Iterable<string>, store?: SeenStore | null): void {
  try { const st = store ?? (typeof localStorage !== "undefined" ? localStorage : null); st?.setItem(PREFIX + scope, JSON.stringify(Array.from(new Set(keys)))); } catch { /* التخزين اختياري */ }
}
export const unseenKeys = (keys: readonly string[], seen: ReadonlySet<string>): string[] => keys.filter((k) => !seen.has(k));
