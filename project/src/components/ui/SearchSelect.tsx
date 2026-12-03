// =============================================================
// src/components/ui/SearchSelect.tsx
// قائمة اختيار بالبحث السريع (بديل <select>) للموردين والعملاء والخزن والحسابات.
// - بحث ذكي عربي/إنجليزي (همزات/تاء مربوطة/أرقام هندية، كلمات بأي ترتيب) على الاسم والكود والهاتف…
// - لوحة مفاتيح: كتابة مباشرة تفتح البحث، ↑↓ تنقّل، Enter اختيار، Esc إغلاق.
// - عربي/إنجليزي، RTL/LTR، فاتح/داكن (بنفس أصناف الحقول فتعمل أغطية الثيم).
// - القيمة والعقد: value/onChange بنفس نوع <select> (رقم أو نص أو "" للفراغ).
// Searchable select — drop-in replacement for <select> with smart bilingual search.
// =============================================================
import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent as RKey } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Plus, Search } from "lucide-react";
import { useLang } from "../../context/LanguageContext";
import { filterOptions, firstEnabled, stepIndex, type SelOption } from "./searchSelectLogic";

export type { SelOption } from "./searchSelectLogic";
export type SearchSelectHandle = { focus: () => void; open: () => void };

type Props<V extends string | number> = {
  value: V | "";
  onChange: (v: V | "") => void;
  options: SelOption<V>[];
  /** نص الخيار الفارغ (مثل «— اختر مورّدًا —»). يظهر كأول عنصر ويُرجع "" عند اختياره. بدونه لا يمكن مسح الاختيار. */
  emptyLabel?: string;
  /** صنف الحقل المغلق (مرّر نفس صنف <select> في الصفحة لتتطابق الأبعاد). */
  className?: string;
  disabled?: boolean;
  invalid?: boolean;
  testId?: string;
  ariaLabel?: string;
  /** صف إجراء أسفل القائمة (مثل «+ إنشاء مورد جديد») */
  action?: { label: string; onClick: () => void };
  searchPlaceholder?: string;
  /** يُستدعى عند فتح/إغلاق القائمة (مثلًا لإعادة التركيز) */
  onOpenChange?: (open: boolean) => void;
};

const BASE = "w-full flex items-center justify-between gap-2 text-start bg-slate-900 border border-slate-700 rounded-xl text-white px-3 py-2 text-sm focus:outline-none focus:border-blue-500";

