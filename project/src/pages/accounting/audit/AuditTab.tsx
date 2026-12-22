// =============================================================
// src/pages/accounting/audit/AuditTab.tsx
// سجل التدقيق: من فعل ماذا ومتى على القيود والفترات. قراءة فقط، فلاتر (فترة/إجراء/مستخدم) + بحث ذكي،
// تفصيل قبل/بعد لكل تعديل، تصدير Excel. ثنائي اللغة RTL/LTR، فاتح/داكن.
// =============================================================
import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import * as XLSX from "xlsx";
import { ChevronDown, ChevronUp, Download, Loader2, RefreshCw, ScrollText, Search } from "lucide-react";
import DatePicker from "../../../components/ui/DatePicker";
import { useLang } from "../../../context/LanguageContext";
import { smartMatch } from "../../lib/smartSearch";
import { fetchUserNames } from "../journal/journalApi";
import { fetchActors, fetchAuditPage, fetchEntries, PAGE } from "./auditApi";
import { ACTION_LABEL, actionLabel, actionTone, amountOf, diffUpdate, fmtRiyadh, jvRef, linesOf, summaryOf, type AuditRow, type EntryInfo, type Tone } from "./auditLogic";

type Props = { org: { id: number; name: string }; accounts: { id: number; code: string; name: string; name_en?: string | null }[]; onOpenEntry?: (entryId: number) => void };
const pad = (n: number) => String(n).padStart(2, "0");
const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const TONE: Record<Tone, string> = { good: "text-emerald-300 border-emerald-500/40 bg-emerald-500/10", warn: "text-amber-300 border-amber-500/40 bg-amber-500/10", bad: "text-red-300 border-red-500/40 bg-red-500/10", info: "text-sky-300 border-sky-500/40 bg-sky-500/10" };
const fmt = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function AuditTab({ org, accounts, onOpenEntry }: Props) {
  const { t, isRTL } = useLang(); const dir = isRTL ? "rtl" : "ltr";
  const today = useMemo(() => iso(new Date()), []);
  const [from, setFrom] = useState(() => { const d = new Date(); d.setDate(d.getDate() - 30); return iso(d); });
  const [to, setTo] = useState(today);
  const [action, setAction] = useState(""); const [actor, setActor] = useState(""); const [q, setQ] = useState("");
  const [rows, setRows] = useState<AuditRow[]>([]); const [total, setTotal] = useState(0);
  const [entries, setEntries] = useState<Map<number, EntryInfo>>(new Map());
  const [names, setNames] = useState<Record<string, string>>({});
  const [actors, setActors] = useState<{ id: string; name: string }[]>([]);
  const [loading, setLoading] = useState(false); const [err, setErr] = useState("");
  const [open, setOpen] = useState<number | null>(null);

  const acct = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);
  const acctLabel = (id: number) => { const a = acct.get(id); return a ? `${a.code} ${isRTL ? a.name : a.name_en || a.name}` : `#${id}`; };
  const refOf = useCallback((id: number | null) => (id == null ? "" : jvRef(entries.get(id))), [entries]);

  const enrich = useCallback(async (list: AuditRow[]) => {
    const ids = list.flatMap((r) => { const rv = r.action === "reverse" && r.after_data && typeof r.after_data === "object" ? Number((r.after_data as Record<string, unknown>).reversal_entry) : NaN; return [r.entry_id, Number.isFinite(rv) ? rv : null]; }).filter((x): x is number => x != null);
    const [em, nm] = await Promise.all([fetchEntries(ids), fetchUserNames(list.map((r) => r.actor).filter(Boolean) as string[])]);
    setEntries((p) => new Map([...p, ...em])); setNames((p) => ({ ...p, ...nm }));
  }, []);

  const load = useCallback(async () => {
    setLoading(true); setErr(""); setOpen(null);
    const r = await fetchAuditPage(org.id, { from, to, action, actor }, 0);
    if (r.error) { setErr(r.error); setRows([]); setTotal(0); setLoading(false); return; }
    setRows(r.rows); setTotal(r.total); await enrich(r.rows); setLoading(false);
  }, [org.id, from, to, action, actor, enrich]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { void fetchActors(org.id).then(setActors); }, [org.id]);

  const more = async () => {
    setLoading(true); const r = await fetchAuditPage(org.id, { from, to, action, actor }, rows.length);
    if (r.error) setErr(r.error); else { setRows((p) => [...p, ...r.rows]); await enrich(r.rows); }
    setLoading(false);
  };

  const nameOf = (r: AuditRow) => (r.actor ? names[r.actor] || r.actor.slice(0, 8) : t("System", "النظام"));
  const textOf = useCallback((r: AuditRow) => { const e = r.entry_id != null ? entries.get(r.entry_id) : undefined; return [jvRef(e), e?.description || "", r.reason || "", r.actor ? names[r.actor] || "" : "", ACTION_LABEL[r.action]?.join(" ") || r.action, summaryOf(r, isRTL, refOf)].join(" "); }, [entries, names, isRTL, refOf]);
  const shown = useMemo(() => (q.trim() ? rows.filter((r) => smartMatch(q, textOf(r))) : rows), [rows, q, textOf]);

  const exportXlsx = () => {
    const data = shown.map((r) => { const e = r.entry_id != null ? entries.get(r.entry_id) : undefined; return { [t("Time (Riyadh)", "الوقت (الرياض)")]: fmtRiyadh(r.at), [t("User", "المستخدم")]: nameOf(r), [t("Action", "الإجراء")]: actionLabel(r.action, isRTL), [t("Entry", "القيد")]: jvRef(e), [t("Description", "البيان")]: e?.description || "", [t("Amount", "المبلغ")]: amountOf(r) ?? "", [t("Details", "التفاصيل")]: summaryOf(r, isRTL, refOf), [t("Reason", "السبب")]: r.reason || "" }; });
    const ws = XLSX.utils.json_to_sheet(data); ws["!cols"] = [{ wch: 17 }, { wch: 22 }, { wch: 16 }, { wch: 15 }, { wch: 34 }, { wch: 12 }, { wch: 40 }, { wch: 30 }];
    if (data.length) ws["!autofilter"] = { ref: ws["!ref"] as string };
    ws["!views"] = [{ rightToLeft: isRTL }] as unknown as XLSX.WorkSheet["!views"];
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "Audit"); XLSX.writeFile(wb, `audit-log-${from}_${to}.xlsx`);
  };

  const Detail = ({ r }: { r: AuditRow }) => {
    if (r.action === "update") {
      const d = diffUpdate(r.before_data, r.after_data);
      return (<div className="space-y-2" data-testid="audit-detail">
        {d.header.length > 0 && <div><div className="text-[11px] font-bold text-slate-300 mb-1">{t("Header changes", "تغييرات الرأس")}</div>
          <table className="text-xs"><tbody>{d.header.map((h) => <tr key={h.field}><td className="pe-3 text-slate-400">{h.field}</td><td className="pe-2 text-red-300 line-through" dir="ltr">{h.before || "—"}</td><td className="text-emerald-300" dir="ltr">{h.after || "—"}</td></tr>)}</tbody></table></div>}
        {(d.removed.length > 0 || d.added.length > 0) && <div><div className="text-[11px] font-bold text-slate-300 mb-1">{t("Line changes", "تغييرات الأسطر")} ({fmt(d.debitBefore)} → {fmt(d.debitAfter)})</div>
          <table className="text-xs w-full"><tbody>
            {d.removed.map((l, i) => <tr key={`r${i}`} className="text-red-300"><td className="pe-2 font-bold">−</td><td className="pe-3">{acctLabel(l.account_id)}</td><td className="pe-3 font-mono" dir="ltr">{l.debit ? fmt(l.debit) : ""}</td><td className="font-mono" dir="ltr">{l.credit ? fmt(l.credit) : ""}</td></tr>)}
            {d.added.map((l, i) => <tr key={`a${i}`} className="text-emerald-300"><td className="pe-2 font-bold">+</td><td className="pe-3">{acctLabel(l.account_id)}</td><td className="pe-3 font-mono" dir="ltr">{l.debit ? fmt(l.debit) : ""}</td><td className="font-mono" dir="ltr">{l.credit ? fmt(l.credit) : ""}</td></tr>)}
          </tbody></table></div>}
        {d.header.length === 0 && d.removed.length === 0 && d.added.length === 0 && <p className="text-xs text-slate-400">{t("Saved with no change.", "حُفظ دون تغيير.")}</p>}
      </div>);
    }
    const ls = linesOf(r.action === "delete_draft" ? r.before_data : r.after_data);
    if (ls.length) return (<table className="text-xs w-full" data-testid="audit-detail"><tbody>{ls.map((l, i) => <tr key={i} className="text-slate-200"><td className="pe-3">{acctLabel(l.account_id)}</td><td className="pe-3 font-mono" dir="ltr">{l.debit ? fmt(l.debit) : ""}</td><td className="pe-3 font-mono" dir="ltr">{l.credit ? fmt(l.credit) : ""}</td><td className="text-slate-400">{l.note || ""}</td></tr>)}</tbody></table>);
    return <p className="text-xs text-slate-400" data-testid="audit-detail">{summaryOf(r, isRTL, refOf) || t("No further details.", "لا تفاصيل إضافية.")}</p>;
  };

  const sel = "bg-slate-950 border border-slate-700 rounded-xl text-white px-3 py-2 text-sm outline-none focus:border-blue-500";
  return (
    <div dir={dir} className="space-y-4" data-testid="audit-tab">
      <div className="flex flex-wrap items-center gap-3">
        <span className="w-9 h-9 rounded-xl bg-blue-500/10 flex items-center justify-center text-blue-400"><ScrollText size={18} /></span>
        <div className="flex-1 min-w-[200px]"><h2 className="font-bold text-white">{t("Audit log", "سجل التدقيق")}</h2><p className="text-[11px] text-slate-400">{t("Who created, edited, posted, reversed or closed what — and when. Read-only and cannot be edited.", "من أنشأ أو عدّل أو رحّل أو عكس أو أقفل ماذا — ومتى. للعرض فقط ولا يمكن تعديله.")}</p></div>
        <button type="button" onClick={exportXlsx} disabled={!shown.length} data-testid="audit-export" className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs disabled:opacity-50"><Download size={14} />{t("Excel", "إكسل")}</button>
        <button type="button" onClick={() => void load()} disabled={loading} data-testid="audit-reload" className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 font-bold text-xs disabled:opacity-50">{loading ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}{t("Refresh", "تحديث")}</button>
      </div>

      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3 flex flex-wrap items-end gap-3">
        <div><label className="block text-[11px] font-bold text-slate-300 mb-1">{t("From", "من")}</label><DatePicker value={from} max={to} onChange={(e) => setFrom(e.target.value)} className="bg-slate-950 border border-slate-700 rounded-xl text-white px-3 py-2 text-sm" /></div>
        <div><label className="block text-[11px] font-bold text-slate-300 mb-1">{t("To", "إلى")}</label><DatePicker value={to} min={from} onChange={(e) => setTo(e.target.value)} className="bg-slate-950 border border-slate-700 rounded-xl text-white px-3 py-2 text-sm" /></div>
        <div><label className="block text-[11px] font-bold text-slate-300 mb-1">{t("Action", "الإجراء")}</label>
          <select value={action} onChange={(e) => setAction(e.target.value)} data-testid="audit-action" className={sel}><option value="">{t("All", "الكل")}</option>{Object.keys(ACTION_LABEL).map((a) => <option key={a} value={a}>{actionLabel(a, isRTL)}</option>)}</select></div>
        <div><label className="block text-[11px] font-bold text-slate-300 mb-1">{t("User", "المستخدم")}</label>
          <select value={actor} onChange={(e) => setActor(e.target.value)} data-testid="audit-actor" className={sel}><option value="">{t("All", "الكل")}</option>{actors.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></div>
        <div className="relative flex-1 min-w-[200px]"><Search size={14} className="absolute top-1/2 -translate-y-1/2 start-3 text-slate-500" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Search entry no., description, user, reason…", "ابحث برقم القيد أو البيان أو المستخدم أو السبب…")} data-testid="audit-search" aria-label={t("Search", "بحث")} className="w-full bg-slate-950 border border-slate-700 rounded-xl text-white ps-9 pe-3 py-2 text-sm outline-none focus:border-blue-500" /></div>
      </div>

      {err && <p className="text-sm text-red-300" data-testid="audit-err">{t("Could not load data", "تعذّر تحميل البيانات")}: {err}</p>}
      <p className="text-[11px] text-slate-400" data-testid="audit-count">{t(`Showing ${shown.length} of ${total} records`, `عرض ${shown.length} من ${total} سجل`)}</p>

      <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-x-auto">
        <table className="w-full text-xs min-w-[760px]"><thead><tr className="bg-slate-800/50 text-slate-300"><th className="px-3 py-2 text-start">{t("Time", "الوقت")}</th><th className="px-3 py-2 text-start">{t("User", "المستخدم")}</th><th className="px-3 py-2 text-start">{t("Action", "الإجراء")}</th><th className="px-3 py-2 text-start">{t("Entry", "القيد")}</th><th className="px-3 py-2 text-end">{t("Amount", "المبلغ")}</th><th className="px-3 py-2 text-start">{t("Details / reason", "التفاصيل / السبب")}</th><th className="px-2 py-2" /></tr></thead>
          <tbody className="divide-y divide-slate-800">
            {shown.length === 0 && <tr><td colSpan={7} className="px-3 py-6 text-center text-slate-400" data-testid="audit-empty">{loading ? t("Loading…", "جارٍ التحميل…") : t("No records in this range.", "لا توجد سجلات في هذه الفترة.")}</td></tr>}
            {shown.map((r) => { const e = r.entry_id != null ? entries.get(r.entry_id) : undefined; const amt = amountOf(r); const isOpen = open === r.id; return (
              <Fragment key={r.id}>
                <tr data-testid="audit-row" data-action={r.action} className="hover:bg-slate-800/40 cursor-pointer" onClick={() => setOpen(isOpen ? null : r.id)}>
                  <td className="px-3 py-2 font-mono text-slate-300 whitespace-nowrap" dir="ltr">{fmtRiyadh(r.at)}</td>
                  <td className="px-3 py-2 text-slate-100">{nameOf(r)}</td>
                  <td className="px-3 py-2"><span className={`inline-flex text-[11px] font-bold border rounded-full px-2 py-0.5 ${TONE[actionTone(r.action)]}`}>{actionLabel(r.action, isRTL)}</span></td>
                  <td className="px-3 py-2">{r.entry_id != null ? (onOpenEntry ? <button type="button" onClick={(ev) => { ev.stopPropagation(); onOpenEntry(r.entry_id as number); }} className="font-mono text-blue-300 hover:underline" dir="ltr">{jvRef(e) || `#${r.entry_id}`}</button> : <span className="font-mono text-slate-100" dir="ltr">{jvRef(e) || `#${r.entry_id}`}</span>) : <span className="text-slate-500">—</span>}{e?.description && <div className="text-[11px] text-slate-400 max-w-[220px] truncate">{e.description}</div>}</td>
                  <td className="px-3 py-2 text-end font-mono text-slate-100" dir="ltr">{amt != null ? fmt(amt) : ""}</td>
                  <td className="px-3 py-2 text-slate-300"><div>{summaryOf(r, isRTL, refOf)}</div>{r.reason && <div className="text-[11px] text-slate-400">{r.reason}</div>}</td>
                  <td className="px-2 py-2 text-slate-400">{isOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}</td>
                </tr>
                {isOpen && <tr><td colSpan={7} className="px-4 py-3 bg-slate-950/60"><Detail r={r} /></td></tr>}
              </Fragment>); })}
          </tbody></table>
      </div>
      {rows.length < total && <div className="text-center"><button type="button" onClick={() => void more()} disabled={loading} data-testid="audit-more" className="px-5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-bold disabled:opacity-50">{loading ? <Loader2 size={13} className="animate-spin inline" /> : t(`Load ${Math.min(PAGE, total - rows.length)} more`, `تحميل ${Math.min(PAGE, total - rows.length)} أخرى`)}</button></div>}
    </div>
  );
}
