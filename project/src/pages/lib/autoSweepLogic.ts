// منطق نقي للإرسال التلقائي للمستندات المعلّقة لدى هيئة الزكاة: متى يعمل، لأي وحدات، وهل يُنبَّه المستخدم.
export const START_DELAY_MS = 20_000;       // بعد فتح التطبيق بعشرين ثانية (لا نزاحم التحميل)
export const TICK_MS = 10 * 60_000;         // فحص دوري كل عشر دقائق
export const MIN_INTERVAL_MS = 5 * 60_000;  // لا تشغيلين خلال أقل من خمس دقائق
export const NO_PROGRESS_BACKOFF_MS = 60 * 60_000; // وحدة لم يتقدم فيها شيء (مستند غير مدعوم) نتركها ساعة
export const MAX_UNITS = 6;
export const MAX_ROUNDS = 3;

export function shouldRun(i: { now: number; last: number | null; online: boolean; hidden: boolean; busy: boolean; minMs?: number }): boolean {
  if (i.busy || !i.online || i.hidden) return false;
  return i.last == null || i.now - i.last >= (i.minMs ?? MIN_INTERVAL_MS);
}

/** وحدات الفروع التي يصل إليها المستخدم فقط، بلا تكرار، وبسقف أعلى، مع تجاوز الوحدات في فترة الانتظار. */
export function unitsToSweep<T extends { id: number; branch_id: number }>(units: T[], branchIds: number[], now: number, backoff: Map<number, number>, max = MAX_UNITS): T[] {
  const mine = new Set(branchIds);
  const seen = new Set<number>();
  return units
    .filter((u) => mine.has(Number(u.branch_id)) && !seen.has(u.id) && (seen.add(u.id), true) && (backoff.get(u.id) ?? 0) <= now)
    .sort((a, b) => a.id - b.id)
    .slice(0, max);
}

export const needsSweep = (c: { retryDue: number; toIssue: number }): boolean => c.retryDue > 0 || c.toIssue > 0;

type R = { retried: { reported: number; rejected: number; error: number }; issued: { status: string }[]; failed: unknown[] };
/** هل حقق التشغيل تقدمًا فعليًا؟ (أُبلغ أو أُصدر شيء). غير ذلك يعني أن ما تبقّى لن يتغير بالتكرار. */
export const madeProgress = (r: R): boolean => r.retried.reported + r.retried.rejected + r.issued.length > 0;
/** تنبيه المستخدم فقط عند ما يحتاج تدخلًا: مستند رفضته الهيئة أو تعذّر إصداره. */
export const needsAttention = (r: R): boolean => r.retried.rejected > 0 || r.failed.length > 0 || r.issued.some((d) => d.status === "rejected");
