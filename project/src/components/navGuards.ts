// =============================================================
// navGuards.ts — تسجيلات تُستشار عند «رجوع»: (1) نوافذ/أدراج مفتوحة تُغلق أولًا (2) حرّاس المغادرة (حفظ مسودة قبل الخروج).
// =============================================================
import { useEffect, useRef } from "react";

type BackHandler = () => boolean;
type LeaveGuard = () => Promise<boolean> | boolean;
const handlers: BackHandler[] = [];
const guards: LeaveGuard[] = [];

function reg<T>(list: T[], fn: T): () => void { list.push(fn); return () => { const i = list.lastIndexOf(fn); if (i >= 0) list.splice(i, 1); }; }
export const registerBackHandler = (fn: BackHandler): (() => void) => reg(handlers, fn);
export const registerLeaveGuard = (fn: LeaveGuard): (() => void) => reg(guards, fn);

/** الأحدث أولًا؛ true = أُغلقت نافذة ويُلغى الرجوع. */
export function runBackHandlers(): boolean {
  for (let i = handlers.length - 1; i >= 0; i--) { try { if (handlers[i]()) return true; } catch { /* تجاهل */ } }
  return false;
}
/** كل الحرّاس يجب أن يسمحوا؛ خطأ في حارس لا يمنع المغادرة. */
export async function runLeaveGuards(): Promise<boolean> {
  for (const g of [...guards]) { try { if (!(await g())) return false; } catch { /* لا تحبس المستخدم */ } }
  return true;
}
export const __resetNavGuards = (): void => { handlers.length = 0; guards.length = 0; };

/** يغلق هذه النافذة عند الرجوع (زر المتصفح/الجوال أو زر الرجوع العام) بدل مغادرة الصفحة. */
export function useBackClose(onClose: () => void): void {
  const ref = useRef(onClose); ref.current = onClose;
  useEffect(() => registerBackHandler(() => { ref.current(); return true; }), []);
}
/** حارس مغادرة يعمل بآخر نسخة من الدالة دون إعادة تسجيل. */
export function useLeaveGuard(fn: LeaveGuard): void {
  const ref = useRef(fn); ref.current = fn;
  useEffect(() => registerLeaveGuard(() => ref.current()), []);
}
