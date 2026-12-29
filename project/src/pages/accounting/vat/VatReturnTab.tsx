// =============================================================
// src/pages/accounting/vat/VatReturnTab.tsx
// إقرار ضريبة القيمة المضافة (نموذج الهيئة) من القيود المرحّلة، مع إدخال يدوي للبنود غير المميَّزة في القيد،
// تنبيهات المطابقة، تفاصيل القيود مع بحث ذكي، وتصدير Excel. الخانات اليدوية تُحفظ على الخادم (مُدقَّقة وتُقفل مع إقفال الفترة).
// ثنائي اللغة RTL/LTR ويعمل في الوضعين الفاتح والداكن.
// =============================================================
import { useCallback, useEffect, useMemo, useState } from "react";
import * as XLSX from "xlsx";
import { AlertTriangle, Download, Loader2, Lock, Percent, RefreshCw, Search } from "lucide-react";
import DatePicker from "../../../components/ui/DatePicker";
import { useLang } from "../../../context/LanguageContext";
import { smartMatch } from "../../lib/smartSearch";
import type { GLAccount } from "../../lib/accountingDb";
import { fetchLock } from "../period/periodApi";
import { loadVatPeriod, resolveVatAccounts } from "./vatApi";
import { fetchManualRow, saveManualRow } from "./vatManualApi";
import { manualEqual, periodLocked, shouldMigrate, toManual } from "./vatManualLogic";
import { buildReturn, classifyEntries, EMPTY_MANUAL, presetRange, r2, splitCorrected, type EntryVat, type Manual, type Row3 } from "./vatLogic";

