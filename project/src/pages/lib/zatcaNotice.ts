// إشعار «تم بحمد الله إرسال الفواتير للهيئة». يجمع الإرسالات المتقاربة في رسالة واحدة ويعدّ كل مستند مرة واحدة.
// «أُرسل» = status مُبلَّغ (reported) أو معتمد (cleared). الموقّع محليًا (signed) أو المرفوض أو الخطأ لا يُحتسب.
import { notify } from "../../components/Toaster";
import { isArNow } from "../../context/LanguageContext";

export const isSentStatus = (s: string | null | undefined): boolean => s === "reported" || s === "cleared";

/** نص الإشعار (نقي للاختبار). */
export function sentMessage(n: number, ar: boolean): string {
  if (!ar) return n === 1 ? "Alhamdulillah, the invoice was sent to ZATCA ✓" : `Alhamdulillah, ${n} invoices were sent to ZATCA ✓`;
  const what = n === 1 ? "الفاتورة" : n === 2 ? "فاتورتين" : n <= 10 ? `${n} فواتير` : `${n} فاتورة`;
  return `تم بحمد الله إرسال ${what} إلى هيئة الزكاة والضريبة والجمارك ✓`;
}

/** عدد ما أرسله المُكنِّس في دفعة: المعاد إبلاغه + المُصدَر الذي أُبلغ/اعتُمد. */
export const sweepSentCount = (r: { retried: { reported: number }; issued: { status: string }[] }): number => r.retried.reported + r.issued.filter((d) => isSentStatus(d.status)).length;

const WINDOW_MS = 2500;
const counted = new Set<string>();
let pending = 0;
let timer: ReturnType<typeof setTimeout> | null = null;

function schedule(): void {
  if (timer) return;
  timer = setTimeout(() => { const n = pending; pending = 0; timer = null; if (n > 0) notify.success(sentMessage(n, isArNow())); }, WINDOW_MS);
}
/** مستند واحد بمفتاحه (table:id): لا يُحتسب مرتين حتى لو طُلب الإصدار مرتين. */
export function noteSentDoc(table: string, id: number): void {
  const k = `${table}:${id}`; if (counted.has(k)) return; counted.add(k); pending += 1; schedule();
}
/** عدد بلا مفاتيح (إعادة الإبلاغ داخل المُكنِّس). */
export function noteSentCount(n: number): void { if (n > 0) { pending += n; schedule(); } }
export const _resetNoticeForTest = (): void => { counted.clear(); pending = 0; if (timer) clearTimeout(timer); timer = null; };
