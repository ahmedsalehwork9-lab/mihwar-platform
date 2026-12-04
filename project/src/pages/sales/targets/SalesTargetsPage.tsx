// =============================================================
// src/pages/sales/targets/SalesTargetsPage.tsx — أهداف المبيعات الشهرية وعمولات المناديب (تقرير، لا قيود).
// =============================================================
import { useCallback, useEffect, useMemo, useState } from "react";
import * as XLSX from "xlsx";
import { Download, Pencil, Plus, Trash2 } from "lucide-react";
import DatePicker from "../../../components/ui/DatePicker";
import SearchSelect from "../../../components/ui/SearchSelect";
import { confirmAsync } from "../../../components/ConfirmDialog";
import { notify } from "../../../components/Toaster";
import { useAuth } from "../../../context/AuthContext";
import { useLang } from "../../../context/LanguageContext";
import * as DB from "../../lib/accountingDb";
import { smartMatch } from "../../lib/smartSearch";
import * as API from "./targetsApi";
import QuickRepDialog from "../reps/QuickRepDialog";
import { fetchReps, type Rep } from "../reps/repsApi";
import { repOptions } from "../reps/repsLogic";
import { TARGET_ERR_TXT, computeCommissions, monthStart, validateTarget, type SaleDoc, type Target } from "./targetsLogic";

