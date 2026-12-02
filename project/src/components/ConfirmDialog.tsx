// ConfirmDialog.tsx — نافذة تأكيد موحّدة تحل محل window.confirm.
// الاستخدام (من أي مكان، حتى خارج React):
//   if (!(await confirmAsync("حذف هذه الفاتورة؟"))) return;
//   const r = await confirmChoice({ message, draftLabel: "حفظ كمسودة" });   // 'yes' | 'draft' | 'no'
// <ConfirmHost /> يُركَّب مرة واحدة (في Layout). بدونه يرجع النظام إلى window.confirm تلقائيًا.
// لوحة المفاتيح: Enter = تأكيد، Esc = رجوع، F8 = مسودة (إن وُجدت). ثنائية اللغة RTL/LTR، داكن/فاتح.

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLang } from '../context/LanguageContext';
import { useTheme } from '../context/ThemeContext';

export type ConfirmTone = 'danger' | 'warn' | 'primary';
export type ConfirmChoice = 'yes' | 'draft' | 'no';
export type ConfirmOptions = {
  title?: string;
  message?: string;
  tone?: ConfirmTone;
  confirmLabel?: string;
  cancelLabel?: string;
  draftLabel?: string;       // يظهر زر «حفظ كمسودة» فقط عند تمريره
  chips?: string[];          // شرائح تلخّص ما سيُفقد (مثلًا: «3 أصناف»)
  icon?: 'warn' | 'trash' | 'check' | 'save';
  input?: { placeholder?: string; initial?: string };   // يظهر حقل نص (يُستخدم عبر promptAsync)
};

type Pending = { opts: ConfirmOptions; resolve: (c: ConfirmChoice, text?: string) => void };

let hostMounted = 0;
let listener: ((p: Pending) => void) | null = null;
const backlog: Pending[] = [];

export function confirmChoice(opts: ConfirmOptions): Promise<ConfirmChoice> {
  if (!hostMounted || !listener) {
    // لا يوجد مضيف (شاشة قبل الدخول مثلًا): نرجع إلى مربع المتصفح
    const txt = [opts.title, opts.message].filter(Boolean).join('\n');
    return Promise.resolve(typeof window !== 'undefined' && window.confirm(txt) ? 'yes' : 'no');
  }
  return new Promise<ConfirmChoice>((resolve) => {
    const p: Pending = { opts, resolve: (c) => resolve(c) };
    if (listener) listener(p); else backlog.push(p);
  });
}

/** بديل window.prompt: يرجع النص المكتوب، أو null عند الإلغاء. */
export function promptAsync(opts: { title?: string; message?: string; placeholder?: string; initial?: string; confirmLabel?: string }): Promise<string | null> {
  if (!hostMounted || !listener) {
    const txt = [opts.title, opts.message].filter(Boolean).join('\n');
    return Promise.resolve(typeof window !== 'undefined' ? window.prompt(txt, opts.initial ?? '') : null);
  }
  return new Promise<string | null>((resolve) => {
    const p: Pending = {
      opts: { title: opts.title, message: opts.message, tone: 'primary', icon: 'save', confirmLabel: opts.confirmLabel, input: { placeholder: opts.placeholder, initial: opts.initial } },
      resolve: (c, text) => resolve(c === 'yes' ? (text ?? '') : null),
    };
    if (listener) listener(p); else backlog.push(p);
  });
}

// تفريق ذكي: نص قصير = عنوان؛ نص طويل/متعدد الأسطر = وصف تحت عنوان عام.
function split(message: string, tone: ConfirmTone, t: (en: string, ar: string) => string): { title: string; message?: string } {
  const m = message.trim();
  if (m.length <= 70 && !m.includes('\n')) return { title: m };
  return { title: tone === 'danger' ? t('Please confirm', 'تأكيد الإجراء') : t('Confirm', 'تأكيد'), message: m };
}

const DANGER_RE = /(delete|remove|discard|reject|revoke|clear|cancel|حذف|إزالة|إلغاء|رفض|تجاهل|مسح|يمسح|استبدال|replace|overwrit|يستبدل)/i;

