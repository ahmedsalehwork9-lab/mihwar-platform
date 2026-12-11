import { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { useLang } from '../context/LanguageContext';
import { browserResetEnv, resetAppCache, SLOW_LOAD_MS } from './resetApp';

// يظهر فوق شاشة البداية لو طالت أكثر من 10 ثوانٍ: زر لإعادة ضبط النسخة المخزَّنة وجلب النسخة الحالية.
export default function SlowLoadRescue() {
  const { t, lang } = useLang();
  const [slow, setSlow] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => { const id = window.setTimeout(() => setSlow(true), SLOW_LOAD_MS); return () => window.clearTimeout(id); }, []);
  if (!slow) return null;
  return (
    <div dir={lang === 'ar' ? 'rtl' : 'ltr'} data-testid="slow-load-rescue" role="alert"
      className="fixed inset-x-3 bottom-8 z-[200] mx-auto max-w-md rounded-2xl border border-amber-500/40 bg-slate-900 text-slate-100 shadow-2xl px-4 py-3 text-center">
      <p className="text-sm font-semibold">{t('Loading is taking longer than usual', 'التحميل يستغرق وقتًا أطول من المعتاد')}</p>
      <p className="mt-1 text-xs text-slate-300">{t('If this device has not opened the app for a while, reset the saved version. Your account and data are not affected.', 'لو الجهاز لم يفتح التطبيق منذ فترة، أعد ضبط النسخة المخزَّنة. حسابك وبياناتك لا تتأثر.')}</p>
      <button type="button" data-testid="slow-load-reset" disabled={busy}
        onClick={() => { setBusy(true); void resetAppCache(browserResetEnv()); }}
        className="mt-3 inline-flex items-center gap-2 rounded-xl bg-amber-500 px-4 py-2 text-sm font-bold text-slate-950 disabled:opacity-60">
        <RefreshCw size={16} className={busy ? 'animate-spin' : ''} aria-hidden="true" />
        {t('Reset and load the latest version', 'إعادة ضبط وتحميل أحدث نسخة')}
      </button>
    </div>
  );
}
