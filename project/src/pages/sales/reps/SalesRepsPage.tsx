// =============================================================
// SalesRepsPage.tsx — سجل المناديب: إضافة/تعديل/إيقاف + ملخص مبيعات كل مندوب للفترة.
// الفاتورة والأهداف والتقارير تعتمد هذا السجل. عربي/إنجليزي، بحث ذكي، وضوح في الوضعين.
// =============================================================
import { useCallback, useEffect, useMemo, useState } from "react";
import { Pencil, Plus, Power } from "lucide-react";
import DatePicker from "../../../components/ui/DatePicker";
import SearchSelect from "../../../components/ui/SearchSelect";
import { notify } from "../../../components/Toaster";
import { useAuth } from "../../../context/AuthContext";
import { useLang } from "../../../context/LanguageContext";
import * as DB from "../../lib/accountingDb";
import { smartMatch } from "../../lib/smartSearch";
import { fetchSalesPaged } from "../../reports/reportsApi";
import { fetchReps, saveRep, setRepActive, type Rep } from "./repsApi";
import { REP_ERR_TXT, normName, summarizeByRep, validateRep, type RepSales } from "./repsLogic";

const CARD = "rounded-2xl border border-slate-800 bg-slate-900/60";
const INPUT = "w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100";
const BTN = "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold bg-slate-800 text-slate-100 hover:bg-slate-700 disabled:opacity-40";
const BTN_BLUE = "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold bg-blue-600 text-white hover:bg-blue-500 disabled:opacity-40";
const m2 = (n: number): string => (Math.round(n * 100) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const today = (): string => new Date().toISOString().slice(0, 10);
type Form = { id: number | null; name: string; phone: string; branch: number | null; pct: string; notes: string };
const EMPTY: Form = { id: null, name: "", phone: "", branch: null, pct: "0", notes: "" };

export default function SalesRepsPage() {
  const { t, lang } = useLang(); const l2 = lang === "en" ? "en" : "ar";
  const auth = useAuth() as unknown as { ownedShopId: number | null; branches?: { id: number; name: string }[] };
  const branches = useMemo(() => auth.branches ?? [], [auth.branches]);
  const bName = useMemo(() => new Map(branches.map((b) => [b.id, b.name])), [branches]);
  const [org, setOrg] = useState<{ id: number; name: string } | null>(null);
  const [rows, setRows] = useState<Rep[]>([]); const [sales, setSales] = useState<RepSales[]>([]);
  const [from, setFrom] = useState(() => `${today().slice(0, 8)}01`); const [to, setTo] = useState(today());
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null); const [q, setQ] = useState("");
  const [form, setForm] = useState<Form | null>(null); const [formErr, setFormErr] = useState<string | null>(null);
  useEffect(() => { setFormErr(null); }, [lang]);
  const errText = (e: string | null): string | null => (e === "MISSING_TABLES" ? t("Salespeople tables are not enabled yet.", "جداول المناديب غير مفعّلة بعد.") : e === "DUPLICATE" ? t("A salesperson with this name already exists.", "يوجد مندوب بهذا الاسم.") : e);

  useEffect(() => { let alive = true; (async () => { const o = await DB.getOrgForBranch(auth.ownedShopId ?? branches[0]?.id ?? null); if (alive && o) setOrg(o); })(); return () => { alive = false; }; /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [auth.ownedShopId, branches]);
  const load = useCallback(async () => {
    if (!org) return; setBusy(true); setErr(null);
    const [r, s] = await Promise.all([fetchReps(org.id), fetchSalesPaged(org.id, from, to, null)]);
    setRows(r.rows); setErr(r.error ?? s.error ?? null);
    setSales(summarizeByRep(s.rows.filter((x) => x.status === "posted").map((x) => ({ salesperson: (x as unknown as { salesperson?: string | null }).salesperson ?? null, total: Number(x.total) || 0, tax: Number(x.tax_amount) || 0 }))));
    setBusy(false);
  }, [org, from, to]);
  useEffect(() => { void load(); }, [load]);

  const netOf = useMemo(() => new Map(sales.map((s) => [normName(s.name), s])), [sales]);
  const shown = useMemo(() => rows.filter((r) => smartMatch(q, r.name, r.phone ?? "", r.branchId == null ? "" : bName.get(r.branchId) ?? "")), [rows, q, bName]);
  const unassigned = netOf.get("");
  const unregistered = useMemo(() => sales.filter((s) => s.name && !rows.some((r) => normName(r.name) === normName(s.name))), [sales, rows]);

  const save = async () => {
    if (!org || !form) return; setFormErr(null);
    const e = validateRep({ name: form.name, commissionPct: form.pct }); if (e) { setFormErr(REP_ERR_TXT[e][l2]); return; }
    const r = await saveRep(org.id, { id: form.id, name: form.name, phone: form.phone, branchId: form.branch, commissionPct: Number(form.pct || 0), notes: form.notes });
    if (!r.ok) { setFormErr(errText(r.error)); return; }
    notify.success(t("Saved", "تم الحفظ")); setForm(null); void load();
  };
  const toggle = async (r: Rep) => { if (!org) return; const x = await setRepActive(org.id, r.id, !r.active); if (x.ok) { notify.success(r.active ? t("Deactivated", "تم الإيقاف") : t("Activated", "تم التفعيل")); void load(); } else notify.error(errText(x.error) ?? ""); };
  const addUnregistered = (name: string) => setForm({ ...EMPTY, name });

  return (
    <div className="p-4 md:p-6 space-y-4 text-slate-100" dir={l2 === "ar" ? "rtl" : "ltr"} data-testid="reps-page">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div><h1 className="text-lg font-bold">{t("Salespeople", "المناديب")}</h1>
          <p className="text-xs text-slate-300">{t("The register used by the sales invoice, targets & commissions and reports. A salesperson is deactivated, not deleted, so past invoices keep their link.", "السجل المعتمد في فاتورة المبيعات والأهداف والعمولات والتقارير. يُوقَف المندوب ولا يُحذف حتى تبقى فواتيره السابقة مرتبطة به.")}</p></div>
        <button className={BTN_BLUE} onClick={() => { setFormErr(null); setForm({ ...EMPTY }); }} data-testid="reps-add"><Plus size={14} />{t("New salesperson", "مندوب جديد")}</button>
      </div>
      {err && <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-200">{errText(err)}</div>}

      {form && (
        <div className={`${CARD} p-3 grid grid-cols-2 md:grid-cols-6 gap-2 items-end`} data-testid="reps-form">
          <label className="text-[11px] text-slate-300 font-bold col-span-2">{t("Name", "الاسم")} *<input className={INPUT} value={form.name} disabled={form.id != null} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
          <label className="text-[11px] text-slate-300 font-bold">{t("Phone", "الجوال")}<input className={INPUT} dir="ltr" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></label>
          <div className="col-span-2 md:col-span-1"><label className="text-[11px] text-slate-300 font-bold">{t("Branch", "الفرع")}</label>
            <SearchSelect<number> value={form.branch ?? ""} onChange={(v) => setForm({ ...form, branch: v === "" ? null : Number(v) })} options={branches.map((b) => ({ value: b.id, label: b.name }))} emptyLabel={t("All branches", "كل الفروع")} className={`${INPUT} flex items-center`} /></div>
          <label className="text-[11px] text-slate-300 font-bold">{t("Default commission %", "العمولة الافتراضية %")}<input className={INPUT} dir="ltr" inputMode="decimal" value={form.pct} onChange={(e) => setForm({ ...form, pct: e.target.value.replace(/[^0-9.]/g, "") })} /></label>
          <label className="text-[11px] text-slate-300 font-bold">{t("Notes", "ملاحظات")}<input className={INPUT} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></label>
          {form.id != null && <div className="col-span-full text-[11px] text-slate-400">{t("The name cannot be changed after creation (invoices are linked by name). Deactivate and add a new one instead.", "لا يمكن تغيير الاسم بعد الإنشاء (الفواتير مرتبطة بالاسم). أوقِف المندوب وأضف آخر عند الحاجة.")}</div>}
          {formErr && <div className="col-span-full text-xs text-red-300">{formErr}</div>}
          <div className="col-span-full flex gap-2"><button className={BTN_BLUE} onClick={() => void save()} data-testid="reps-save">{t("Save", "حفظ")}</button><button className={BTN} onClick={() => setForm(null)}>{t("Cancel", "إلغاء")}</button></div>
        </div>
      )}

      <div className={`${CARD} p-3 space-y-3`}>
        <div className="flex flex-wrap items-end gap-3">
          <input className={`${INPUT} md:max-w-xs`} placeholder={t("Search salesperson / phone / branch…", "ابحث بالمندوب أو الجوال أو الفرع…")} value={q} onChange={(e) => setQ(e.target.value)} data-testid="reps-search" />
          <label className="text-[11px] text-slate-300 font-bold">{t("Sales from", "المبيعات من")}<DatePicker className={INPUT} value={from} onChange={(e) => setFrom(e.target.value)} /></label>
          <label className="text-[11px] text-slate-300 font-bold">{t("to", "إلى")}<DatePicker className={INPUT} value={to} onChange={(e) => setTo(e.target.value)} /></label>
        </div>
        <div className="overflow-x-auto"><table className="w-full text-sm">
          <thead><tr className="text-xs text-slate-300 border-b border-slate-800">{[t("Name", "الاسم"), t("Phone", "الجوال"), t("Branch", "الفرع"), t("Commission %", "العمولة %"), t("Invoices", "الفواتير"), t("Net sales", "صافي المبيعات"), t("Status", "الحالة"), ""].map((h, i) => <th key={i} className="p-2 text-start font-bold">{h}</th>)}</tr></thead>
          <tbody>
            {shown.map((r) => { const s = netOf.get(normName(r.name)); return (
              <tr key={r.id} className="border-b border-slate-800/60">
                <td className="p-2 font-semibold">{r.name}</td><td className="p-2 tabular-nums" dir="ltr">{r.phone ?? "—"}</td>
                <td className="p-2">{r.branchId == null ? t("All", "الكل") : bName.get(r.branchId) ?? `#${r.branchId}`}</td>
                <td className="p-2 tabular-nums">{r.commissionPct}%</td><td className="p-2 tabular-nums">{s?.invoices ?? 0}</td><td className="p-2 tabular-nums">{m2(s?.net ?? 0)}</td>
                <td className="p-2"><span className={`rounded px-2 py-0.5 text-[11px] font-bold ${r.active ? "bg-emerald-500/20 text-emerald-300" : "bg-slate-700 text-slate-300"}`}>{r.active ? t("Active", "فعّال") : t("Inactive", "موقوف")}</span></td>
                <td className="p-2 whitespace-nowrap"><button className={BTN} onClick={() => { setFormErr(null); setForm({ id: r.id, name: r.name, phone: r.phone ?? "", branch: r.branchId, pct: String(r.commissionPct), notes: r.notes ?? "" }); }} aria-label={t("Edit", "تعديل")}><Pencil size={13} /></button> <button className={BTN} onClick={() => void toggle(r)} aria-label={r.active ? t("Deactivate", "إيقاف") : t("Activate", "تفعيل")}><Power size={13} /></button></td>
              </tr>); })}
            {!shown.length && <tr><td colSpan={8} className="p-4 text-center text-slate-300">{busy ? t("Loading…", "جارٍ التحميل…") : t("No salespeople yet.", "لا يوجد مناديب بعد.")}</td></tr>}
          </tbody></table></div>
        {(unassigned || unregistered.length > 0) && (
          <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-100 space-y-1" data-testid="reps-unlinked">
            {unassigned && <div>{t(`${unassigned.invoices} invoice(s) in this period have no salesperson (net ${m2(unassigned.net)}).`, `${unassigned.invoices} فاتورة في هذه الفترة بلا مندوب (صافي ${m2(unassigned.net)}).`)}</div>}
            {unregistered.map((u) => <div key={u.name} className="flex flex-wrap items-center gap-2">{t(`Name "${u.name}" appears on ${u.invoices} invoice(s) but is not in the register.`, `الاسم «${u.name}» ظاهر في ${u.invoices} فاتورة وليس في السجل.`)}<button className={BTN} onClick={() => addUnregistered(u.name)}>{t("Add to register", "إضافة للسجل")}</button></div>)}
          </div>
        )}
      </div>
    </div>
  );
}
