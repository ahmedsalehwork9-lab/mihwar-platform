// إرسال تلقائي صامت للمستندات المعلّقة لدى هيئة الزكاة: عند فتح التطبيق، وعند عودة الاتصال، ودوريًا.
// لا يُصدر شيئًا بلا سبب: يعدّ أولًا (dryRun) ولا يرسل إلا إن وُجد معلّق، ويفشل بصمت فلا يعطّل أي شاشة.
// الخادم آمن للتكرار (لا إصدار مزدوج لنفس المصدر)، فتعدد التبويبات لا يضر.
import { notify } from "../../components/Toaster";
import { isArNow } from "../../context/LanguageContext";
import { supabase } from "./supabase";
import { zatcaPendingCount, zatcaSweep } from "./zatcaClient";
import { noteSentCount, sweepSentCount } from "./zatcaNotice";
import { MAX_ROUNDS, NO_PROGRESS_BACKOFF_MS, START_DELAY_MS, TICK_MS, madeProgress, needsAttention, needsSweep, shouldRun, unitsToSweep } from "./autoSweepLogic";

let busy = false;
let last: number | null = null;
let warned = false;
const backoff = new Map<number, number>();

async function runOnce(branchIds: number[]): Promise<void> {
  busy = true; last = Date.now();
  try {
    const { data } = await supabase.from("zatca_units").select("id, branch_id").eq("status", "active").in("branch_id", branchIds);
    for (const u of unitsToSweep((data ?? []) as { id: number; branch_id: number }[], branchIds, Date.now(), backoff)) {
      try {
        if (!needsSweep(await zatcaPendingCount(u.id))) continue;
        for (let round = 0; round < MAX_ROUNDS; round++) {
          const r = await zatcaSweep(u.id); noteSentCount(sweepSentCount(r));
          if (needsAttention(r) && !warned) {
            warned = true;
            notify.warn(isArNow() ? "هناك مستند لدى هيئة الزكاة يحتاج مراجعة. افتح صفحة الفوترة الإلكترونية." : "A ZATCA document needs review. Open the e-invoicing page.");
          }
          if (!madeProgress(r)) { backoff.set(u.id, Date.now() + NO_PROGRESS_BACKOFF_MS); break; }
          if (r.remaining === 0) break;
        }
      } catch { /* صمت: المحاولة التالية بعد قليل */ }
    }
  } catch { /* صمت */ } finally { busy = false; }
}

/** يبدأ الإرسال التلقائي ويعيد دالة الإيقاف. لا يعمل للحسابات القرائية ولا بلا فروع. */
export function startZatcaAutoSweep(branchIds: number[], readOnly: boolean): () => void {
  if (readOnly || branchIds.length === 0 || typeof window === "undefined") return () => {};
  const tryRun = (): void => {
    if (shouldRun({ now: Date.now(), last, online: navigator.onLine, hidden: document.hidden, busy })) void runOnce(branchIds);
  };
  const first = window.setTimeout(tryRun, START_DELAY_MS);
  const tick = window.setInterval(tryRun, TICK_MS);
  window.addEventListener("online", tryRun);
  document.addEventListener("visibilitychange", tryRun);
  return () => { window.clearTimeout(first); window.clearInterval(tick); window.removeEventListener("online", tryRun); document.removeEventListener("visibilitychange", tryRun); };
}