function SearchSelectInner<V extends string | number>(p: Props<V>, ref: React.ForwardedRef<SearchSelectHandle>) {
  const { t, isRTL } = useLang();
  const [open, setOpenState] = useState(false);
  const [q, setQ] = useState("");
  const [hi, setHi] = useState(0);
  const btn = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const inp = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<CSSProperties>({});
  const openRef = useRef(false); openRef.current = open;
  const qRef = useRef(""); qRef.current = q;

  const setOpen = useCallback((o: boolean) => { setOpenState(o); p.onOpenChange?.(o); if (!o) setQ(""); }, [p]);
  useImperativeHandle(ref, () => ({ focus: () => btn.current?.focus(), open: () => setOpen(true) }), [setOpen]);

  // العناصر المعروضة: الخيار الفارغ + المصفّاة
  const all = useMemo<SelOption<V | "">[]>(() => (p.emptyLabel != null ? [{ value: "" as V | "", label: p.emptyLabel }, ...p.options] : p.options), [p.options, p.emptyLabel]);
  const shown = useMemo(() => {
    if (!q.trim()) return all;
    const f = filterOptions(all.filter((o) => o.value !== "") as SelOption<V>[], q);
    return f as SelOption<V | "">[];
  }, [all, q]);
  const selected = all.find((o) => o.value === p.value && o.value !== "");

  // تموضع القائمة أسفل/أعلى الحقل بحسب المساحة (بوابة فوق كل شيء)
  const place = useCallback(() => {
    const r = btn.current?.getBoundingClientRect(); if (!r) return;
    const below = window.innerHeight - r.bottom; const h = Math.min(320, Math.max(160, below - 12));
    const up = below < 200 && r.top > below;
    setPos({ position: "fixed", left: r.left, width: Math.max(r.width, 240), zIndex: 10000, ...(up ? { bottom: window.innerHeight - r.top + 4, maxHeight: Math.min(320, r.top - 12) } : { top: r.bottom + 4, maxHeight: h }) });
  }, []);
  useLayoutEffect(() => { if (open) place(); }, [open, place, q]);
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => { const n = e.target as Node; if (!box.current?.contains(n) && !btn.current?.contains(n)) setOpen(false); };
    const onMove = () => place();
    document.addEventListener("mousedown", onDoc); window.addEventListener("resize", onMove); window.addEventListener("scroll", onMove, true);
    return () => { document.removeEventListener("mousedown", onDoc); window.removeEventListener("resize", onMove); window.removeEventListener("scroll", onMove, true); };
  }, [open, place, setOpen]);
  useEffect(() => { if (open) { const cur = shown.findIndex((o) => o.value === p.value); setHi(cur >= 0 && !q ? cur : Math.max(0, firstEnabled(shown))); setTimeout(() => { const el = inp.current; if (el) { el.focus(); const n = el.value.length; el.setSelectionRange(n, n); } }, 0); } /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [open]);
  useEffect(() => { if (open) setHi(Math.max(0, firstEnabled(shown))); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [q]);
  useEffect(() => { listRef.current?.querySelector<HTMLElement>(`[data-i="${hi}"]`)?.scrollIntoView({ block: "nearest" }); }, [hi, open]);

  const pick = (o: SelOption<V | "">) => { if (o.disabled) return; p.onChange(o.value); setOpen(false); btn.current?.focus(); };
  const onKey = (e: RKey) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setHi((h) => { const n = stepIndex(shown, h, 1); return n < 0 ? h : n; }); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setHi((h) => { const n = stepIndex(shown, h, -1); return n < 0 ? h : n; }); }
    else if (e.key === "Enter") { e.preventDefault(); const o = shown[hi]; if (o) pick(o); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setOpen(false); btn.current?.focus(); }
    else if (e.key === "Tab") setOpen(false);
  };
  // كتابة حرف والحقل مُركَّز تفتح البحث وتبدأ به
  const onBtnKey = (e: RKey) => {
    if (p.disabled) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); setOpen(true); }
    else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && e.key !== " ") {
      // الأحرف السريعة قد تصل قبل انتقال التركيز لحقل البحث: نجمعها بدل أن نفقدها
      e.preventDefault(); const next = (openRef.current ? qRef.current : "") + e.key; qRef.current = next; setQ(next);
      if (!openRef.current) { openRef.current = true; setOpenState(true); p.onOpenChange?.(true); }
    }
  };

  let lastGroup: string | undefined;
  return (
    <>
      <button ref={btn} type="button" disabled={p.disabled} onClick={() => (open ? setOpen(false) : setOpen(true))} onKeyDown={onBtnKey}
        className={`${p.className ?? BASE} flex items-center justify-between gap-2 text-start ${p.invalid ? "!border-amber-500/60" : ""} ${p.disabled ? "opacity-60 cursor-not-allowed" : ""}`}
        role="combobox" aria-expanded={open} aria-haspopup="listbox" aria-label={p.ariaLabel} data-testid={p.testId}>
        <span className={`truncate ${selected ? "" : "text-slate-500"}`}>{selected ? selected.label : (p.emptyLabel ?? t("Select…", "اختر…"))}</span>
        <ChevronDown size={14} className="shrink-0 text-slate-400" />
      </button>
      {open && createPortal(
        <div ref={box} style={pos} dir={isRTL ? "rtl" : "ltr"} className="flex flex-col bg-slate-900 border border-slate-700 rounded-xl shadow-2xl overflow-hidden" data-testid={p.testId ? `${p.testId}-pop` : undefined}>
          <div className="relative p-2 border-b border-slate-800">
            <Search size={14} className="absolute top-1/2 -translate-y-1/2 start-4 text-slate-500 pointer-events-none" />
            <input ref={inp} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onKey} placeholder={p.searchPlaceholder ?? t("Type to search…", "اكتب للبحث…")}
              className="w-full ps-8 pe-2 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-white text-sm placeholder:text-slate-500 focus:outline-none focus:border-blue-500" role="searchbox" aria-controls="ss-list" data-testid={p.testId ? `${p.testId}-q` : undefined} />
          </div>
          <div ref={listRef} id="ss-list" role="listbox" className="overflow-y-auto overscroll-contain py-1">
            {shown.length === 0 && <div className="px-3 py-3 text-xs text-slate-400">{t("No matches", "لا توجد نتائج")}</div>}
            {shown.map((o, i) => {
              const g = !q.trim() && o.group !== lastGroup ? o.group : undefined; if (!q.trim()) lastGroup = o.group;
              return (
                <div key={`${o.value}-${i}`}>
                  {g && <div className="px-3 pt-2 pb-1 text-[10px] font-bold text-slate-500 uppercase tracking-wide">{g}</div>}
                  <div data-i={i} role="option" aria-selected={o.value === p.value} aria-disabled={o.disabled} onMouseEnter={() => setHi(i)} onMouseDown={(e) => { e.preventDefault(); pick(o); }}
                    className={`flex items-center justify-between gap-2 px-3 py-1.5 text-sm cursor-pointer ${o.disabled ? "opacity-40 cursor-not-allowed" : ""} ${i === hi ? "bg-slate-800" : ""} ${o.value === "" ? "text-slate-400" : "text-white"}`}>
                    <span className="truncate">{o.label}</span>
                    <span className="flex items-center gap-2 shrink-0">{o.hint && <span className="text-[11px] text-slate-400 [direction:ltr]">{o.hint}</span>}{o.value === p.value && o.value !== "" && <Check size={13} className="text-emerald-400" />}</span>
                  </div>
                </div>);
            })}
          </div>
          {p.action && <button type="button" onMouseDown={(e) => { e.preventDefault(); setOpen(false); p.action!.onClick(); }} className="flex items-center gap-2 px-3 py-2 text-sm font-bold text-emerald-300 border-t border-slate-800 hover:bg-slate-800 text-start"><Plus size={14} />{p.action.label}</button>}
        </div>, document.body)}
    </>
  );
}

/** forwardRef مع الحفاظ على النوع العام. */
export const SearchSelect = forwardRef(SearchSelectInner) as <V extends string | number>(p: Props<V> & { ref?: React.Ref<SearchSelectHandle> }) => ReturnType<typeof SearchSelectInner>;
export default SearchSelect;
