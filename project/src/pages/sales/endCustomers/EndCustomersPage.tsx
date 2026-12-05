// =============================================================
// src/pages/sales/endCustomers/EndCustomersPage.tsx
// عملاء مراكز الصيانة: إدارة السجل الثابت + تقرير باسم المركز وباسم العميل.
// عربي/إنجليزي، بحث ذكي، وألوان مقروءة في الداكن والفاتح.
// =============================================================
import { useCallback, useEffect, useMemo, useState } from "react";
import SearchSelect from "../../../components/ui/SearchSelect";
import DatePicker from "../../../components/ui/DatePicker";
import { Download, Loader2, Plus, Search } from "lucide-react";
import { useAuth } from "../../../context/AuthContext";
import { useLang } from "../../../context/LanguageContext";
import { usePalette, type Palette } from "../../branchRequests/requestTheme";
import * as DB from "../../lib/accountingDb";
import type { GLParty } from "../../lib/accountingDb";
import * as API from "./endCustomerApi";
import {
  EMPTY_END_DRAFT, groupByCenter, groupByEndCustomer, matchesEndCustomer, matchesGroup, toCsv, validateEndDraft,
  type EndCustomer, type EndCustomerDraft, type InvoiceRow,
} from "./endCustomerLogic";

type Tab = "center" | "customer" | "manage";
const today = () => new Date().toISOString().slice(0, 10);
const monthStart = () => today().slice(0, 8) + "01";
const money = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const inpOf = (P: Palette) => `h-11 rounded-xl border ${P.line} ${P.field} px-3 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500`;

