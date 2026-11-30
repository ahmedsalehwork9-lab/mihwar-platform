// ProductFormParts.tsx — لبنات نموذج الصنف: بطاقة قسم وحقل بعنوان. ثنائية اللغة/RTL عبر الأصل.
import type { ReactNode, ElementType } from 'react';

export const INPUT_CLS = 'w-full bg-slate-800 border border-slate-700 rounded-xl px-3.5 py-2.5 text-white focus:border-emerald-500 focus:outline-none transition-colors text-sm';

export function FormSection({ icon: Icon, title, hint, children, cols = 2 }: { icon: ElementType; title: string; hint?: string; children: ReactNode; cols?: 1 | 2 }) {
  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-950/30 p-4 sm:p-5 space-y-4">
      <div className="flex items-center gap-2.5 flex-wrap">
        <span className="w-8 h-8 rounded-lg bg-blue-500/10 text-blue-400 flex items-center justify-center shrink-0"><Icon size={16} /></span>
        <h3 className="text-sm font-black text-white">{title}</h3>
        {hint && <span className="text-[11px] text-slate-500">{hint}</span>}
      </div>
      <div className={cols === 2 ? 'grid grid-cols-1 sm:grid-cols-2 gap-4' : 'space-y-3'}>{children}</div>
    </section>
  );
}

export function Field({ label, required, hint, hintTone, span2, children }: { label: string; required?: boolean; hint?: ReactNode; hintTone?: 'ok' | 'err' | 'mute'; span2?: boolean; children: ReactNode }) {
  const tone = hintTone === 'err' ? 'text-red-400' : hintTone === 'ok' ? 'text-emerald-400' : 'text-slate-500';
  return (
    <div className={span2 ? 'sm:col-span-2' : ''}>
      <label className="block text-xs font-bold text-slate-400 mb-1.5">{label}{required && <span className="text-red-400"> *</span>}</label>
      {children}
      {hint && <p className={`mt-1.5 text-[11px] ${tone}`}>{hint}</p>}
    </div>
  );
}