const fmt = (n: number) => (Math.round((Number(n) || 0) * 100) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const todayLocal = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const toNum = (s: string): number => { const n = Number(String(s).replace(/[,\s٬]/g, "").replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))); return Number.isFinite(n) ? n : 0; };
const mKey = (org: number, from: string, to: string) => `vatreturn:${org}:${from}:${to}`;
// القيم القديمة المحفوظة في المتصفح: تُقرأ مرة واحدة للنقل إلى الخادم ثم تُحذف.
const loadLegacy = (k: string): Manual => { try { const v = localStorage.getItem(k); return v ? toManual(JSON.parse(v)) : EMPTY_MANUAL; } catch { return EMPTY_MANUAL; } };
const clearLegacy = (k: string): void => { try { localStorage.removeItem(k); } catch { /* غير متاح */ } };
const riyadh = (iso: string): string => { try { return new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Riyadh", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso)).replace(",", ""); } catch { return iso; } };

type Props = { org: { id: number; name: string }; accounts: GLAccount[]; onOpenPeriod?: () => void };
type Filter = "all" | "issues" | "novat" | "orphan" | "wrong";
type Rows = { key: string; no: string; ar: string; en: string; r: Row3; manual?: { amount?: keyof Manual; vat?: keyof Manual }; bold?: boolean };

export default function VatReturnTab({ org, accounts, onOpenPeriod }: Props) {
  const { t, isRTL } = useLang(); const dir = isRTL ? "rtl" : "ltr";
  const today = todayLocal();
  const [range, setRange] = useState(() => presetRange("lastQuarter", today));
  const [entries, setEntries] = useState<EntryVat[]>([]);
  const [prior, setPrior] = useState(0);
  const [lock, setLock] = useState<string | null>(null);
  const [manual, setManual] = useState<Manual>(EMPTY_MANUAL);
  const [savedAt, setSavedAt] = useState<string | null>(null); const [saveMsg, setSaveMsg] = useState<{ ok: boolean; text: string } | null>(null); const [saving, setSaving] = useState(false);
  const [corrected, setCorrected] = useState({ pairs: 0, entries: 0 }); const [ledgerEnd, setLedgerEnd] = useState(0);
  const [loading, setLoading] = useState(false); const [err, setErr] = useState("");
  const [q, setQ] = useState(""); const [filter, setFilter] = useState<Filter>("all");
  const key = mKey(org.id, range.from, range.to);

  const load = useCallback(async () => {
    setLoading(true); setErr("");
    const vat = await resolveVatAccounts(org.id, accounts);
    const [d, lk, mr] = await Promise.all([loadVatPeriod(org.id, range.from, range.to, vat), fetchLock(org.id), fetchManualRow(org.id, range.from, range.to)]);
    if (d.error) { setErr(d.error); setLoading(false); return; }
    if (mr.error) { setErr(mr.error); setLoading(false); return; }
    const sp = splitCorrected(classifyEntries(d.entries, d.lines, accounts, vat), d.entries);
    setEntries(sp.kept); setCorrected({ pairs: sp.pairs, entries: sp.excluded.length }); setLedgerEnd(r2(d.prior + d.periodNet)); setPrior(d.prior); setLock(lk); setSaveMsg(null);
    if (mr.row) { setManual(mr.row.data); setSavedAt(mr.row.updated_at); clearLegacy(key); }
    else {
      const legacy = loadLegacy(key); setSavedAt(null);
      if (shouldMigrate(false, legacy, periodLocked(range.from, lk))) {
        const s = await saveManualRow(org.id, range.from, range.to, legacy, "نقل من المتصفح / migrated from browser");
        if (s.data) { setManual(s.data); setSavedAt(new Date().toISOString()); clearLegacy(key); setSaveMsg({ ok: true, text: t("Values saved in this browser were moved to the server.", "نُقلت القيم المحفوظة في هذا المتصفح إلى الخادم.") }); } else { setManual(legacy); setSaveMsg({ ok: false, text: s.error ?? "" }); }
      } else setManual(legacy);
    }
    setLoading(false);
  }, [org.id, accounts, range.from, range.to, key]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void load(); }, [load]);

  const locked = periodLocked(range.from, lock);
  const setM = (k: keyof Manual, v: string) => {
    const next = { ...manual, [k]: toNum(v) }; if (manualEqual(next, manual) || locked) return;
    setManual(next); setSaving(true); setSaveMsg(null);
    void saveManualRow(org.id, range.from, range.to, next).then((s) => {
      setSaving(false);
      if (s.data) { setManual(s.data); setSavedAt(new Date().toISOString()); setSaveMsg({ ok: true, text: t("Saved", "تم الحفظ") }); }
      else { setManual(manual); setSaveMsg({ ok: false, text: s.error ?? t("Save failed", "تعذّر الحفظ") }); }
    });
  };
  const ret = useMemo(() => buildReturn(entries, manual, prior), [entries, manual, prior]);

  const sales: Rows[] = [
    { key: "b1", no: "1", ar: "مبيعات خاضعة للنسبة الأساسية (15%)", en: "Standard-rated sales (15%)", r: ret.b1 },
    { key: "b2", no: "2", ar: "مبيعات للمواطنين (خدمات صحية/تعليم أهلي)", en: "Sales to citizens (private health/education)", r: ret.b2, manual: { amount: "b2Amount", vat: "b2Vat" } },
    { key: "b3", no: "3", ar: "مبيعات محلية خاضعة للنسبة الصفرية", en: "Zero-rated domestic sales", r: ret.b3, manual: { amount: "b3Amount" } },
    { key: "b4", no: "4", ar: "الصادرات", en: "Exports", r: ret.b4, manual: { amount: "b4Amount" } },
    { key: "b5", no: "5", ar: "المبيعات المعفاة", en: "Exempt sales", r: ret.b5, manual: { amount: "b5Amount" } },
    { key: "b6", no: "6", ar: "إجمالي المبيعات", en: "Total sales", r: ret.b6, bold: true },
  ];
  const purch: Rows[] = [
    { key: "b7", no: "7", ar: "مشتريات محلية خاضعة للنسبة الأساسية (15%)", en: "Standard-rated domestic purchases (15%)", r: ret.b7 },
    { key: "b8", no: "8", ar: "استيرادات خاضعة للضريبة تُسدَّد في الجمارك", en: "Imports subject to VAT paid at customs", r: ret.b8, manual: { amount: "b8Amount", vat: "b8Vat" } },
    { key: "b9", no: "9", ar: "استيرادات تخضع للاحتساب العكسي", en: "Imports subject to reverse charge", r: ret.b9, manual: { amount: "b9Amount", vat: "b9Vat" } },
    { key: "b10", no: "10", ar: "مشتريات خاضعة للنسبة الصفرية", en: "Zero-rated purchases", r: ret.b10, manual: { amount: "b10Amount" } },
    { key: "b11", no: "11", ar: "مشتريات معفاة", en: "Exempt purchases", r: ret.b11, manual: { amount: "b11Amount" } },
    { key: "b12", no: "12", ar: "إجمالي المشتريات", en: "Total purchases", r: ret.b12, bold: true },
  ];

  const shown = useMemo(() => entries.filter((e) => {
    if (filter === "issues" && !e.flags.includes("rate")) return false;
    if (filter === "novat" && !e.flags.includes("no_vat_sale")) return false;
    if (filter === "orphan" && !e.vatOnly) return false;
    if (filter === "wrong" && !e.flags.includes("wrong_acct")) return false;
    return smartMatch(q, e.ref, e.date, e.type);
  }), [entries, filter, q]);

  const exportXlsx = () => {
    const head = [t("Box", "البند"), t("Description", "البيان"), t("Amount", "المبلغ"), t("Adjustments", "التعديلات"), t("VAT", "الضريبة")];
    const body = (rs: Rows[]) => rs.map((x) => [x.no, t(x.en, x.ar), x.r.amount, x.r.adj, x.r.vat]);
    const sumRows: (string | number)[][] = [
      ["13", t("Total VAT due (sales + reverse charge)", "إجمالي ضريبة المخرجات المستحقة"), "", "", ret.totalOutput], ["14", t("Total deductible input VAT", "إجمالي ضريبة المدخلات القابلة للخصم"), "", "", ret.totalInput],
      ["15", t("Corrections from previous periods", "تصحيحات فترات سابقة"), "", "", ret.corrections], ["16", t("Net VAT for this period", "صافي ضريبة الفترة"), "", "", ret.netThisPeriod],
      ["17", t("Balance before the period (ledger)", "رصيد ما قبل الفترة (من الأستاذ)"), "", "", ret.priorBalance], ["18", t("Net due / (credit)", "الصافي المستحق / (الرصيد الدائن)"), "", "", ret.netDue],
    ];
    const ws = XLSX.utils.aoa_to_sheet([[`${org.name} — ${t("VAT return", "إقرار ضريبة القيمة المضافة")}`], [`${range.from} → ${range.to}`], [], [t("Sales", "المبيعات")], head, ...body(sales), [], [t("Purchases", "المشتريات")], head, ...body(purch), [], ...sumRows]);
    ws["!cols"] = [{ wch: 8 }, { wch: 56 }, { wch: 16 }, { wch: 16 }, { wch: 16 }]; (ws as unknown as { "!views": unknown })["!views"] = [{ rightToLeft: isRTL }];
    const dh = [t("Entry", "القيد"), t("Date", "التاريخ"), t("Type", "النوع"), t("Sales base", "أساس المبيعات"), t("Sales adj.", "تعديلات المبيعات"), t("Output VAT", "ضريبة المخرجات"), t("Purchase base", "أساس المشتريات"), t("Purchase adj.", "تعديلات المشتريات"), t("Input VAT", "ضريبة المدخلات"), t("No-VAT sales", "مبيعات بلا ضريبة"), t("Notes", "ملاحظات")];
    const ds = XLSX.utils.aoa_to_sheet([dh, ...entries.map((e) => [e.ref, e.date, e.type, e.salesBase, e.salesAdj, e.outVat, e.purchBase, e.purchAdj, e.inVat, e.noVatSales, e.flags.join(" ")])]);
    ds["!cols"] = dh.map(() => ({ wch: 16 })); ds["!autofilter"] = { ref: `A1:K${entries.length + 1}` }; (ds as unknown as { "!views": unknown })["!views"] = [{ rightToLeft: isRTL }];
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, t("Return", "الإقرار")); XLSX.utils.book_append_sheet(wb, ds, t("Entries", "القيود")); XLSX.writeFile(wb, `vat-return_${range.from}_${range.to}.xlsx`);
  };

  const num = (n: number) => <span className={`font-mono ${n < 0 ? "text-red-300" : "text-slate-100"}`} dir="ltr">{fmt(n)}</span>;
  const inp = (k: keyof Manual | undefined, testid: string) => k ? <input inputMode="decimal" defaultValue={manual[k] ? String(manual[k]) : ""} key={`${key}-${k}-${loading}`} disabled={locked || saving} onBlur={(e) => setM(k, e.target.value)} data-testid={testid} aria-label={testid}
    className="w-28 bg-slate-950 border border-slate-700 rounded-lg text-white text-end px-2 py-1 font-mono text-xs outline-none focus:border-blue-500" dir="ltr" /> : null;
  const section = (title: string, rs: Rows[], tid: string) => (
    <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-x-auto" data-testid={tid}>
      <div className="px-4 py-2 text-xs font-bold text-slate-200 border-b border-slate-800">{title}</div>
      <table className="w-full text-xs min-w-[640px]"><thead><tr className="bg-slate-800/50 text-slate-300"><th className="px-3 py-2 text-start w-10">{t("Box", "البند")}</th><th className="px-3 py-2 text-start">{t("Description", "البيان")}</th><th className="px-3 py-2 text-end">{t("Amount", "المبلغ")}</th><th className="px-3 py-2 text-end">{t("Adjustments", "التعديلات")}</th><th className="px-3 py-2 text-end">{t("VAT", "الضريبة")}</th></tr></thead>
        <tbody className="divide-y divide-slate-800">{rs.map((x) => (
          <tr key={x.key} className={x.bold ? "bg-slate-800/40 font-bold" : ""} data-testid={`vat-${x.key}`}>
            <td className="px-3 py-2 font-mono text-slate-300" dir="ltr">{x.no}</td><td className="px-3 py-2 text-slate-100">{t(x.en, x.ar)}</td>
            <td className="px-3 py-2 text-end">{x.manual?.amount ? inp(x.manual.amount, `vat-in-${x.key}-amount`) : num(x.r.amount)}</td>
            <td className="px-3 py-2 text-end">{num(x.r.adj)}</td>
            <td className="px-3 py-2 text-end">{x.manual?.vat ? inp(x.manual.vat, `vat-in-${x.key}-vat`) : num(x.r.vat)}</td></tr>))}</tbody></table>
    </div>);

  const warn = (tid: string, text: string) => <p key={tid} className="flex items-start gap-2 text-xs text-amber-200 bg-amber-500/10 border border-amber-500/30 rounded-xl px-3 py-2" data-testid={tid}><AlertTriangle size={14} className="mt-0.5 shrink-0" />{text}</p>;

  return (
    <div dir={dir} className="space-y-4" data-testid="vat-tab">
      <div className="flex flex-wrap items-center gap-3">
        <span className="w-9 h-9 rounded-xl bg-violet-500/10 flex items-center justify-center text-violet-300"><Percent size={18} /></span>
        <div className="flex-1 min-w-[200px]"><h2 className="font-bold text-white">{t("VAT return", "إقرار ضريبة القيمة المضافة")}</h2><p className="text-[11px] text-slate-400">{t("Built from posted entries. Boxes the entries cannot distinguish are entered manually. Nothing is submitted or changed.", "مبني من القيود المرحّلة. البنود التي لا يميّزها القيد تُدخَل يدويًا. لا يُرسَل ولا يُعدَّل شيء.")}</p></div>
        <button type="button" onClick={exportXlsx} disabled={loading} data-testid="vat-export" className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs disabled:opacity-50"><Download size={14} />Excel</button>
        <button type="button" onClick={() => void load()} disabled={loading} data-testid="vat-reload" className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 font-bold text-xs disabled:opacity-50">{loading ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}{t("Refresh", "تحديث")}</button>
      </div>

      <div className="flex flex-wrap items-end gap-3 bg-slate-900 border border-slate-800 rounded-2xl p-3">
        <div><label className="block text-[11px] font-bold text-slate-300 mb-1">{t("From", "من")}</label><DatePicker value={range.from} max={range.to} onChange={(e) => setRange((r) => ({ ...r, from: e.target.value }))} className="bg-slate-950 border border-slate-700 rounded-xl text-white px-3 py-2 text-sm" /></div>
        <div><label className="block text-[11px] font-bold text-slate-300 mb-1">{t("To", "إلى")}</label><DatePicker value={range.to} min={range.from} onChange={(e) => setRange((r) => ({ ...r, to: e.target.value }))} className="bg-slate-950 border border-slate-700 rounded-xl text-white px-3 py-2 text-sm" /></div>
        <div className="flex flex-wrap gap-2">{([["month", "This month", "هذا الشهر"], ["lastMonth", "Last month", "الشهر الماضي"], ["quarter", "This quarter", "هذا الربع"], ["lastQuarter", "Last quarter", "الربع الماضي"]] as const).map(([k, en, ar]) => (
          <button key={k} type="button" onClick={() => setRange(presetRange(k, today))} data-testid={`vat-preset-${k}`} className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-bold">{t(en, ar)}</button>))}</div>
      </div>

      {(savedAt || saveMsg || locked) && (
        <p className={`text-[11px] rounded-xl px-3 py-2 border ${saveMsg && !saveMsg.ok ? "text-red-200 bg-red-500/10 border-red-500/30" : "text-slate-300 bg-slate-900 border-slate-800"}`} data-testid="vat-manual-status">
          {saving ? t("Saving…", "جارٍ الحفظ…") : saveMsg ? saveMsg.text : ""}{savedAt && !saving ? ` ${saveMsg ? "· " : ""}${t("Manual boxes last saved", "آخر حفظ للخانات اليدوية")}: ${riyadh(savedAt)}` : ""}
          {locked ? ` ${t("· Period is closed — manual boxes are read-only.", "· الفترة مغلقة — الخانات اليدوية للقراءة فقط.")}` : ""}
        </p>)}

      {err && <p className="text-sm text-red-300" data-testid="vat-err">{t("Could not load data", "تعذّر تحميل البيانات")}: {err}</p>}

      <div className="space-y-2">
        {ret.unallocated !== 0 && warn("vat-warn-unalloc", t(`${fmt(ret.noVatSales)} of sales carry no VAT in the entries; ${fmt(ret.unallocated)} is still unclassified. Enter it under zero-rated, exports, exempt or citizens (boxes 2–5).`, `مبيعات بلا ضريبة في القيود بمبلغ ${fmt(ret.noVatSales)}، وغير المصنَّف منها ${fmt(ret.unallocated)}. صنّفه في البنود 2–5 (مواطنون/صفرية/صادرات/معفاة).`))}
        {ret.outOfScopeCount > 0 && warn("vat-info-outofscope", t(`${ret.outOfScopeCount} staff-advance deduction/recovery entries (net ${fmt(ret.outOfScope)}) are outside the VAT scope and are not counted as sales without VAT.`, `${ret.outOfScopeCount} قيد خصم/تحصيل على سلف موظفين (صافي ${fmt(ret.outOfScope)}) خارج نطاق الضريبة ولا يُحتسب «مبيعات بلا ضريبة». راجعها في الجدول (علامة «خارج النطاق»).`))}
        {ret.excludedCount > 0 && warn("vat-warn-excluded", t(`${ret.excludedCount} entries touch the VAT accounts without a taxable base (e.g. VAT payments); net effect ${fmt(ret.excludedVat)} is excluded from the return.`, `${ret.excludedCount} قيد يمس حسابات الضريبة بلا أساس خاضع (مثل سداد الضريبة)؛ أثره الصافي ${fmt(ret.excludedVat)} مستبعد من الإقرار.`))}
        {ret.wrongAcctRefs.length > 0 && warn("vat-warn-wrong", t(`${ret.wrongAcctRefs.length} entries post VAT to the opposite VAT account (e.g. a sales return debited to input VAT): ${ret.wrongAcctRefs.slice(0, 6).join(", ")}${ret.wrongAcctRefs.length > 6 ? "…" : ""}. They are left out of the return lines; correct them with a reversal and a new entry.`, `${ret.wrongAcctRefs.length} قيد رُحِّلت ضريبته على حساب الجانب المقابل (مثل مرتجع مبيعات على ضريبة المدخلات): ${ret.wrongAcctRefs.slice(0, 6).join("، ")}${ret.wrongAcctRefs.length > 6 ? "…" : ""}. هي خارج بنود الإقرار؛ صحّحها بقيد عكسي وقيد جديد.`))}
        {ret.flagged > 0 && warn("vat-warn-rate", t(`${ret.flagged} entries have a VAT rate other than 15% — review them below.`, `${ret.flagged} قيد نسبة ضريبته تخالف 15% — راجعها في التفاصيل أدناه.`))}
        {!loading && corrected.entries > 0 && <p className="flex items-start gap-2 text-xs text-slate-300 bg-slate-900 border border-slate-800 rounded-xl px-3 py-2" data-testid="vat-corrected-note">{t(`${corrected.entries} entries (${corrected.pairs} entry/reversal pairs) were left out because each pair nets to zero — they are neither supplies nor returns.`, `استُبعد ${corrected.entries} قيدًا (${corrected.pairs} زوج قيد/عكس) لأن كل زوج يصافر نفسه — فهي ليست توريدات ولا مردودات.`)}</p>}
        {!loading && <p className={`text-xs rounded-xl px-3 py-2 border ${Math.abs(r2(ledgerEnd - ret.netDue)) < 0.005 ? "text-emerald-200 bg-emerald-500/10 border-emerald-500/30" : "text-slate-200 bg-slate-900 border-slate-700"}`} data-testid="vat-reconcile">{t(`Ledger VAT balance at period end: ${fmt(ledgerEnd)} · return net due: ${fmt(ret.netDue)} · difference: ${fmt(r2(ledgerEnd - ret.netDue))}${Math.abs(r2(ledgerEnd - ret.netDue)) < 0.005 ? " ✓" : " (excluded entries and manual items)"}`, `رصيد ضريبة الأستاذ بنهاية الفترة: ${fmt(ledgerEnd)} · صافي الإقرار: ${fmt(ret.netDue)} · الفرق: ${fmt(r2(ledgerEnd - ret.netDue))}${Math.abs(r2(ledgerEnd - ret.netDue)) < 0.005 ? " ✓" : " (قيود مستبعدة وبنود يدوية)"}`)}</p>}
        {!loading && (!lock || lock < range.to) && <p className="flex items-center gap-2 text-xs text-slate-300 bg-slate-900 border border-slate-800 rounded-xl px-3 py-2" data-testid="vat-lock-hint"><Lock size={14} className="text-slate-400" />{t("This period is not closed. Close it after filing so the figures cannot change.", "هذه الفترة غير مقفلة. أقفلها بعد تقديم الإقرار حتى لا تتغيّر الأرقام.")}{onOpenPeriod && <button type="button" onClick={onOpenPeriod} className="ms-auto text-blue-300 hover:underline font-bold">{t("Period closing", "إقفال الفترات")}</button>}</p>}
      </div>

      {section(t("Sales", "المبيعات"), sales, "vat-sales")}
      {section(t("Purchases", "المشتريات"), purch, "vat-purchases")}

      <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden" data-testid="vat-summary">
        <table className="w-full text-xs"><tbody className="divide-y divide-slate-800">
          <tr><td className="px-3 py-2 w-10 font-mono text-slate-300" dir="ltr">13</td><td className="px-3 py-2 text-slate-100">{t("Total VAT due (sales + reverse charge)", "إجمالي ضريبة المخرجات المستحقة")}</td><td className="px-3 py-2 text-end" data-testid="vat-total-out">{num(ret.totalOutput)}</td></tr>
          <tr><td className="px-3 py-2 font-mono text-slate-300" dir="ltr">14</td><td className="px-3 py-2 text-slate-100">{t("Total deductible input VAT", "إجمالي ضريبة المدخلات القابلة للخصم")}</td><td className="px-3 py-2 text-end" data-testid="vat-total-in">{num(ret.totalInput)}</td></tr>
          <tr><td className="px-3 py-2 font-mono text-slate-300" dir="ltr">15</td><td className="px-3 py-2 text-slate-100">{t("Corrections from previous periods (+/−)", "تصحيحات فترات سابقة (+/−)")}</td><td className="px-3 py-2 text-end">{inp("corrections", "vat-in-corrections")}</td></tr>
          <tr className="bg-slate-800/40 font-bold"><td className="px-3 py-2 font-mono text-slate-300" dir="ltr">16</td><td className="px-3 py-2 text-slate-100">{t("Net VAT for this period", "صافي ضريبة الفترة")}</td><td className="px-3 py-2 text-end" data-testid="vat-net">{num(ret.netThisPeriod)}</td></tr>
          <tr><td className="px-3 py-2 font-mono text-slate-300" dir="ltr">17</td><td className="px-3 py-2 text-slate-100">{t("Balance before the period (ledger: due +, credit −)", "رصيد ما قبل الفترة من الأستاذ (مستحق +، دائن −)")}</td><td className="px-3 py-2 text-end" data-testid="vat-prior">{num(ret.priorBalance)}</td></tr>
          <tr className="bg-slate-800/40 font-bold"><td className="px-3 py-2 font-mono text-slate-300" dir="ltr">18</td><td className="px-3 py-2 text-slate-100">{ret.netDue >= 0 ? t("Net VAT payable", "صافي الضريبة المستحقة السداد") : t("Net VAT credit (carried forward / refundable)", "رصيد دائن (يُرحَّل أو يُسترد)")}</td><td className="px-3 py-2 text-end" data-testid="vat-net-due">{num(ret.netDue)}</td></tr>
        </tbody></table>
      </div>

      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-bold text-sm text-white flex-1 min-w-[160px]">{t("Entries behind the return", "القيود المكوّنة للإقرار")} <span className="text-slate-400 font-mono text-xs" dir="ltr">({shown.length})</span></h3>
          {([["all", "All", "الكل"], ["issues", "Rate issues", "نسبة مخالفة"], ["novat", "Sales without VAT", "مبيعات بلا ضريبة"], ["orphan", "VAT without base", "ضريبة بلا أساس"], ["wrong", "Wrong VAT account", "حساب ضريبة خاطئ"]] as const).map(([k, en, ar]) => (
            <button key={k} type="button" onClick={() => setFilter(k)} data-testid={`vat-filter-${k}`} aria-pressed={filter === k} className={`px-3 py-1.5 rounded-xl text-xs font-bold border ${filter === k ? "bg-blue-600 border-blue-500 text-white" : "bg-slate-900 border-slate-700 text-slate-200 hover:bg-slate-800"}`}>{t(en, ar)}</button>))}
        </div>
        <div className="relative"><Search size={14} className="absolute top-1/2 -translate-y-1/2 start-3 text-slate-500" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Search entry number, date or type…", "ابحث برقم القيد أو التاريخ أو النوع…")} data-testid="vat-search" aria-label={t("Search", "بحث")} className="w-full bg-slate-950 border border-slate-700 rounded-xl text-white ps-9 pe-3 py-2 text-sm outline-none focus:border-blue-500" /></div>
        <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-x-auto">
          <table className="w-full text-xs min-w-[820px]"><thead><tr className="bg-slate-800/50 text-slate-300"><th className="px-3 py-2 text-start">{t("Entry", "القيد")}</th><th className="px-3 py-2 text-start">{t("Date", "التاريخ")}</th><th className="px-3 py-2 text-start">{t("Type", "النوع")}</th><th className="px-3 py-2 text-end">{t("Sales base", "أساس المبيعات")}</th><th className="px-3 py-2 text-end">{t("Output VAT", "ضريبة المخرجات")}</th><th className="px-3 py-2 text-end">{t("Purchase base", "أساس المشتريات")}</th><th className="px-3 py-2 text-end">{t("Input VAT", "ضريبة المدخلات")}</th><th className="px-3 py-2 text-start">{t("Notes", "ملاحظات")}</th></tr></thead>
            <tbody className="divide-y divide-slate-800">
              {shown.length === 0 && <tr><td colSpan={8} className="px-3 py-6 text-center text-slate-400" data-testid="vat-empty">{loading ? t("Loading…", "جارٍ التحميل…") : t("No entries.", "لا توجد قيود.")}</td></tr>}
              {shown.slice(0, 500).map((e) => (
                <tr key={e.id} data-testid="vat-entry" data-ref={e.ref}>
                  <td className="px-3 py-1.5 font-mono text-slate-100" dir="ltr">{e.ref}</td><td className="px-3 py-1.5 font-mono text-slate-300" dir="ltr">{e.date}</td><td className="px-3 py-1.5 text-slate-300">{e.type}</td>
                  <td className="px-3 py-1.5 text-end">{num(e.salesBase + e.salesAdj + e.noVatSales)}</td><td className="px-3 py-1.5 text-end">{num(e.outVat)}</td><td className="px-3 py-1.5 text-end">{num(e.purchBase + e.purchAdj)}</td><td className="px-3 py-1.5 text-end">{num(e.inVat)}</td>
                  <td className="px-3 py-1.5 text-amber-300">{[e.flags.includes("rate") ? t("rate ≠ 15%", "نسبة ≠ 15%") : "", e.flags.includes("no_vat_sale") ? t("no VAT", "بلا ضريبة") : "", e.vatOnly ? t("VAT without base", "ضريبة بلا أساس") : "", e.flags.includes("out_of_scope") ? t("Outside VAT scope (staff advance)", "خارج النطاق (سلفة موظف)") : ""].filter(Boolean).join(" · ")}</td></tr>))}
            </tbody></table>
          {shown.length > 500 && <p className="text-[11px] text-slate-400 px-3 py-2">{t("Showing the first 500; the Excel export has all entries.", "يُعرض أول 500؛ ملف Excel يحوي كل القيود.")}</p>}
        </div>
      </div>
    </div>
  );
}