export default function EndCustomersPage() {
  const { t, isRTL } = useLang(); const P = usePalette(); const inp = inpOf(P);
  const { ownedShopId } = (useAuth() as unknown as { ownedShopId: number | null }) ?? { ownedShopId: null };
  const [org, setOrg] = useState<{ id: number; name: string } | null>(null);
  const [centers, setCenters] = useState<GLParty[]>([]);
  const [ends, setEnds] = useState<EndCustomer[]>([]);
  const [rows, setRows] = useState<InvoiceRow[]>([]);
  const [tab, setTab] = useState<Tab>("center");
  const [from, setFrom] = useState(monthStart()); const [to, setTo] = useState(today());
  const [q, setQ] = useState(""); const [centerId, setCenterId] = useState<number | "">("");
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true); setErr(null);
    const o = await DB.getOrgForBranch(ownedShopId ?? null);
    if (!o) { setOrg(null); setLoading(false); return; }
    setOrg(o);
    const [pp, ec, inv] = await Promise.all([DB.fetchParties(o.id, "customer"), API.listEndCustomers(o.id), API.fetchInvoiceRows(o.id, from, to)]);
    setCenters(pp);
    if (!ec.ok) setErr(ec.notInstalled ? t("The end-customers tables are not installed in the database yet.", "جداول عملاء المراكز غير مُركَّبة في قاعدة البيانات بعد.") : ec.error); else setEnds(ec.data);
    if (inv.ok) setRows(inv.data); else if (!inv.notInstalled) setErr(inv.error);
    setLoading(false);
  }, [ownedShopId, from, to, t]);
  useEffect(() => { void load(); }, [load]);

  const centerNames = useMemo(() => new Map(centers.map((c) => [c.id, c.name])), [centers]);
  const scoped = useMemo(() => (centerId === "" ? rows : rows.filter((r) => r.party_id === centerId)), [rows, centerId]);
  const byCenter = useMemo(() => groupByCenter(scoped, ends).filter((c) => matchesGroup(q, c.name, ...c.customers.map((k) => k.name))), [scoped, ends, q]);
  const byEnd = useMemo(() => groupByEndCustomer(scoped, ends, centerNames).filter((g) => matchesGroup(q, g.name, g.phone, g.vehicle, g.centerName)), [scoped, ends, centerNames, q]);

  const exportCsv = () => {
    const head = tab === "center"
      ? [t("Center", "المركز"), t("Customer", "العميل"), t("Invoices", "الفواتير"), t("Total", "الإجمالي"), t("Paid", "المدفوع"), t("Due", "المتبقي")]
      : [t("Customer", "العميل"), t("Center", "المركز"), t("Phone", "الهاتف"), t("Vehicle", "السيارة"), t("Invoices", "الفواتير"), t("Total", "الإجمالي"), t("Paid", "المدفوع"), t("Due", "المتبقي")];
    const body = tab === "center"
      ? byCenter.flatMap((c) => [[c.name, t("— all —", "— الكل —"), c.count, c.total, c.paid, c.due], ...c.customers.map((k) => [c.name, k.name, k.count, k.total, k.paid, k.due]),
          ...(c.unassigned.count ? [[c.name, t("(unassigned)", "(غير محدد)"), c.unassigned.count, c.unassigned.total, c.unassigned.paid, c.unassigned.due]] : [])])
      : byEnd.map((g) => [g.name, g.centerName, g.phone ?? "", g.vehicle ?? "", g.count, g.total, g.paid, g.due]);
    const url = URL.createObjectURL(new Blob([toCsv(head, body)], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a"); a.href = url; a.download = `end-customers-${tab}-${from}_${to}.csv`; a.click(); URL.revokeObjectURL(url);
  };

  const th = `p-2 text-start font-bold ${P.soft}`; const td = "p-2";
  const Cell = ({ m }: { m: { count: number; total: number; paid: number; due: number } }) => (<>
    <td className={td} dir="ltr">{m.count}</td><td className={td} dir="ltr">{money(m.total)}</td><td className={td} dir="ltr">{money(m.paid)}</td>
    <td className={`${td} font-bold ${m.due > 0 ? P.amber : P.green}`} dir="ltr">{money(m.due)}</td></>);

  return (
    <div className={`p-4 sm:p-6 max-w-6xl mx-auto flex flex-col gap-4 ${P.root}`} dir={isRTL ? "rtl" : "ltr"} data-testid="ec-page">
      <div><h1 className="text-2xl font-black">{t("Service-center customers", "عملاء مراكز الصيانة")}</h1>
        <p className={`text-xs mt-1 ${P.muted}`}>{t("Invoices and payments belong to the center; each invoice can be linked to the center's own customer for reporting.", "الفاتورة والدفع على المركز، ويمكن ربط كل فاتورة بعميل المركز لأغراض التقارير.")}</p></div>
      <div className="flex gap-2 flex-wrap" role="tablist">
        {([["center", "Report by center", "تقرير بحسب المركز"], ["customer", "Report by customer", "تقرير بحسب العميل"], ["manage", "Customers register", "سجل العملاء"]] as const).map(([k, en, ar]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)} data-testid={`ec-tab-${k}`}
            className={`h-10 px-5 rounded-xl text-sm border ${tab === k ? "bg-blue-600 border-blue-600 text-white font-bold" : `${P.line} ${P.soft} ${P.hover}`}`}>{t(en, ar)}</button>))}
      </div>
      {err && <div role="alert" className={`rounded-xl border p-3 text-sm ${P.redBox}`}>{err}</div>}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-2 items-end">
        {tab !== "manage" && <>
          <label className="flex flex-col gap-1 text-xs font-medium">{t("From", "من")}<DatePicker className={inp} value={from} onChange={(e) => setFrom(e.target.value)} /></label>
          <label className="flex flex-col gap-1 text-xs font-medium">{t("To", "إلى")}<DatePicker className={inp} value={to} onChange={(e) => setTo(e.target.value)} /></label></>}
        <label className="flex flex-col gap-1 text-xs font-medium">{t("Center", "المركز")}
          <SearchSelect<number> value={centerId} onChange={(v) => setCenterId(v === "" ? "" : Number(v))} className={`${inp} flex items-center justify-between gap-2 text-start`} emptyLabel={t("All centers", "كل المراكز")} testId="ec-center" options={centers.map((c) => ({ value: c.id, label: c.name }))} /></label>
        <label className="flex flex-col gap-1 text-xs font-medium col-span-2 md:col-span-1">{t("Search", "بحث")}
          <span className="relative"><Search size={15} className={`absolute top-3.5 ${isRTL ? "right-3" : "left-3"} ${P.muted}`} />
            <input className={`${inp} w-full ${isRTL ? "pr-9" : "pl-9"}`} value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Name, phone, vehicle…", "الاسم، الهاتف، السيارة…")} data-testid="ec-search" /></span></label>
        {tab !== "manage" && <button type="button" onClick={exportCsv} className={`h-11 rounded-xl border ${P.line2} ${P.hover} text-sm inline-flex items-center justify-center gap-2`}><Download size={16} />{t("Export CSV", "تصدير CSV")}</button>}
      </div>
      {loading && <div className={`flex items-center gap-2 text-sm ${P.muted}`}><Loader2 className="animate-spin" size={16} />{t("Loading…", "جارٍ التحميل…")}</div>}
      {!loading && !org && <p className={`text-sm ${P.amber}`}>{t("The current branch is not linked to a company.", "الفرع الحالي غير مرتبط بشركة.")}</p>}

      {!loading && tab === "center" && (
        <div className="flex flex-col gap-3" data-testid="ec-by-center">
          {!byCenter.length && <p className={`text-sm text-center py-8 ${P.muted}`}>{t("No invoices in this period.", "لا فواتير في هذه الفترة.")}</p>}
          {byCenter.map((c) => (
            <section key={c.partyId} className={`rounded-2xl border ${P.line} ${P.card} overflow-x-auto`}>
              <table className="w-full text-sm min-w-[560px]"><thead><tr className={`border-b ${P.line}`}>
                <th className={th}>{t("Center / customer", "المركز / العميل")}</th><th className={th}>{t("Invoices", "الفواتير")}</th><th className={th}>{t("Total", "الإجمالي")}</th><th className={th}>{t("Paid", "المدفوع")}</th><th className={th}>{t("Due", "المتبقي")}</th></tr></thead>
              <tbody>
                <tr className="font-black"><td className={td}>{c.name}</td><Cell m={c} /></tr>
                {c.customers.map((k) => <tr key={k.id} className={`border-t ${P.line}`}><td className={`${td} ${P.soft}`}>↳ {k.name}</td><Cell m={k} /></tr>)}
                {c.unassigned.count > 0 && <tr className={`border-t ${P.line}`}><td className={`${td} ${P.muted}`}>↳ {t("(not linked to a customer)", "(غير مرتبطة بعميل)")}</td><Cell m={c.unassigned} /></tr>}
              </tbody></table>
            </section>))}
        </div>)}

      {!loading && tab === "customer" && (
        <section className={`rounded-2xl border ${P.line} ${P.card} overflow-x-auto`} data-testid="ec-by-customer">
          <table className="w-full text-sm min-w-[720px]"><thead><tr className={`border-b ${P.line}`}>
            <th className={th}>{t("Customer", "العميل")}</th><th className={th}>{t("Center", "المركز")}</th><th className={th}>{t("Phone", "الهاتف")}</th><th className={th}>{t("Vehicle", "السيارة")}</th>
            <th className={th}>{t("Invoices", "الفواتير")}</th><th className={th}>{t("Total", "الإجمالي")}</th><th className={th}>{t("Paid", "المدفوع")}</th><th className={th}>{t("Due", "المتبقي")}</th></tr></thead>
          <tbody>
            {!byEnd.length && <tr><td colSpan={8} className={`p-6 text-center ${P.muted}`}>{t("No linked invoices in this period.", "لا فواتير مرتبطة بعملاء في هذه الفترة.")}</td></tr>}
            {byEnd.map((g) => <tr key={g.id} className={`border-t ${P.line}`}><td className={`${td} font-bold`}>{g.name}</td><td className={td}>{g.centerName}</td><td className={td} dir="ltr">{g.phone ?? "—"}</td><td className={td}>{g.vehicle ?? "—"}</td><Cell m={g} /></tr>)}
          </tbody></table>
        </section>)}

      {!loading && tab === "manage" && org && <Register orgId={org.id} centers={centers} ends={ends} q={q} centerId={centerId} onChanged={load} />}
    </div>
  );
}

