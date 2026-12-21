// src/pages/sales/endCustomers/EndVehiclePicker.tsx — اختيار سيارة عميل المركز داخل فاتورة المبيعات (اختياري)
import { useEffect, useMemo, useState } from "react";
import SearchSelect from "../../../components/ui/SearchSelect";
import { useLang } from "../../../context/LanguageContext";
import * as API from "./endCustomerApi";
import { EMPTY_VEHICLE, validateVehicles, vehicleLabel, type EndVehicle } from "./endCustomerLogic";

type Props = { orgId: number; endCustomerId: number; value: number | ""; onChange: (id: number | "") => void; disabled?: boolean; inputCls: string; labelCls: string };

export default function EndVehiclePicker({ orgId, endCustomerId, value, onChange, disabled, inputCls, labelCls }: Props) {
  const { t } = useLang();
  const [list, setList] = useState<EndVehicle[]>([]);
  const [off, setOff] = useState(false);
  const [adding, setAdding] = useState(false);
  const [plate, setPlate] = useState(""); const [model, setModel] = useState("");
  const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true; setList([]); setOff(false); setAdding(false);
    void API.listVehicles(orgId, endCustomerId).then((r) => { if (!alive) return; if (r.ok) setList(r.data.filter((v) => v.is_active)); else setOff(true); });
    return () => { alive = false; };
  }, [orgId, endCustomerId]);

  const options = useMemo(() => list.map((v) => ({ value: v.id, label: vehicleLabel(v) })), [list]);
  if (off) return null; // جدول السيارات غير مُركَّب: لا نعرض الحقل
  const create = async () => {
    const d = { ...EMPTY_VEHICLE, plate, model };
    const res = validateVehicles([...list.map((v) => ({ id: v.id, plate: v.plate ?? "", model: v.model ?? "", notes: "", active: true })), d]);
    const bad = res[res.length - 1];
    if (bad) { setErr(t(bad.en, bad.ar)); return; }
    setBusy(true); const r = await API.createVehicle(orgId, endCustomerId, d); setBusy(false);
    if (!r.ok) { setErr(r.error); return; }
    setList((l) => [...l, r.data]); onChange(r.data.id); setAdding(false); setPlate(""); setModel(""); setErr(null);
  };
  return (
    <div className="md:col-span-2" data-testid="end-vehicle-picker">
      <div className="flex items-center justify-between">
        <label className={labelCls}>{t("Vehicle (optional)", "السيارة (اختياري)")}</label>
        <button type="button" disabled={disabled} onClick={() => setAdding((a) => !a)} className="text-[11px] text-blue-400 hover:text-blue-300 font-bold mb-1 disabled:opacity-50">+ {t("New", "جديدة")}</button>
      </div>
      <SearchSelect<number> disabled={disabled} value={value} onChange={(v) => onChange(v === "" ? "" : Number(v))} className={`${inputCls} flex items-center justify-between gap-2 text-start`} emptyLabel={list.length ? t("— None —", "— بدون —") : t("— No vehicles yet —", "— لا سيارات بعد —")} testId="end-vehicle-select" options={options} />
      {adding && (
        <div className="mt-2 flex gap-2 flex-wrap items-start">
          <input className={`${inputCls} w-40`} placeholder={t("Plate", "اللوحة")} value={plate} onChange={(e) => setPlate(e.target.value)} />
          <input className={`${inputCls} flex-1 min-w-[140px]`} placeholder={t("Model / type", "الطراز / النوع")} value={model} onChange={(e) => setModel(e.target.value)} />
          <button type="button" disabled={busy} onClick={() => void create()} className="h-9 px-4 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-sm font-bold">{t("Add", "إضافة")}</button>
          {err && <div role="alert" className="w-full text-xs text-red-400">{err}</div>}
        </div>)}
    </div>
  );
}
