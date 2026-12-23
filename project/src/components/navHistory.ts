// =============================================================
// navHistory.ts — سجل التنقل الداخلي (الصفحة + قسم الحسابات) للرجوع العام. منطق نقيّ بلا React.
// التطبيق بلا عناوين URL للصفحات، لذا نحتفظ بمكدّس مداخل ونربطه بسجل المتصفح عبر state فقط (الرابط لا يتغير).
// =============================================================
export type NavEntry = { page: string; section: string | null };
export type NavStack = { entries: NavEntry[]; depth: number };

/** القسم يخص صفحة الحسابات فقط؛ غيرها يُهمل القسم كي لا تتكرر مداخل متطابقة. */
export const entryOf = (page: string, section: string | null | undefined): NavEntry => ({ page, section: page === "accounting" ? (section ?? null) : null });
export const sameEntry = (a: NavEntry | undefined, b: NavEntry | undefined): boolean => !!a && !!b && a.page === b.page && a.section === b.section;

export const initStack = (e: NavEntry): NavStack => ({ entries: [e], depth: 0 });
export const currentEntry = (s: NavStack): NavEntry => s.entries[s.depth];
export const canGoBack = (s: NavStack): boolean => s.depth > 0;

/** إضافة مدخل جديد: يُهمل التكرار، ويُقطع «الأمام» عند تنقل جديد. */
export function pushEntry(s: NavStack, e: NavEntry): NavStack {
  if (sameEntry(currentEntry(s), e)) return s;
  return { entries: [...s.entries.slice(0, s.depth + 1), e], depth: s.depth + 1 };
}
/** الانتقال لعمق محدد (رجوع/أمام) — null إن كان خارج النطاق أو هو الحالي. */
export function moveTo(s: NavStack, n: number): { stack: NavStack; entry: NavEntry } | null {
  if (!Number.isInteger(n) || n < 0 || n >= s.entries.length || n === s.depth) return null;
  return { stack: { entries: s.entries, depth: n }, entry: s.entries[n] };
}
/** رقم العمق المخزّن في history.state (أو null إن لم يكن من التطبيق). */
export function depthFromState(state: unknown): number | null {
  if (!state || typeof state !== "object") return null;
  const v = (state as { mw?: unknown }).mw;
  return typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : null;
}
