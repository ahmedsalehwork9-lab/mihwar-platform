// =============================================================
// LineMenu.tsx — زر ثلاث نقاط (⋮) لسطر الفاتورة: قائمة خيارات تفتح الدرج الجانبي دون مغادرة الفاتورة.
// القائمة تُرسم في body بموضع ثابت لئلا يقصّها تمرير الجدول، وتنقلب للأعلى قرب أسفل الشاشة.
// تُغلق بالنقر خارجها أو Esc أو التمرير؛ تدعم الأسهم والـEnter.
// =============================================================
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { MoreVertical } from "lucide-react";
import { useLang } from "../../../context/LanguageContext";
import type { InsightTab } from "./insightsLogic";

export type MenuOption = { tab: InsightTab; label: string; icon: React.ReactNode };
const W = 200; const ROW = 36;

export default function LineMenu({ options, onPick }: { options: MenuOption[]; onPick: (tab: InsightTab) => void }) {
  const { t } = useLang();
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null); const [hi, setHi] = useState(0);
  const btn = useRef<HTMLButtonElement>(null); const menu = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setPos(null), []);
  const openMenu = (): void => {
    const r = btn.current?.getBoundingClientRect(); if (!r) return;
    const h = options.length * ROW + 8; const below = r.bottom + 4; const top = below + h > window.innerHeight - 8 ? Math.max(8, r.top - 4 - h) : below;
    setPos({ top, left: Math.min(Math.max(8, r.right - W), window.innerWidth - W - 8) }); setHi(0);
  };
  useEffect(() => {
    if (!pos) return;
    const down = (e: MouseEvent): void => { const n = e.target as Node; if (!menu.current?.contains(n) && !btn.current?.contains(n)) close(); };
    const key = (e: KeyboardEvent): void => {
      if (e.key === "Escape") { close(); btn.current?.focus(); }
      else if (e.key === "ArrowDown") { e.preventDefault(); setHi((h) => (h + 1) % options.length); }
      else if (e.key === "ArrowUp") { e.preventDefault(); setHi((h) => (h - 1 + options.length) % options.length); }
      else if (e.key === "Enter") { e.preventDefault(); const o = options[hi]; if (o) { close(); onPick(o.tab); } }
    };
    document.addEventListener("mousedown", down); document.addEventListener("keydown", key); window.addEventListener("resize", close); window.addEventListener("scroll", close, true);
    return () => { document.removeEventListener("mousedown", down); document.removeEventListener("keydown", key); window.removeEventListener("resize", close); window.removeEventListener("scroll", close, true); };
  }, [pos, options, hi, close, onPick]);
  if (!options.length) return null;
  return (
    <>
      <button ref={btn} type="button" className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-700/60" aria-haspopup="menu" aria-expanded={!!pos} aria-label={t("Item options", "خيارات الصنف")} data-testid="line-menu" onClick={() => (pos ? close() : openMenu())}>
        <MoreVertical size={16} />
      </button>
      {pos && createPortal(
        <div ref={menu} role="menu" style={{ position: "fixed", top: pos.top, left: pos.left, width: W }} className="z-[60] rounded-xl border border-slate-700 bg-slate-900 shadow-xl p-1" data-testid="line-menu-list">
          {options.map((o, i) => (
            <button key={o.tab} type="button" role="menuitem" data-testid={`line-menu-${o.tab}`} onMouseEnter={() => setHi(i)} onClick={() => { close(); onPick(o.tab); }} style={{ height: ROW }}
              className={`w-full flex items-center gap-2 px-3 rounded-lg text-xs font-bold text-start ${i === hi ? "bg-blue-500/15 text-blue-300" : "text-slate-200 hover:bg-slate-800"}`}>
              <span className="shrink-0 text-slate-400">{o.icon}</span><span className="flex-1">{o.label}</span>
            </button>
          ))}
        </div>, document.body)}
    </>
  );
}
