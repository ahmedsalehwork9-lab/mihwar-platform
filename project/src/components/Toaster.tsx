// Toaster.tsx — إشعارات موحّدة تحل محل window.alert في كل المشروع.
// الاستخدام من أي مكان (حتى خارج React):
//   notify("✓ تم الحفظ");                 // النبرة تُستنتج من النص
//   notify.success(...) / .error(...) / .warn(...) / .info(...)
// <ToastHost /> يُركَّب مرة واحدة (في main.tsx). بدونه يرجع النظام إلى window.alert تلقائيًا.
// داكن/فاتح، RTL/LTR، يتوقف المؤقّت عند المرور بالفأرة، أخطاء أطول عرضًا، يدمج المكرّر (×N).

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTheme } from '../context/ThemeContext';
import { isArNow } from '../context/LanguageContext';
import {
  detectTone, normalizeMessage, stripCheckMark, pushToast, removeToast,
  type ToastItem, type ToastTone,
} from './toastLogic';

let items: ToastItem[] = [];
let hostMounted = 0;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

function show(input: unknown, tone?: ToastTone): void {
  const msg = normalizeMessage(input);
  if (!msg) return;
  if (!hostMounted) {
    // لا يوجد مضيف (بيئة اختبار/شاشة مبكرة): نرجع إلى مربع المتصفح
    try { if (typeof window !== 'undefined' && typeof window.alert === 'function') window.alert(msg); } catch { /* ignore */ }
    return;
  }
  const t = tone ?? detectTone(msg);
  items = pushToast(items, stripCheckMark(msg), t, Date.now());
  emit();
}

export function dismissToast(id: number) { items = removeToast(items, id); emit(); }

export const notify = Object.assign(
  (msg: unknown) => show(msg),
  {
    success: (msg: unknown) => show(msg, 'success'),
    error: (msg: unknown) => show(msg, 'error'),
    warn: (msg: unknown) => show(msg, 'warn'),
    info: (msg: unknown) => show(msg, 'info'),
  },
);

const ICON: Record<ToastTone, string> = {
  success: 'M20 6 9 17l-5-5',
  error: 'M12 8v5M12 16.5h.01M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z',
  warn: 'M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z',
  info: 'M12 11v5M12 7.5h.01M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z',
};

function Card({ it, dark }: { it: ToastItem; dark: boolean }) {
  const [paused, setPaused] = useState(false);
  const ar = isArNow();

  useEffect(() => {
    if (paused) return;
    const h = window.setTimeout(() => dismissToast(it.id), it.ms);
    return () => window.clearTimeout(h);
  }, [paused, it.id, it.ms, it.stamp]);

  const c = {
    card: dark ? '#0f1f44' : '#ffffff', bd: dark ? '#27407a' : '#d5ddef', tx: dark ? '#eef3ff' : '#0f1b3d', mu: dark ? '#a3b4d9' : '#566892',
    success: dark ? '#34d399' : '#0f9d6b', error: dark ? '#f87171' : '#d92d20', warn: dark ? '#f5b942' : '#b7791f', info: '#0a84ff',
  };
  const soft: Record<ToastTone, string> = {
    success: dark ? '#0c3a31' : '#e3f7ee', error: dark ? '#3a1620' : '#fdeceb', warn: dark ? '#3a2d12' : '#fff4dc', info: dark ? '#0f2a5c' : '#e3f0ff',
  };
  const label: Record<ToastTone, string> = ar
    ? { success: 'تم', error: 'تعذّر', warn: 'تنبيه', info: 'ملاحظة' }
    : { success: 'Done', error: 'Failed', warn: 'Heads up', info: 'Note' };
  const col = c[it.tone];

  return (
    <div
      role={it.tone === 'error' || it.tone === 'warn' ? 'alert' : 'status'}
      data-testid={`toast-${it.tone}`}
      onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}
      className="mh-toast"
      style={{
        pointerEvents: 'auto', position: 'relative', overflow: 'hidden', display: 'flex', alignItems: 'flex-start', gap: 12,
        padding: '12px 14px', borderRadius: 14, background: c.card, border: `1px solid ${c.bd}`, borderInlineStart: `4px solid ${col}`,
        boxShadow: '0 14px 40px rgba(0,0,0,.35)', color: c.tx,
      }}>
      <div style={{ width: 34, height: 34, borderRadius: 10, background: soft[it.tone], display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={col} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d={ICON[it.tone]} /></svg>
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 800, color: col, lineHeight: 1.2 }}>
          {label[it.tone]}
          {it.count > 1 && <span style={{ padding: '1px 7px', borderRadius: 999, background: soft[it.tone], fontSize: 11 }}>×{it.count}</span>}
        </div>
        <div style={{ marginTop: 4, fontSize: 14, lineHeight: 1.65, color: c.tx, whiteSpace: 'pre-line', overflowWrap: 'anywhere', maxHeight: '40vh', overflowY: 'auto' }}>{it.msg}</div>
      </div>
      <button type="button" onClick={() => dismissToast(it.id)} aria-label={ar ? 'إغلاق' : 'Close'} data-testid="toast-close"
        style={{ width: 28, height: 28, borderRadius: 8, border: 0, background: 'transparent', color: c.mu, cursor: 'pointer', fontSize: 18, lineHeight: 1, flexShrink: 0 }}>×</button>
      <span key={it.stamp} aria-hidden="true" className="mh-toast-bar"
        style={{ position: 'absolute', insetInline: 0, bottom: 0, height: 3, background: col, opacity: .55, transformOrigin: 'right center', animationDuration: `${it.ms}ms`, animationPlayState: paused ? 'paused' : 'running' }} />
    </div>
  );
}

export function ToastHost() {
  const { theme } = useTheme();
  const [, force] = useState(0);
  const dark = theme !== 'light';

  useEffect(() => {
    hostMounted += 1;
    const f = () => force((n) => n + 1);
    subs.add(f);
    return () => { subs.delete(f); hostMounted -= 1; if (!hostMounted) items = []; };
  }, []);

  if (!items.length) return null;
  const rtl = typeof document !== 'undefined' ? document.documentElement.dir !== 'ltr' : true;

  return createPortal(
    <>
      <style>{`
        @keyframes mh-toast-in{from{opacity:0;transform:translateY(-10px) scale(.98)}to{opacity:1;transform:none}}
        @keyframes mh-toast-bar{from{transform:scaleX(1)}to{transform:scaleX(0)}}
        .mh-toast{animation:mh-toast-in .22s ease-out}
        .mh-toast-bar{animation-name:mh-toast-bar;animation-timing-function:linear;animation-fill-mode:forwards}
        @media (prefers-reduced-motion:reduce){.mh-toast{animation:none}.mh-toast-bar{animation:none;display:none}}
      `}</style>
      <div dir={rtl ? 'rtl' : 'ltr'} aria-live="polite" data-testid="toast-host"
        style={{ position: 'fixed', zIndex: 10001, top: 'calc(env(safe-area-inset-top, 0px) + 14px)', left: '50%', transform: 'translateX(-50%)',
          width: 'min(460px, calc(100vw - 24px))', display: 'flex', flexDirection: 'column', gap: 10, pointerEvents: 'none' }}>
        {items.map((it) => <Card key={it.id} it={it} dark={dark} />)}
      </div>
    </>,
    document.body,
  );
}
