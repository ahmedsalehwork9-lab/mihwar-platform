import { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { useLang } from '../context/LanguageContext';
import { browserResetEnv, clearLocalSession, resetAppCache, SLOW_LOAD_MS } from './resetApp';
import { getBootInfo } from './bootStage';
import { peekDeviceNotice } from '../pages/lib/deviceModel';
import { supabase } from '../pages/lib/supabase';

// يظهر فوق شاشة البداية لو طالت أكثر من 10 ثوانٍ: زر لإعادة ضبط النسخة المخزَّنة وجلب النسخة الحالية.
export default function SlowLoadRescue() {
  const { t, lang } = useLang();
  const [slow, setSlow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [info, setInfo] = useState(getBootInfo());
  useEffect(() => { const id = window.setInterval(() => setInfo(getBootInfo()), 500); return () => window.clearInterval(id); }, []);
  useEffect(() => { const id = window.setTimeout(() => setSlow(true), SLOW_LOAD_MS); return () => window.clearTimeout(id); }, []);
  // لا نعرض الإنقاذ بعد رفض الجهاز (حد الأجهزة/تقييد المعدل): إعادة التحميل تُحسب محاولة جديدة وتطيل الحظر.
  if (!slow || peekDeviceNotice()) return null;
  return (
    <div dir={lang === 'ar' ? 'rtl' : 'ltr'} data-testid="slow-load-rescue" role="alert"
      className="fixed inset-x-3 bottom-8 z-[200] mx-auto max-w-md rounded-2xl border border-amber-500/40 bg-slate-900 text-slate-100 shadow-2xl px-4 py-3 text-center">
      <p className="text-sm font-semibold">{t('Loading is taking longer than usual', 'التحميل يستغرق وقتًا أطول من المعتاد')}</p>
      <p className="mt-1 text-xs text-slate-300">{t('If this device has not opened the app for a while, reset the saved version. Your account and data are not affected. Do not retry more than twice.', 'لو الجهاز لم يفتح التطبيق منذ فترة، أعد ضبط النسخة المخزَّنة. حسابك وبياناتك لا تتأثر. لا تكرر المحاولة أكثر من مرتين.')}</p>
      <button type="button" data-testid="slow-load-reset" disabled={busy}
        onClick={() => { setBusy(true); void resetAppCache(browserResetEnv()); }}
        className="mt-3 inline-flex items-center gap-2 rounded-xl bg-amber-500 px-4 py-2 text-sm font-bold text-slate-950 disabled:opacity-60">
        <RefreshCw size={16} className={busy ? 'animate-spin' : ''} aria-hidden="true" />
        {t('Reset and load the latest version', 'إعادة ضبط وتحميل أحدث نسخة')}
      </button>
      <button type="button" data-testid="slow-load-signout" disabled={busy}
        onClick={() => {
          setBusy(true);
          try { clearLocalSession(localStorage, (supabase.auth as unknown as { storageKey?: string }).storageKey); } catch { /* نكمل */ }
          void resetAppCache(browserResetEnv());
        }}
        className="mt-2 block w-full rounded-xl border border-slate-600 px-4 py-2 text-xs font-semibold text-slate-200 disabled:opacity-60">
        {t('Still stuck? Clear the saved login on this device and sign in again', 'ما زال عالقًا؟ امسح الدخول المحفوظ على هذا الجهاز وسجّل الدخول من جديد')}
      </button>
      <p dir="ltr" data-testid="slow-load-stage" className="mt-2 text-[10px] text-slate-500 break-all">stage: {info.stage}{info.error ? ` · ${info.error}` : ''}</p>
    </div>
  );
}