export function confirmAsync(input: string | ConfirmOptions): Promise<boolean> {
  const o: ConfirmOptions = typeof input === 'string' ? { message: input } : input;
  return confirmChoice(o).then((c) => c === 'yes');
}

function labelFor(text: string, tone: ConfirmTone, t: (en: string, ar: string) => string): string {
  if (tone === 'primary') return t('Confirm', 'تأكيد');
  if (/delete|حذف/i.test(text)) return t('Delete', 'حذف');
  if (/remove|إزالة/i.test(text)) return t('Remove', 'إزالة');
  if (/reject|رفض/i.test(text)) return t('Reject', 'رفض');
  if (/discard|إلغاء|تجاهل|cancel/i.test(text)) return t('Yes, discard', 'نعم، تجاهل');
  return t('Yes, continue', 'نعم، متابعة');
}

const ICONS: Record<NonNullable<ConfirmOptions['icon']>, string> = {
  warn: 'M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z',
  trash: 'M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 11v6M14 11v6',
  check: 'M20 6 9 17l-5-5',
  save: 'M5 3h11l3 3v15H5zM8 3v5h7M8 21v-7h8v7',
};

export function ConfirmHost() {
  const { t, isRTL } = useLang();
  const { theme } = useTheme();
  const [cur, setCur] = useState<Pending | null>(null);
  const queue = useRef<Pending[]>([]);
  const box = useRef<HTMLDivElement>(null);
  const dark = theme !== 'light';

  useEffect(() => {
    hostMounted += 1;
    listener = (p) => { setCur((c) => { if (c) { queue.current.push(p); return c; } return p; }); };
    while (backlog.length) { const b = backlog.shift(); if (b) listener(b); }
    return () => { hostMounted -= 1; if (!hostMounted) listener = null; };
  }, []);

  const [text, setText] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  const done = (c: ConfirmChoice) => {
    const p = cur; if (!p) return;
    p.resolve(c, text);
    const next = queue.current.shift();
    setCur(next ?? null);
  };

  useEffect(() => {
    if (!cur) return;
    setText(cur.opts.input?.initial ?? '');
    if (cur.opts.input) window.setTimeout(() => inputRef.current?.focus(), 0); else box.current?.focus();
  }, [cur]);

  if (!cur) return null;
  const o = cur.opts;
  const raw = (o.title ?? '') + ' ' + (o.message ?? '');
  const tone: ConfirmTone = o.tone ?? (DANGER_RE.test(raw) ? 'danger' : 'primary');
  const sp = o.title ? { title: o.title, message: o.message } : split(o.message ?? '', tone, t);
  const confirmLabel = o.confirmLabel ?? labelFor(raw, tone, t);
  const cancelLabel = o.cancelLabel ?? t('Cancel', 'رجوع');
  const icon = o.icon ?? (tone === 'danger' ? (/delete|remove|حذف|إزالة/i.test(raw) ? 'trash' : 'warn') : tone === 'warn' ? 'warn' : 'check');

  const c = {
    card: dark ? '#0f1f44' : '#ffffff', bd: dark ? '#27407a' : '#d5ddef', tx: dark ? '#eef3ff' : '#0f1b3d', mu: dark ? '#a3b4d9' : '#566892',
    chip: dark ? '#162a58' : '#eef2fb', sec: dark ? '#1a2f62' : '#eef2fb', secbd: dark ? '#33509a' : '#c7d2ea', kbd: dark ? '#0a1737' : '#ffffff',
    dim: dark ? 'rgba(3,8,22,.66)' : 'rgba(20,32,70,.32)',
    danger: dark ? '#ef4444' : '#d92d20', amber: dark ? '#f5b942' : '#b7791f', primary: '#0a84ff',
  };
  const col = tone === 'danger' ? c.danger : tone === 'warn' ? c.amber : c.primary;
  const soft = tone === 'danger' ? (dark ? '#3a1620' : '#fdeceb') : tone === 'warn' ? (dark ? '#3a2d12' : '#fff4dc') : (dark ? '#0f2a5c' : '#e3f0ff');
  const mainBg = tone === 'warn' ? (dark ? '#d99a1d' : '#b7791f') : col;

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done('no'); }
    else if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)) { e.preventDefault(); e.stopPropagation(); done('yes'); }
    else if (e.key === 'F8' && o.draftLabel) { e.preventDefault(); e.stopPropagation(); done('draft'); }
  };

  const btn = (label: string, kind: 'main' | 'sec' | 'ghost', hint: string, on: () => void, testid: string) => (
    <button type="button" onClick={on} data-testid={testid}
      style={{
        display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 46, padding: '0 16px', borderRadius: 12, fontSize: 14, fontWeight: 800, cursor: 'pointer', fontFamily: 'inherit',
        ...(kind === 'main' ? { background: mainBg, color: '#fff', border: '0' } : kind === 'sec' ? { background: c.sec, color: c.tx, border: `1px solid ${c.secbd}` } : { background: 'transparent', color: c.mu, border: '1px solid transparent' }),
      }}>
      {label}
      {hint && <span style={{ fontSize: 11, padding: '2px 6px', borderRadius: 5, background: c.kbd, color: c.mu, border: `1px solid ${c.bd}`, direction: 'ltr', fontWeight: 700 }}>{hint}</span>}
    </button>
  );

  return createPortal(
    <div onClick={() => done('no')} style={{ position: 'fixed', inset: 0, zIndex: 10000, background: c.dim, backdropFilter: 'blur(3px)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }} dir={isRTL ? 'rtl' : 'ltr'}>
      <div ref={box} tabIndex={-1} role="alertdialog" aria-modal="true" aria-labelledby="cfm-title" aria-describedby={sp.message ? 'cfm-desc' : undefined} data-testid="confirm-dialog"
        onClick={(e) => e.stopPropagation()} onKeyDown={onKey}
        style={{ width: 'min(440px, 100%)', boxSizing: 'border-box', padding: 26, borderRadius: 20, background: c.card, border: `1px solid ${c.bd}`, boxShadow: '0 24px 60px rgba(0,0,0,.45)', color: c.tx, display: 'flex', flexDirection: 'column', gap: 16, outline: 'none' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <div style={{ width: 48, height: 48, borderRadius: 14, background: soft, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={col} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={ICONS[icon]} /></svg>
          </div>
          <div id="cfm-title" style={{ fontSize: 19, fontWeight: 900, lineHeight: 1.35 }}>{sp.title}</div>
        </div>
        {sp.message && <div id="cfm-desc" style={{ fontSize: 14, lineHeight: 1.7, color: c.mu, whiteSpace: 'pre-line' }}>{sp.message}</div>}
        {o.input && (
          <input ref={inputRef} value={text} onChange={(e) => setText(e.target.value)} placeholder={o.input.placeholder} data-testid="confirm-input"
            style={{ width: '100%', boxSizing: 'border-box', minHeight: 46, padding: '0 14px', borderRadius: 12, fontSize: 15, fontFamily: 'inherit', background: c.kbd, color: c.tx, border: `1px solid ${c.secbd}`, outline: 'none' }} />
        )}
        {o.chips && o.chips.length > 0 && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {o.chips.map((x, i) => <span key={i} style={{ padding: '5px 10px', borderRadius: 999, background: c.chip, color: c.tx, fontSize: 12, fontWeight: 700 }}>{x}</span>)}
          </div>
        )}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 4 }}>
          {btn(confirmLabel, 'main', 'Enter', () => done('yes'), 'confirm-yes')}
          {o.draftLabel && btn(o.draftLabel, 'sec', 'F8', () => done('draft'), 'confirm-draft')}
          {btn(cancelLabel, o.draftLabel ? 'ghost' : 'sec', 'Esc', () => done('no'), 'confirm-no')}
        </div>
      </div>
    </div>,
    document.body,
  );
}
