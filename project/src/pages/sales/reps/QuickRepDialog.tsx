// =============================================================
// QuickRepDialog.tsx — إضافة مندوب جديد سريعًا (من الفاتورة أو صفحة الأهداف).
// =============================================================
import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { notify } from "../../../components/Toaster";
import { useLang } from "../../../context/LanguageContext";
import { saveRep } from "./repsApi";
import { REP_ERR_TXT, validateRep } from "./repsLogic";

type Props = { orgId: number; branchId: number | null; onClose: () => void; onCreated: (name: string, commissionPct: number) => void };
const INPUT = "w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100";
const LABEL = "block text-[11px] font-bold text-slate-400 mb-1";

export default function QuickRepDialog({ orgId, branchId, onClose, onCreated }: Props): JSX.Element {
  const { t, lang } = useLang(); const l2 = lang === "en" ? "en" : "ar";
  const [name, setName] = useState(""); const [phone, setPhone] = useState(""); const [pct, setPct] = useState(""); const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { ref.current?.focus(); const h = (e: KeyboardEvent): void => { if (e.key === "Escape") onClose(); }; window.addEventListener("keydown", h); return () => window.removeEventListener("keydown", h); }, [onClose]);

  const save = async (): Promise<void> => {
    const e = validateRep({ name, commissionPct: pct }); if (e) { notify(REP_ERR_TXT[e][l2]); return; }
    setBusy(true);
    const r = await saveRep(orgId, { id: null, name, phone, branchId, commissionPct: Number(pct || 0), notes: "" });
    setBusy(false);
    if (!r.ok) { notify(r.error === "MISSING_TABLES" ? t("Salespeople tables are not enabled yet.", "جداول المناديب غير مفعّلة بعد.") : r.error === "DUPLICATE" ? t("A salesperson with this name already exists — pick it from the list.", "يوجد مندوب بهذا الاسم — اخترْه من القائمة.") : t("Could not save: ", "تعذّر الحفظ: ") + (r.error ?? "")); return; }
    notify(t("Salesperson added", "تمت إضافة المندوب")); onCreated(r.name, Number(pct || 0)); onClose();
  };

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true">
      <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-900 p-5 text-slate-100 shadow-2xl space-y-3">
        <div className="flex items-center justify-between"><h3 className="font-bold">{t("New salesperson", "مندوب جديد")}</h3><button type="button" onClick={onClose} aria-label={t("Close", "إغلاق")} className="text-slate-400 hover:text-white"><X size={16} /></button></div>
        <div><label className={LABEL}>{t("Name", "الاسم")} *</label><input ref={ref} className={INPUT} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void save(); }} data-testid="rep-name" /></div>
        <div className="grid grid-cols-2 gap-3">
          <div><label className={LABEL}>{t("Phone", "الجوال")}</label><input className={INPUT} dir="ltr" value={phone} onChange={(e) => setPhone(e.target.value)} /></div>
          <div><label className={LABEL}>{t("Default commission %", "العمولة الافتراضية %")}</label><input className={INPUT} dir="ltr" inputMode="decimal" value={pct} onChange={(e) => setPct(e.target.value.replace(/[^0-9.]/g, ""))} /></div>
        </div>
        <div className="flex justify-end gap-2"><button type="button" onClick={onClose} className="px-4 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm font-bold">{t("Cancel", "إلغاء")}</button>
          <button type="button" disabled={busy} onClick={() => void save()} className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-sm font-bold disabled:opacity-40" data-testid="rep-save">{busy ? t("Saving…", "جارٍ الحفظ…") : t("Save", "حفظ")}</button></div>
      </div>
    </div>
  );
}