function Register({ orgId, centers, ends, q, centerId, onChanged }: { orgId: number; centers: GLParty[]; ends: EndCustomer[]; q: string; centerId: number | ""; onChanged: () => Promise<void> }) {
  const { t } = useLang(); const P = usePalette(); const inp = inpOf(P);
  const [open, setOpen] = useState<null | { id?: number; partyId: number | ""; d: EndCustomerDraft; active: boolean }>(null);
  const [touched, setTouched] = useState(false); const [busy, setBusy] = useState(false); const [msg, setMsg] = useState<string | null>(null);
  const shown = useMemo(() => ends.filter((e) => (centerId === "" || e.party_id === centerId) && matchesEndCustomer(q, e)), [ends, q, centerId]);
  const names = useMemo(() => new Map(centers.map((c) => [c.id, c.name])), [centers]);
  const errs = open ? validateEndDraft(open.d, ends.filter((e) => e.party_id === open.partyId), open.id) : {};
  const save = async () => {
    if (!open) return; setTouched(true);
    if (open.partyId === "" || Object.keys(errs).length) return;
    setBusy(true);
    const r = open.id ? await API.updateEndCustomer(open.id, open.d, open.active) : await API.createEndCustomer(orgId, open.partyId, open.d);
    setBusy(false);
    if (!r.ok) { setMsg(r.notInstalled ? t("Not installed in the database yet.", "غير مُركَّب في قاعدة البيانات بعد.") : r.error); return; }
    setOpen(null); setTouched(false); setMsg(null); await onChanged();
  };
  const fe = (k: "name" | "phone") => (touched && errs[k] ? <span role="alert" className={`text-xs ${P.red}`}>{t(errs[k]!.en, errs[k]!.ar)}</span> : null);
  const set = (p: Partial<EndCustomerDraft>) => setOpen((o) => (o ? { ...o, d: { ...o.d, ...p } } : o));
  return (
    <div className="flex flex-col gap-3" data-testid="ec-register">
      <div className="flex justify-end"><button type="button" onClick={() => { setTouched(false); setMsg(null); setOpen({ partyId: centerId, d: EMPTY_END_DRAFT, active: true }); }} className="h-11 px-5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-sm inline-flex items-center gap-2" data-testid="ec-add"><Plus size={18} />{t("Add customer", "إضافة عميل")}</button></div>
      {!shown.length && <p className={`text-sm text-center py-8 ${P.muted}`}>{t("No customers yet.", "لا عملاء بعد.")}</p>}
      {shown.map((e) => (
        <article key={e.id} className={`rounded-2xl border ${P.line} ${P.card} p-4 flex items-center justify-between gap-3 flex-wrap ${e.is_active ? "" : "opacity-60"}`}>
          <div><b>{e.name}</b> <span className={`text-xs ${P.muted}`}>— {names.get(e.party_id) ?? `#${e.party_id}`}</span>
            <div className={`text-xs ${P.muted}`}><span dir="ltr">{e.phone ?? "—"}</span> · {e.vehicle ?? "—"}{!e.is_active && ` · ${t("Disabled", "معطّل")}`}</div></div>
          <button type="button" onClick={() => { setTouched(false); setMsg(null); setOpen({ id: e.id, partyId: e.party_id, d: { name: e.name, phone: e.phone ?? "", vehicle: e.vehicle ?? "", notes: e.notes ?? "" }, active: e.is_active }); }} className={`h-10 px-4 rounded-xl border ${P.line2} ${P.hover} text-sm`}>{t("Edit", "تعديل")}</button>
        </article>))}
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true">
          <div className={`w-full max-w-md max-h-[92vh] overflow-y-auto rounded-2xl border ${P.line} ${P.dlg} ${P.root} p-5 flex flex-col gap-3`}>
            <h2 className="text-lg font-black">{open.id ? t("Edit customer", "تعديل العميل") : t("Add customer", "إضافة عميل")}</h2>
            <label className="flex flex-col gap-1 text-sm font-medium">{t("Service center", "مركز الصيانة")} *
              <SearchSelect<number> disabled={!!open.id} value={open.partyId} onChange={(v) => setOpen({ ...open, partyId: v === "" ? "" : Number(v) })} className={`${inp} flex items-center justify-between gap-2 text-start`} emptyLabel={t("— Select —", "— اختر —")} testId="ec-f-center" options={centers.map((c) => ({ value: c.id, label: c.name }))} />
              {touched && open.partyId === "" && <span role="alert" className={`text-xs ${P.red}`}>{t("Select the center", "اختر المركز")}</span>}</label>
            <label className="flex flex-col gap-1 text-sm font-medium">{t("Customer name", "اسم العميل")} *<input className={inp} value={open.d.name} onChange={(e) => set({ name: e.target.value })} data-testid="ec-f-name" />{fe("name")}</label>
            <label className="flex flex-col gap-1 text-sm font-medium">{t("Phone", "الهاتف")}<input className={inp} dir="ltr" value={open.d.phone} onChange={(e) => set({ phone: e.target.value })} />{fe("phone")}</label>
            <label className="flex flex-col gap-1 text-sm font-medium">{t("Vehicle / plate", "السيارة / اللوحة")}<input className={inp} value={open.d.vehicle} onChange={(e) => set({ vehicle: e.target.value })} /></label>
            <label className="flex flex-col gap-1 text-sm font-medium">{t("Notes", "ملاحظات")}<input className={inp} value={open.d.notes} onChange={(e) => set({ notes: e.target.value })} /></label>
            {open.id && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={open.active} onChange={(e) => setOpen({ ...open, active: e.target.checked })} />{t("Active", "نشط")}</label>}
            {msg && <div role="alert" className={`rounded-xl border p-2 text-sm ${P.redBox}`}>{msg}</div>}
            <div className="flex gap-2 justify-end pt-1">
              <button type="button" onClick={() => setOpen(null)} className={`h-11 px-5 rounded-xl border ${P.line2} ${P.hover} text-sm`}>{t("Cancel", "إلغاء")}</button>
              <button type="button" onClick={() => void save()} disabled={busy} className="h-11 px-6 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white font-bold text-sm" data-testid="ec-save">{busy ? t("Saving…", "جارٍ الحفظ…") : t("Save", "حفظ")}</button>
            </div>
          </div>
        </div>)}
    </div>
  );
}
