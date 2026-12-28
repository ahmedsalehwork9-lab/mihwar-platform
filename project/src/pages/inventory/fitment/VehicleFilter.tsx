// =============================================================
// VehicleFilter.tsx — فلتر المركبة (ماركة ← طراز ← سنة) فوق بحث الأصناف في عروض الأسعار وفاتورة المبيعات.
// يظهر فقط لشركة فُعّل لها «نشاط قطع الغيار». يقرأ التوافق مرة واحدة؛ لا يكتب شيئًا ولا يمس الترحيل أو التكلفة.
// =============================================================
import { useEffect, useMemo, useState } from "react";
import { Car, X } from "lucide-react";
import { useLang } from "../../../context/LanguageContext";
import { useOrgConfig } from "../../../context/OrgConfigContext";
import SearchSelect from "../../../components/ui/SearchSelect";
import * as DB from "../../lib/accountingDb";
import { featureOn } from "../../lib/orgFeatures";
import { fetchFitment } from "./fitmentApi";
import { makesOf, modelsOf, yearsOf, type FitRow } from "./fitmentLogic";
import { EMPTY_V, reconcile, vActive, vehicleCodes, type VCodes, type VState } from "./vehicleFilterLogic";

export type VehicleFilterApi = { enabled: boolean; rows: FitRow[]; state: VState; setState: (s: VState) => void; active: boolean; codes: VCodes | null; sig: string };

/** حالة الفلتر + بيانات التوافق. الفلتر معطّل (enabled=false) إن لم تُفعَّل الميزة للشركة أو لم يوجد توافق. */
export function useVehicleFilter(branchId: number | null): VehicleFilterApi {
  const { cfg, loading } = useOrgConfig(); const on = !loading && featureOn(cfg.features, "vehicle_fitment");
  const [rows, setRows] = useState<FitRow[]>([]); const [state, setState] = useState<VState>(EMPTY_V);
  useEffect(() => {
    let alive = true; setRows([]); setState(EMPTY_V);
    if (!on || branchId == null) return () => { alive = false; };
    void (async () => { const org = await DB.getOrgForBranch(branchId); if (!org || !alive) return; const r = await fetchFitment(org.id); if (alive && !r.error) setRows(r.rows); })();
    return () => { alive = false; };
  }, [on, branchId]);
  const enabled = on && rows.length > 0; const active = enabled && vActive(state);
  const codes = useMemo(() => (active ? vehicleCodes(rows, state) : null), [active, rows, state]);
  const sig = active ? `${state.make}|${state.model}|${state.year}|${rows.length}` : "";
  return { enabled, rows, state, setState, active, codes, sig };
}

export function VehicleFilterBar({ vf, selectClass, className = "" }: { vf: VehicleFilterApi; selectClass: string; className?: string }) {
  const { t } = useLang();
  const makes = useMemo(() => makesOf(vf.rows), [vf.rows]); const models = useMemo(() => modelsOf(vf.rows, vf.state.make), [vf.rows, vf.state.make]);
  const years = useMemo(() => yearsOf(vf.rows, vf.state.make, vf.state.model), [vf.rows, vf.state.make, vf.state.model]);
  if (!vf.enabled) return null;
  const set = (p: Partial<VState>): void => vf.setState(reconcile(vf.rows, { ...vf.state, ...p }, makes, p.make !== undefined ? modelsOf(vf.rows, p.make) : models, p.make !== undefined || p.model !== undefined ? yearsOf(vf.rows, p.make ?? vf.state.make, p.model ?? vf.state.model) : years));
  return (
    <div className={`flex flex-wrap items-center gap-2 ${className}`} data-testid="vehicle-filter">
      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-400"><Car size={14} />{t("Vehicle", "المركبة")}</span>
      <div className="w-36"><SearchSelect<string> value={vf.state.make} onChange={(v) => set({ make: String(v) })} className={selectClass} emptyLabel={t("Make", "الماركة")} options={makes.map((m) => ({ value: m, label: m }))} testId="vf-make" /></div>
      <div className="w-36"><SearchSelect<string> value={vf.state.model} onChange={(v) => set({ model: String(v) })} className={selectClass} emptyLabel={t("Model", "الطراز")} options={models.map((m) => ({ value: m, label: m }))} testId="vf-model" /></div>
      <div className="w-28"><SearchSelect<string> value={vf.state.year} onChange={(v) => set({ year: String(v) })} className={selectClass} emptyLabel={t("Year", "السنة")} options={years.map((y) => ({ value: String(y), label: String(y) }))} testId="vf-year" /></div>
      {vf.active && <>
        <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[11px] font-bold text-emerald-300 tabular-nums" dir="ltr" data-testid="vf-count">{vf.codes?.list.length ?? 0}</span>
        <button type="button" onClick={() => vf.setState(EMPTY_V)} className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] font-bold text-slate-200 hover:bg-slate-700" data-testid="vf-clear"><X size={12} />{t("Clear", "مسح")}</button>
      </>}
    </div>
  );
}
