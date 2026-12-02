// toastLogic.ts — منطق الإشعارات الموحّدة (بلا React، قابل للاختبار).
// يُستخدم عبر notify(...) من أي مكان؛ <ToastHost /> يعرض النتيجة بتصميم موحّد داكن/فاتح وثنائي اللغة.

export type ToastTone = 'success' | 'error' | 'warn' | 'info';
export type ToastItem = { id: number; tone: ToastTone; msg: string; count: number; stamp: number; ms: number };

export const MAX_VISIBLE = 4;

const SUCCESS_RE = /(✓|✔|\bsuccess|\bsaved\b|\bupdated\b|\bcreated\b|\bposted\b|\bdeleted\b|\bimported\b|\bconverted\b|\brecorded\b|\badded\b|\bmoved\b|\bsent\b|تم\s|تمّ|بنجاح)/i;
const ERROR_RE = /(تعذّر|تعذر|فشل|فشلت|حدث خطأ|خطأ|failed|failure|could not|couldn't|can't|cannot save|unable|\berror\b|not found|لم يتم العثور|غير صالح|invalid)/i;
const WARN_RE = /(^|\s)(أدخل|ادخل|اختر|اكتب|أكمل|أضف|يرجى|فضلًا|فضلا|فعّل|اسمح|لم تختر|يجب|لا يوجد|لا توجد|توجد|يوجد|مستخدم مسبقًا|enter\b|select\b|choose\b|add at least|fill\b|please\b|allow pop|enable pop|must\b|already|no valid|no changes|nothing|there is a difference)/i;

/** يخمّن النبرة من نص الرسالة حين لا تُحدَّد صراحةً. */
export function detectTone(msg: string): ToastTone {
  const s = String(msg || '');
  const ok = SUCCESS_RE.test(s);
  const bad = ERROR_RE.test(s);
  if (ok && bad) return 'warn';           // نجح جزء وفشل جزء (مثلًا: تم حفظ 3 · فشل 1)
  if (bad) return 'error';
  if (/^\s*(✓|✔)/.test(s) || ok) return 'success';
  if (WARN_RE.test(s)) return 'warn';
  return 'info';
}

/** مدة العرض بالمللي ثانية: الأخطاء أطول، والنص الطويل يأخذ وقتًا أكثر للقراءة. */
export function durationFor(tone: ToastTone, msg: string): number {
  const base = tone === 'success' ? 3500 : tone === 'error' ? 8000 : 5500;
  const extra = Math.max(0, msg.length - 70) * 45;
  return Math.min(base + extra, 16000);
}

export function normalizeMessage(input: unknown): string {
  if (input == null) return '';
  if (typeof input === 'string') return input.trim();
  if (input instanceof Error) return (input.message || '').trim();
  try { return String(input).trim(); } catch { return ''; }
}

/** يزيل علامة ✓ البادئة من النص (الأيقونة تؤدي الغرض). */
export function stripCheckMark(msg: string): string {
  return msg.replace(/^\s*[✓✔]\s*/, '').trim() || msg;
}

let seq = 0;

/** يضيف رسالة إلى القائمة: يدمج المكرّر الظاهر حاليًا (عدّاد ×N) ويحدّ العدد الظاهر. */
export function pushToast(list: ToastItem[], msg: string, tone: ToastTone, now: number): ToastItem[] {
  const dup = list.find((x) => x.msg === msg && x.tone === tone);
  if (dup) return list.map((x) => (x === dup ? { ...x, count: x.count + 1, stamp: now } : x));
  const next = [...list, { id: ++seq, tone, msg, count: 1, stamp: now, ms: durationFor(tone, msg) }];
  return next.length > MAX_VISIBLE ? next.slice(next.length - MAX_VISIBLE) : next;
}

export function removeToast(list: ToastItem[], id: number): ToastItem[] {
  return list.filter((x) => x.id !== id);
}
