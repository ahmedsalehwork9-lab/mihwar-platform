// src/components/ui/ActionMenu.tsx
// زر ثلاث نقاط (⋮) يفتح قائمة إجراءات مجمّعة بعناوين. تُرسم في body بموضع ثابت لئلا يقصّها حاوٍ، وتنقلب للأعلى قرب أسفل الشاشة.
// تُغلق بالنقر خارجها أو Esc أو التمرير؛ تدعم الأسهم والـEnter. تعمل بالعربية والإنجليزية (RTL/LTR).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { MoreVertical } from "lucide-react";
import { useLang } from "../../context/LanguageContext";
import { flatItems, menuTop, stepEnabled, visibleGroups, type ActionGroup, type ActionItem } from "./actionMenuLogic";

export type { ActionGroup, ActionItem };
const W = 236; const ROW = 36; const TITLE = 26;

export default function ActionMenu({ groups, label, testId = "action-menu", className = "" }: { groups: readonly ActionGroup[]; label?: string; testId?: string; className?: string }) {
  const { t, isRTL } = useLang() as unknown as { t: (en: string, ar: string) => string; isRTL: boolean };
  const vis = useMemo(() => visibleGroups(groups), [groups]);
  const flat = useMemo(() => flatItems(vis), [vis]);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null); const [hi, setHi] = useState(0);
  const btn = useRef<HTMLButtonElement>(null); const menu = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setPos(null), []);
  const pick = useCallback((it: ActionItem) => { if (it.disabled) return; setPos(null); it.onSelect(); }, []);
  const toggle = (): void => {
    if (pos) { close(); return; }
    const r = btn.current?.getBoundingClientRect(); if (!r) return;
    const h = flat.length * ROW + vis.length * TITLE + 12;
    const left = isRTL ? Math.max(8, Math.min(r.left, window.innerWidth - W - 8)) : Math.max(8, Math.min(r.right - W, window.innerWidth - W - 8));
    setPos({ top: menuTop(r.top, r.bottom, h, window.innerHeight), left }); setHi(Math.max(0, flat.findIndex((x) => !x.disabled)));
  };
  useEffect(() => {
    if (!pos) return;
    const down = (e: MouseEvent): void => { const n = e.target as Node; if (!menu.current?.contains(n) && !btn.current?.contains(n)) close(); };
    const key = (e: KeyboardEvent): void => {
      if (e.key === "Escape") { close(); btn.current?.focus(); }
      else if (e.key === "ArrowDown") { e.preventDefault(); setHi((h) => stepEnabled(flat, h, 1)); }
      else if (e.key === "ArrowUp") { e.preventDefault(); setHi((h) => stepEnabled(flat, h, -1)); }
      else if (e.key === "Enter") { e.preventDefault(); const it = flat[hi]; if (it) pick(it); }
    };
    document.addEventListener("mousedown", down); document.addEventListener("keydown", key); window.addEventListener("resize", close); window.addEventListener("scroll", close, true);
    return () => { document.removeEventListener("mousedown", down); document.removeEventListener("keydown", key); window.removeEventListener("resize", close); window.removeEventListener("scroll", close, true); };
  }, [pos, flat, hi, close, pick]);
  if (!flat.length) return null;
  let idx = -1;
  return (
    <>
      <button ref={btn} type="button" onClick={toggle} aria-haspopup="menu" aria-expanded={!!pos} aria-label={label ?? t("More actions", "المزيد من الإجراءات")} title={label ?? t("More actions", "المزيد من الإجراءات")} data-testid={testId}
        className={`flex items-center justify-center rounded-xl border border-slate-700 bg-slate-900 text-slate-300 hover:text-white hover:bg-slate-800 active:scale-95 transition-all ${className}`}>
        <MoreVertical size={18} />
      </button>
      {pos && createPortal(
        <div ref={menu} role="menu" dir={isRTL ? "rtl" : "ltr"} style={{ position: "fixed", top: pos.top, left: pos.left, width: W }} className="z-[60] rounded-xl border border-slate-700 bg-slate-900 shadow-xl p-1 max-h-[80vh] overflow-y-auto" data-testid={`${testId}-list`}>
          {vis.map((g, gi) => (
            <div key={g.id} role="group" aria-label={g.title}>
              {gi > 0 && <div className="h-px bg-slate-800 my-1" />}
              <div className="px-3 text-[10px] font-bold text-slate-500 uppercase tracking-widest flex items-center" style={{ height: TITLE }}>{g.title}</div>
              {g.items.map((it) => {
                idx += 1; const mine = idx;
                const tone = it.tone === "amber" ? "text-amber-400" : it.tone === "danger" ? "text-red-400" : "text-slate-200";
                return (
                  <button key={it.id} type="button" role="menuitem" data-testid={`${testId}-${it.id}`} onMouseEnter={() => { if (!it.disabled) setHi(mine); }} onClick={() => pick(it)} disabled={it.disabled} aria-disabled={it.disabled} style={{ height: ROW }}
                    className={`w-full flex items-center gap-2 px-3 rounded-lg text-xs font-bold text-start disabled:opacity-40 disabled:cursor-not-allowed ${mine === hi && !it.disabled ? "bg-blue-500/15 text-blue-300" : `${tone} ${it.disabled ? "" : "hover:bg-slate-800"}`}`}>
                    <span className="shrink-0 text-slate-400">{it.icon as React.ReactNode}</span><span className="flex-1 truncate">{it.label}</span>
                  </button>
                );
              })}
            </div>
          ))}
        </div>, document.body)}
    </>
  );
}
