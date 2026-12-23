// =============================================================
// returnTo.ts — «رجوع إلى الصفحة السابقة» بعد قفزة من صفحة إلى أخرى (مثل فاتورة المبيعات ← مرتجعات المبيعات).
// يُحفظ في sessionStorage (يزول بإغلاق التبويب) وينتهي بعد 6 ساعات. دوال التحليل نقية وقابلة للاختبار.
// =============================================================
export type ReturnInfo = { page: string; section?: string; labelEn: string; labelAr: string; draftId?: number | null; at: number };
export const RETURN_KEY = "mihwar_return_to";
export const RESUME_KEY = "mihwar_resume_draft";
const MAX_AGE = 6 * 3600 * 1000;

export function parseReturn(raw: string | null, now: number): ReturnInfo | null {
  if (!raw) return null;
  try {
    const o = JSON.parse(raw) as Partial<ReturnInfo>;
    if (!o || typeof o.page !== "string" || !o.page || typeof o.labelEn !== "string" || typeof o.labelAr !== "string" || typeof o.at !== "number") return null;
    if (now - o.at > MAX_AGE || o.at > now + 60_000) return null;
    return { page: o.page, section: typeof o.section === "string" ? o.section : undefined, labelEn: o.labelEn, labelAr: o.labelAr, draftId: typeof o.draftId === "number" ? o.draftId : null, at: o.at };
  } catch { return null; }
}
/** الشريط يظهر فقط حين تكون الصفحة الحالية غير صفحة المنشأ */
export const shouldShowReturn = (info: ReturnInfo | null, currentPage: string): boolean => !!info && info.page !== currentPage;
export const parseResume = (raw: string | null): number | null => { const n = Number(raw); return raw != null && raw !== "" && Number.isInteger(n) && n > 0 ? n : null; };

const ss = (): Storage | null => { try { return typeof sessionStorage === "undefined" ? null : sessionStorage; } catch { return null; } };
export function setReturn(info: Omit<ReturnInfo, "at">): void { try { ss()?.setItem(RETURN_KEY, JSON.stringify({ ...info, at: Date.now() })); } catch { /* التخزين غير متاح */ } }
export function getReturn(): ReturnInfo | null { try { return parseReturn(ss()?.getItem(RETURN_KEY) ?? null, Date.now()); } catch { return null; } }
export function clearReturn(): void { try { ss()?.removeItem(RETURN_KEY); } catch { /* */ } }
export function setResume(id: number): void { try { ss()?.setItem(RESUME_KEY, String(id)); } catch { /* */ } }
export function peekResume(): number | null { try { return parseResume(ss()?.getItem(RESUME_KEY) ?? null); } catch { return null; } }
export function clearResume(): void { try { ss()?.removeItem(RESUME_KEY); } catch { /* */ } }
