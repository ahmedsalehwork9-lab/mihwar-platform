// =============================================================
// CostMarginMenu.tsx — زر «التكلفة والهامش» + قائمة الأعمدة والهامش الموحّد (فاتورة المبيعات وعرض السعر).
// لا يُعرض إلا لمن يملك صلاحية العرض (يتحكم المستدعي بذلك).
// =============================================================
import { useState } from "react";
import { ChevronDown, TrendingUp } from "lucide-react";
import { useLang } from "../../../context/LanguageContext";
import type { CostCols } from "../costColumns";

type Props = {
  marginOn: boolean; showMargin: boolean; setShowMargin: (v: boolean) => void;
  cols: CostCols; setCols: (c: CostCols) => void;
  canSetMargin: boolean; hasLines: boolean; onBulk: (pct: number) => void;
};
const kbd = "px-1.5 py-0.5 rounded bg-slate-800 border border-slate-600 text-[10px]";

export default function CostMarginMenu(P: Props) {
  const { t } = useLang();
  const [open, setOpen] = useState(false); const [bulk, setBulk] = useState("");
  const bulkOk = bulk !== "" && Number.isFinite(Number(bulk)) && Number(bulk) < 100;
  return (
    <div className="relative">
      <button type="button" onClick={() => setOpen((v) => !v)} data-testid="cols-toggle" className={`px-3 py-2 rounded-lg text-sm border flex items-center gap-1 ${P.marginOn ? "bg-sky-600/20 border-sky-500 text-sky-200" : "bg-slate-800 border-slate-700 text-slate-300"}`}><TrendingUp size={15} />{t("Cost & margin", "التكلفة والهامش")}<ChevronDown size={13} /></button>
      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <div className="absolute z-40 mt-1 end-0 w-64 rounded-xl border border-slate-700 bg-slate-900 p-3 shadow-xl space-y-2 text-sm text-slate-100" data-testid="cols-menu">
            <label className="flex items-center gap-2 font-semibold"><input type="checkbox" checked={P.showMargin} onChange={(e) => P.setShowMargin(e.target.checked)} />{t("Show cost & margin", "إظهار التكلفة والهامش")} <span className={kbd}>F4</span></label>
            <div className="border-t border-slate-800 pt-2 space-y-1.5">
              {([["cost", t("Unit cost", "تكلفة الوحدة")], ["profit", t("Profit", "الربح")], ["margin", t("Margin %", "الهامش %")]] as [keyof CostCols, string][]).map(([k, lbl]) => (
                <label key={k} className="flex items-center gap-2 text-slate-300"><input type="checkbox" checked={P.cols[k]} onChange={(e) => P.setCols({ ...P.cols, [k]: e.target.checked })} />{lbl}</label>
              ))}
            </div>
            {P.canSetMargin && (
              <div className="border-t border-slate-800 pt-2 space-y-1.5">
                <div className="text-xs text-slate-400">{t("Apply one margin % to all items", "تطبيق هامش موحّد على كل الأصناف")}</div>
                <div className="flex gap-2">
                  <input type="number" step="0.1" max={99.9} dir="ltr" value={bulk} onChange={(e) => setBulk(e.target.value)} placeholder="%" data-testid="bulk-margin" className="w-20 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-center text-sm text-white outline-none focus:border-blue-500" />
                  <button type="button" disabled={!P.hasLines || !bulkOk} onClick={() => { P.onBulk(Number(bulk)); P.setShowMargin(true); setOpen(false); }} data-testid="bulk-apply" className="flex-1 px-3 py-1.5 rounded-lg bg-sky-600 text-white text-xs font-semibold disabled:opacity-40">{t("Apply", "تطبيق")}</button>
                </div>
                <div className="text-[11px] text-slate-500">{t("Overwrites unit prices of all lines (cost known).", "يستبدل سعر الوحدة لكل الأسطر ذات التكلفة المعروفة.")}</div>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
