// =============================================================
// accountLock.ts — منطق نقي: متى يُوقَف حساب المجموعة (انتهاء التجربة/إيقاف يدوي).
// يطابق دالة org_is_locked في قاعدة البيانات. أدمن المنصة لا يُوقَف أبدًا.
// =============================================================
export type LockReason = "trial_expired" | "suspended" | "expired";
export type LockInput = { subscription_status?: string | null; trial_ends_at?: string | null; is_internal?: boolean; timezone?: string | null };

/** تاريخ اليوم yyyy-mm-dd بتوقيت المجموعة. */
export function todayIn(tz: string | null | undefined, now: Date = new Date()): string {
  try { return new Intl.DateTimeFormat("en-CA", { timeZone: tz || "Asia/Riyadh", year: "numeric", month: "2-digit", day: "2-digit" }).format(now); }
  catch { return now.toISOString().slice(0, 10); }
}

/** أيام متبقية (0 = آخر يوم، سالب = انتهت). null لو لا يوجد تاريخ. */
export function trialDaysLeft(trialEnds: string | null | undefined, today: string): number | null {
  if (!trialEnds) return null;
  const e = Date.parse(String(trialEnds).slice(0, 10) + "T00:00:00Z"), t = Date.parse(today + "T00:00:00Z");
  if (Number.isNaN(e) || Number.isNaN(t)) return null;
  return Math.round((e - t) / 86400000);
}

/** سبب الإيقاف أو null لو الحساب يعمل. آخر يوم في التجربة يعمل؛ الإيقاف يبدأ في اليوم التالي. */
export function lockReason(c: LockInput, now: Date = new Date()): LockReason | null {
  if (c.is_internal) return null;
  const st = c.subscription_status || "active";
  if (st === "suspended") return "suspended";
  if (st === "expired") return "expired";
  if (st === "trial") {
    const d = trialDaysLeft(c.trial_ends_at, todayIn(c.timezone, now));
    if (d != null && d < 0) return "trial_expired";
  }
  return null;
}

export const isLocked = (c: LockInput, isAdmin: boolean, now: Date = new Date()): boolean => !isAdmin && lockReason(c, now) != null;

export const STATUS_OPTIONS = ["trial", "active", "suspended", "expired"] as const;
export type SubStatus = (typeof STATUS_OPTIONS)[number];
export const STATUS_AR: Record<string, string> = { trial: "تجريبي", active: "نشط", suspended: "موقوف", expired: "منتهٍ" };
export const STATUS_EN: Record<string, string> = { trial: "Trial", active: "Active", suspended: "Suspended", expired: "Expired" };

/** تحقق من مدخلات الأدمن قبل الاستدعاء: التجريبي يتطلب تاريخ انتهاء بصيغة صحيحة. */
export function validateChange(status: string, trialEnds: string): string | null {
  if (!(STATUS_OPTIONS as readonly string[]).includes(status)) return "bad_status";
  if (status === "trial" && !/^\d{4}-\d{2}-\d{2}$/.test(trialEnds)) return "trial_needs_date";
  return null;
}

/** رقم دعم المنصة على واتساب (يظهر في شاشة إيقاف الحساب). */
export const SUPPORT_WHATSAPP_DISPLAY = "+966 55 930 1659";
export const SUPPORT_WHATSAPP_DIGITS = "966559301659";

/** رابط واتساب للدعم برسالة جاهزة بحسب سبب الإيقاف. */
export function supportWaLink(reason: LockReason, ar: boolean): string {
  const msg = ar
    ? (reason === "trial_expired" ? "السلام عليكم، انتهت الفترة التجريبية لحسابي في محور وأرغب في التجديد/التفعيل." : "السلام عليكم، حسابي في محور موقوف وأرغب في إعادة التفعيل.")
    : (reason === "trial_expired" ? "Hello, my MIHWAR trial period has ended and I would like to renew/activate my account." : "Hello, my MIHWAR account is suspended and I would like it reactivated.");
  return `https://wa.me/${SUPPORT_WHATSAPP_DIGITS}?text=${encodeURIComponent(msg)}`;
}