const CARD = "rounded-2xl border border-slate-800 bg-slate-900/60";
const INPUT = "w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100";
const BTN = "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold bg-slate-800 text-slate-100 hover:bg-slate-700 disabled:opacity-40";
const BTN_BLUE = "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold bg-blue-600 text-white hover:bg-blue-500 disabled:opacity-40";
const m2 = (n: number): string => (Math.round(n * 100) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
type Form = { id: number | null; branch: number | null; salesperson: string; target: string; commissionPct: string; bonusPct: string; notes: string };
const EMPTY: Form = { id: null, branch: null, salesperson: "", target: "", commissionPct: "", bonusPct: "0", notes: "" };

export default function SalesTargetsPage() {
  const { t, lang } = useLang(); const l2 = lang === "en" ? "en" : "ar";
  const auth = useAuth() as unknown as { ownedShopId: number | null; branches?: { id: number; name: string }[] };
  const branches = useMemo(() => auth.branches ?? [], [auth.branches]);
  const [org, setOrg] = useState<{ id: number; name: string } | null>(null);
  const [month, setMonth] = useState(() => monthStart(new Date().toISOString().slice(0, 10)));
  const [targets, setTargets] = useState<Target[]>([]); const [docs, setDocs] = useState<SaleDoc[]>([]); const [people, setPeople] = useState<string[]>([]);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null); const [q, setQ] = useState("");
  const [reps, setReps] = useState<Rep[]>([]); const [showNewRep, setShowNewRep] = useState(false);
  const [form, setForm] = useState<Form | null>(null); const [formErr, setFormErr] = useState<string | null>(null);
  useEffect(() => { setFormErr(null); }, [lang]);
  const errText = (e: string | null): string | null => (e === "MISSING_TABLES" ? t("Targets tables are not enabled yet (the proposed SQL has not been applied).", "جداول الأهداف غير مفعّلة بعد (لم يُطبَّق ملف SQL المقترح).") : e);

  useEffect(() => { let alive = true; (async () => { const o = await DB.getOrgForBranch(auth.ownedShopId ?? branches[0]?.id ?? null); if (alive && o) setOrg(o); })(); return () => { alive = false; }; /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);
  const load = useCallback(async () => {
    if (!org) return; setBusy(true); setErr(null);
    const [a, b] = await Promise.all([API.fetchTargets(org.id, month), API.fetchSaleDocs(org.id, month)]);
    setTargets(a.rows); setDocs(b.docs); setPeople(b.people); setErr(a.error ?? b.error); setBusy(false);
  }, [org, month]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { let alive = true; if (org) void fetchReps(org.id).then((r) => { if (alive) setReps(r.rows); }); return () => { alive = false; }; }, [org]);

  const { rows, totals } = useMemo(() => computeCommissions(targets, docs, month), [targets, docs, month]);
  const bName = (id: number | null): string => (id == null ? t("All branches", "كل الفروع") : branches.find((b) => b.id === id)?.name ?? `#${id}`);
  const shown = useMemo(() => rows.filter((r) => smartMatch(q, r.salesperson, bName(r.branchId))), [rows, q, branches]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    if (!org || !form) return; const e = validateTarget({ salesperson: form.salesperson, month, target: form.target || "0", commissionPct: form.commissionPct || "0", bonusPct: form.bonusPct || "0" });
    if (e) { setFormErr(TARGET_ERR_TXT[e][l2]); return; } setFormErr(null); setBusy(true);
    const r = await API.saveTarget(org.id, { id: form.id, branchId: form.branch, salesperson: form.salesperson.trim(), month, target: Number(form.target) || 0, commissionPct: Number(form.commissionPct) || 0, bonusPct: Number(form.bonusPct) || 0, notes: form.notes });
    setBusy(false); if (!r.ok) { setFormErr(errText(r.error)); return; } setForm(null); notify(t("Saved.", "تم الحفظ.")); await load();
  };
  const remove = async (id: number) => {
    if (!org) return; const ok = await confirmAsync({ title: t("Delete target", "حذف الهدف"), message: t("Delete this target? Invoices are not affected.", "حذف هذا الهدف؟ الفواتير لا تتأثر.") }); if (!ok) return;
    const r = await API.deleteTarget(org.id, id); if (!r.ok) { notify(errText(r.error) || ""); return; } await load();
  };
  const copyPrev = async () => {
    if (!org) return; const d = new Date(`${month}T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() - 1); const prev = d.toISOString().slice(0, 10);
    const p = await API.fetchTargets(org.id, prev); if (p.error) { setErr(p.error); return; } if (!p.rows.length) { notify(t("No targets in the previous month.", "لا توجد أهداف في الشهر السابق.")); return; }
    const ok = await confirmAsync({ title: t("Copy last month", "نسخ الشهر السابق"), message: t(`Copy ${p.rows.length} target(s) to this month (existing ones are skipped)?`, `نسخ ${p.rows.length} هدف إلى هذا الشهر (الموجود يُتخطّى)؟`) }); if (!ok) return;
    setBusy(true); let n = 0; for (const r of p.rows) { const x = await API.saveTarget(org.id, { branchId: r.branchId, salesperson: r.salesperson, month, target: r.target, commissionPct: r.commissionPct, bonusPct: r.bonusPct, notes: r.notes }); if (x.ok) n++; } setBusy(false);
    notify(t(`${n} copied.`, `تم نسخ ${n}.`)); await load();
  };
  const exportXlsx = () => {
    const head = [t("Salesperson", "المندوب"), t("Branch", "الفرع"), t("Target", "الهدف"), t("Invoices", "المبيعات"), t("Returns", "المرتجعات"), t("Net", "الصافي"), t("Achievement %", "نسبة التحقق %"), t("Commission", "العمولة"), t("Bonus", "المكافأة"), t("Total", "الإجمالي")];
    const body = shown.map((r) => [r.salesperson, r.hasTarget ? bName(r.branchId) : "", r.target, r.invoices, r.returns, r.net, r.achievement ?? "", r.commission, r.bonus, r.totalCommission]);
    const ws = XLSX.utils.aoa_to_sheet([head, ...body]); const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, month.slice(0, 7)); XLSX.writeFile(wb, `sales-targets-${month.slice(0, 7)}.xlsx`);
  };
  const num = (k: "target" | "commissionPct" | "bonusPct", v: string) => { if (v === "" || /^\d*\.?\d*$/.test(v)) setForm((f) => (f ? { ...f, [k]: v } : f)); };

  return (
    <div className="space-y-4 p-4 md:p-6" data-testid="sales-targets-page">
      <div><h1 className="text-xl font-black text-slate-100">{t("Sales targets & commissions", "أهداف المبيعات والعمولات")}</h1>
        <p className="text-xs text-slate-400">{t("Net sales (posted invoices minus returns, excluding VAT) per salesperson against the monthly target. Commission is a report only — no journal entries are created.", "صافي مبيعات كل مندوب (فواتير مرحّلة ناقص المرتجعات، بدون الضريبة) مقابل هدفه الشهري. العمولة تقرير فقط ولا تُنشئ قيودًا.")}</p></div>
      {err && <div className="text-xs text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-xl px-3 py-2" data-testid="st-error">{errText(err)}</div>}
      <div className={`${CARD} p-4 space-y-3`}>
        <div className="flex gap-2 flex-wrap items-end">
          <label className="text-[11px] text-slate-400 font-bold">{t("Month", "الشهر")}<DatePicker className={INPUT} value={month} onChange={(e) => e.target.value && setMonth(monthStart(e.target.value))} /></label>
          <input className={`${INPUT} md:max-w-xs`} placeholder={t("Search salesperson / branch…", "ابحث بالمندوب أو الفرع…")} value={q} onChange={(e) => setQ(e.target.value)} data-testid="st-search" />
          <button className={BTN_BLUE} onClick={() => { setForm({ ...EMPTY }); setFormErr(null); }} data-testid="st-add"><Plus size={13} />{t("Add target", "إضافة هدف")}</button>
          <button className={BTN} onClick={() => void copyPrev()} disabled={busy}>{t("Copy last month", "نسخ الشهر السابق")}</button>
          <button className={BTN} onClick={exportXlsx} disabled={!shown.length}><Download size={13} />{t("Export Excel", "تصدير Excel")}</button>
        </div>
        {form && (
          <div className="rounded-xl border border-slate-700 bg-slate-950/50 p-3 space-y-2" data-testid="st-form">
            <div className="grid grid-cols-2 md:grid-cols-6 gap-2 items-end">
              <div className="col-span-2"><label className="text-[11px] text-slate-400 font-bold">{t("Salesperson", "المندوب")}</label>
                <SearchSelect<string> value={form.salesperson} onChange={(v) => { const nm = v === "" ? "" : String(v); const rp = reps.find((r) => r.name === nm); setForm({ ...form, salesperson: nm, commissionPct: rp && !form.commissionPct && form.id == null ? String(rp.commissionPct) : form.commissionPct }); }}
                  options={repOptions(reps, form.branch, form.salesperson, people)} emptyLabel={t("— choose —", "— اختر —")} className={`${INPUT} flex items-center`} action={org ? { label: t("+ New salesperson", "+ مندوب جديد"), onClick: () => setShowNewRep(true) } : undefined} /></div>
              <div className="col-span-2"><label className="text-[11px] text-slate-400 font-bold">{t("Branch", "الفرع")}</label>
                <SearchSelect<number> value={form.branch ?? ""} onChange={(v) => setForm({ ...form, branch: v === "" ? null : Number(v) })} options={branches.map((b) => ({ value: b.id, label: b.name }))} emptyLabel={t("All branches", "كل الفروع")} className={`${INPUT} flex items-center`} /></div>
              <label className="text-[11px] text-slate-400 font-bold">{t("Target", "الهدف")}<input inputMode="decimal" className={INPUT} value={form.target} onChange={(e) => num("target", e.target.value)} data-testid="st-target" /></label>
              <label className="text-[11px] text-slate-400 font-bold">{t("Commission %", "العمولة %")}<input inputMode="decimal" className={INPUT} value={form.commissionPct} onChange={(e) => num("commissionPct", e.target.value)} data-testid="st-pct" /></label>
              <label className="text-[11px] text-slate-400 font-bold">{t("Bonus % at target", "مكافأة % عند الهدف")}<input inputMode="decimal" className={INPUT} value={form.bonusPct} onChange={(e) => num("bonusPct", e.target.value)} /></label>
              <label className="text-[11px] text-slate-400 font-bold col-span-2 md:col-span-3">{t("Notes", "ملاحظات")}<input className={INPUT} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></label>
              <div className="flex gap-2"><button className={BTN_BLUE} disabled={busy} onClick={() => void save()} data-testid="st-save">{t("Save", "حفظ")}</button><button className={BTN} onClick={() => setForm(null)}>{t("Cancel", "إلغاء")}</button></div>
            </div>
            {formErr && <div className="text-xs text-red-300" data-testid="st-form-error">{formErr}</div>}
          </div>)}
        <div className="grid grid-cols-2 md:grid-cols-5 gap-2 text-center" data-testid="st-kpis">
          {([[t("Total target", "إجمالي الهدف"), m2(totals.target)], [t("Net sales (targeted)", "صافي المبيعات (لهم أهداف)"), m2(totals.net)], [t("Reached target", "بلغوا الهدف"), `${totals.reached} / ${totals.people}`], [t("Commissions", "العمولات"), m2(totals.commission)], [t("Sales without salesperson", "مبيعات بلا مندوب"), m2(totals.unassigned)]] as [string, string][]).map(([k, v], i) => (
            <div key={i} className="rounded-xl border border-slate-800 bg-slate-950/50 py-2"><div className="text-[10px] text-slate-500 font-bold">{k}</div><div className="font-black tabular-nums text-slate-100">{v}</div></div>))}
        </div>
        <div className="overflow-x-auto rounded-xl border border-slate-800">
          <table className="w-full text-xs text-slate-200">
            <thead className="bg-slate-800/60 text-slate-400"><tr>{[t("Salesperson", "المندوب"), t("Branch", "الفرع"), t("Target", "الهدف"), t("Sales", "المبيعات"), t("Returns", "المرتجعات"), t("Net", "الصافي"), t("Achieved", "التحقق"), t("Commission", "العمولة"), t("Bonus", "المكافأة"), t("Total", "الإجمالي"), ""].map((h, i) => <th key={i} className="p-2 text-start font-bold whitespace-nowrap">{h}</th>)}</tr></thead>
            <tbody>
              {busy && <tr><td colSpan={11} className="p-6 text-center text-slate-500">{t("Loading…", "جارٍ التحميل…")}</td></tr>}
              {!busy && !shown.length && <tr><td colSpan={11} className="p-6 text-center text-slate-500">{t("No data for this month.", "لا توجد بيانات لهذا الشهر.")}</td></tr>}
              {shown.map((r) => (
                <tr key={r.key} className={`border-t border-slate-800 ${r.hasTarget ? "" : "opacity-70"}`}>
                  <td className="p-2 font-bold">{r.salesperson}{!r.hasTarget && <span className="ms-2 text-[10px] font-normal text-slate-500">{t("no target", "بلا هدف")}</span>}</td><td className="p-2">{r.hasTarget ? bName(r.branchId) : "—"}</td>
                  <td className="p-2 tabular-nums">{r.hasTarget ? m2(r.target) : "—"}</td><td className="p-2 tabular-nums">{m2(r.invoices)}</td><td className="p-2 tabular-nums">{m2(r.returns)}</td><td className="p-2 tabular-nums font-bold">{m2(r.net)}</td>
                  <td className="p-2 tabular-nums">{r.achievement == null ? "—" : <span className={r.reached ? "text-emerald-300 font-bold" : "text-amber-300"}>{r.achievement}%</span>}</td>
                  <td className="p-2 tabular-nums">{r.hasTarget ? m2(r.commission) : "—"}</td><td className="p-2 tabular-nums">{r.hasTarget ? m2(r.bonus) : "—"}</td><td className="p-2 tabular-nums font-black">{r.hasTarget ? m2(r.totalCommission) : "—"}</td>
                  <td className="p-2 whitespace-nowrap">{r.targetId != null && <>
                    <button className={BTN} aria-label={t("Edit", "تعديل")} onClick={() => { const x = targets.find((y) => y.id === r.targetId); if (x) { setForm({ id: x.id, branch: x.branchId, salesperson: x.salesperson, target: String(x.target), commissionPct: String(x.commissionPct), bonusPct: String(x.bonusPct), notes: x.notes }); setFormErr(null); } }}><Pencil size={12} /></button>{" "}
                    <button className={BTN} aria-label={t("Delete", "حذف")} onClick={() => void remove(r.targetId as number)}><Trash2 size={12} /></button></>}</td>
                </tr>))}
            </tbody>
          </table>
        </div>
      </div>
      {showNewRep && org && <QuickRepDialog orgId={org.id} branchId={form?.branch ?? null} onClose={() => setShowNewRep(false)} onCreated={(name, pct) => { void fetchReps(org.id).then((r) => setReps(r.rows)); setForm((f) => (f ? { ...f, salesperson: name, commissionPct: f.commissionPct || String(pct) } : f)); }} />}
    </div>
  );
}
