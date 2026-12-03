// src/pages/sales/endCustomers/EndCustomerPicker.tsx — اختيار عميل المركز داخل فاتورة المبيعات (اختياري)
import { useEffect, useMemo, useState } from "react";
import SearchSelect from "../../../components/ui/SearchSelect";
import { useLang } from "../../../context/LanguageContext";
import * as API from "./endCustomerApi";
import { EMPTY_END_DRAFT, matchesEndCustomer, validateEndDraft, type EndCustomer } from "./endCustomerLogic";

type Props = { orgId: number; partyId: number; value: number | ""; onChange: (id: number | "") => void; disabled?: boolean; inputCls: string; labelCls: string };

export default function EndCustomerPicker({ orgId, partyId, value, onChange, disabled, inputCls, labelCls }: Props) {
  const { t } = useLang();
  const [list, setList] = useState<EndCustomer[]>([]);
  const [off, setOff] = useState(false);
  const [q, setQ] = useState("");
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState(""); const [phone, setPhone] = useState("");
  const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true; setList([]); setQ(""); setOff(false);
    void API.listEndCustomers(orgId, partyId).then((r) => { if (!alive) return; if (r.ok) setList(r.data.filter((e) => e.is_active)); else setOff(true); });
    return () => { alive = false; };
  }, [orgId, partyId]);

  const shown = useMemo(() => list.filter((e) => e.id === value || matchesEndCustomer(q, e)), [list, q, value]);
  if (off) return null; // الجداول غير مُركَّبة: لا نعرض الحقل
  const create = async () => {
    const d = { ...EMPTY_END_DRAFT, name, phone };
    const e = validateEndDraft(d, list);
    if (e.name || e.phone) { setErr(t((e.name ?? e.phone)!.en, (e.name ?? e.phone)!.ar)); return; }
    setBusy(true); const r = await API.createEndCustomer(orgId, partyId, d); setBusy(false);
    if (!r.ok) { setErr(r.error); return; }
    setList((l) => [...l, r.data]); onChange(r.data.id); setAdding(false); setName(""); setPhone(""); setErr(null);
  };
  return (
    <div className="md:col-span-2" data-testid="end-customer-picker">
      <div className="flex items-center justify-between">
        <label className={labelCls}>{t("Center's customer (optional)", "عميل المركز (اختياري)")}</label>
        <button type="button" disabled={disabled} onClick={() => setAdding((a) => !a)} className="text-[11px] text-blue-400 hover:text-blue-300 font-bold mb-1 disabled:opacity-50">+ {t("New", "جديد")}</button>
      </div>
      {disabled && <div className="text-[11px] text-amber-300 mb-1">{t("Not available offline.", "غير متاح بلا إنترنت.")}</div>}
      <div className="flex gap-2">
        {list.length > 6 && <input className={`${inputCls} max-w-[40%]`} placeholder={t("Search…", "بحث…")} value={q} onChange={(e) => setQ(e.target.value)} />}
        <SearchSelect<number> disabled={disabled} value={value} onChange={(v) => onChange(v === "" ? "" : Number(v))} className={`${inputCls} flex items-center justify-between gap-2 text-start`} emptyLabel={t("— None —", "— بدون —")} testId="end-customer-select" options={shown.map((e) => ({ value: e.id, label: e.name, hint: [e.phone, e.vehicle].filter(Boolean).join(" · ") || undefined }))} />
      </div>
      {adding && (
        <div className="mt-2 flex gap-2 flex-wrap items-start">
          <input className={`${inputCls} flex-1 min-w-[140px]`} placeholder={t("Customer name", "اسم العميل")} value={name} onChange={(e) => setName(e.target.value)} />
          <input className={`${inputCls} w-40`} dir="ltr" placeholder={t("Phone", "الهاتف")} value={phone} onChange={(e) => setPhone(e.target.value)} />
          <button type="button" disabled={busy} onClick={() => void create()} className="h-9 px-4 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-sm font-bold">{t("Add", "إضافة")}</button>
          {err && <div role="alert" className="w-full text-xs text-red-400">{err}</div>}
        </div>)}
    </div>
  );
}
