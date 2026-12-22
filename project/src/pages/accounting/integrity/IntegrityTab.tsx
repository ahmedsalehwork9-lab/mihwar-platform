// =============================================================
// src/pages/accounting/integrity/IntegrityTab.tsx
// سلامة البيانات: يشغّل فحوص المطابقة (قراءة فقط) ويعرض أي اختلاف بين الأرصدة ومصادرها.
// ثنائي اللغة RTL/LTR، بحث ذكي، يعمل في الوضعين الفاتح والداكن.
// =============================================================
import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronUp, Info, Loader2, RefreshCw, Search, ShieldCheck, XCircle } from "lucide-react";
import type { GLAccount } from "../../lib/accountingDb";
import { useLang } from "../../../context/LanguageContext";
import { normalizeText } from "../chart/chartLogic";
import { loadIntegrityData } from "./integrityApi";
import { correctedEntryIds, orderChecks, runChecks, summarize, type Check, type Sev } from "./integrityLogic";

const fmt = (n: number) => (Math.round((Number(n) || 0) * 100) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const todayLocal = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

const SEV: Record<Sev, { cls: string; icon: typeof XCircle; ar: string; en: string }> = {
  error: { cls: "text-red-300 border-red-500/40 bg-red-500/10", icon: XCircle, ar: "خطأ", en: "Error" },
  warn: { cls: "text-amber-300 border-amber-500/40 bg-amber-500/10", icon: AlertTriangle, ar: "تنبيه", en: "Warning" },
  info: { cls: "text-sky-300 border-sky-500/40 bg-sky-500/10", icon: Info, ar: "ملاحظة", en: "Note" },
};

type Props = { org: { id: number; name: string }; accounts: GLAccount[]; branches: { id: number }[] | undefined };

export default function IntegrityTab({ org, accounts, branches }: Props) {
  const { t, isRTL } = useLang(); const dir = isRTL ? "rtl" : "ltr";
  const [checks, setChecks] = useState<Check[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");
  const [at, setAt] = useState("");
  const [excluded, setExcluded] = useState(0);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<Set<string>>(new Set());

  const run = useCallback(async () => {
    setLoading(true); setErr("");
    const r = await loadIntegrityData(org.id, accounts, (branches || []).length, todayLocal());
    if (r.error || !r.data) { setErr(r.error || "error"); setLoading(false); return; }
    setChecks(orderChecks(runChecks(r.data))); setExcluded(correctedEntryIds(r.data.entries).size); setAt(new Date().toLocaleTimeString("en-GB")); setLoading(false);
  }, [org.id, accounts, branches]);
  useEffect(() => { void run(); }, [run]);

  const tokens = useMemo(() => normalizeText(q).split(/\s+/).filter(Boolean), [q]);
  const shown = useMemo(() => {
    if (!checks) return [];
    if (!tokens.length) return checks;
    return checks.filter((c) => { const hay = normalizeText([c.titleAr, c.titleEn, c.hintAr, c.hintEn, ...c.sample.map((s) => `${s.ref} ${s.account ?? ""} ${s.note ?? ""} ${s.date ?? ""}`)].join(" ")); return tokens.every((k) => hay.includes(k)); });
  }, [checks, tokens]);
  const sum = useMemo(() => summarize(checks || []), [checks]);
  const toggle = (id: string) => setOpen((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  const tile = (label: string, v: number, tone: string, tid: string) => (
    <div className="bg-slate-900 border border-slate-800 rounded-2xl px-4 py-3" data-testid={tid}><div className="text-[11px] text-slate-400 font-bold">{label}</div><div className={`text-2xl font-black font-mono ${tone}`} dir="ltr">{v}</div></div>
  );

  return (
    <div dir={dir} className="space-y-4" data-testid="integrity-tab">
      <div className="flex flex-wrap items-center gap-3">
        <span className="w-9 h-9 rounded-xl bg-emerald-500/10 flex items-center justify-center text-emerald-400"><ShieldCheck size={18} /></span>
        <div className="flex-1 min-w-[200px]"><h2 className="font-bold text-white">{t("Data integrity", "سلامة البيانات")}</h2><p className="text-[11px] text-slate-400">{t("Read-only checks that compare balances against their sources. Nothing is changed.", "فحوص قراءة فقط تقارن الأرصدة بمصادرها. لا يتم تعديل أي بيانات.")}</p></div>
        {at && <span className="text-[11px] text-slate-400" data-testid="integrity-at">{t("Last run", "آخر فحص")} {at}</span>}
        <button type="button" onClick={() => void run()} disabled={loading} data-testid="integrity-run" className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs disabled:opacity-50">{loading ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}{t("Run checks", "تشغيل الفحص")}</button>
      </div>

      {err && <p className="text-sm text-red-300" data-testid="integrity-err">{t("Could not load data", "تعذّر تحميل البيانات")}: {err}</p>}
      {loading && !checks && <div className="py-10 flex items-center justify-center gap-2 text-slate-400 text-sm"><Loader2 size={16} className="animate-spin" />{t("Running checks…", "جارٍ الفحص…")}</div>}

      {checks && (<>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {tile(t("Errors", "أخطاء"), sum.errors, sum.errors ? "text-red-300" : "text-slate-200", "integrity-errors")}
          {tile(t("Warnings", "تنبيهات"), sum.warns, sum.warns ? "text-amber-300" : "text-slate-200", "integrity-warns")}
          {tile(t("Notes", "ملاحظات"), sum.infos, sum.infos ? "text-sky-300" : "text-slate-200", "integrity-infos")}
          {tile(t("Passed", "سليمة"), sum.ok, "text-emerald-300", "integrity-ok")}
        </div>

        {excluded > 0 && <p className="text-[11px] text-slate-400" data-testid="integrity-excluded">{t(`${excluded} entries corrected by a reversal entry are excluded from the quality checks (their balances still count).`, `استُثني ${excluded} قيدًا صُحِّح بقيد عكسي من فحوص الجودة (وتبقى أرصدتها محتسبة).`)}</p>}
        <div className="relative"><Search size={14} className="absolute top-1/2 -translate-y-1/2 start-3 text-slate-500" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Search checks, entries, accounts…", "ابحث في الفحوص أو القيود أو الحسابات…")} data-testid="integrity-search" aria-label={t("Search", "بحث")} className="w-full bg-slate-950 border border-slate-700 rounded-xl text-white ps-9 pe-3 py-2 text-sm outline-none focus:border-blue-500" /></div>

        {shown.length === 0 && <p className="text-center text-slate-400 text-sm py-8" data-testid="integrity-empty">{t("No matching checks.", "لا توجد فحوص مطابقة.")}</p>}
        <div className="space-y-2">
          {shown.map((c) => {
            const bad = c.count > 0; const S = SEV[c.sev]; const Icon = bad ? S.icon : CheckCircle2; const isOpen = open.has(c.id);
            return (
              <div key={c.id} className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden" data-testid="integrity-check" data-id={c.id} data-status={bad ? c.sev : "ok"}>
                <button type="button" onClick={() => bad && toggle(c.id)} className={`w-full flex items-center gap-3 px-4 py-3 text-start ${bad ? "hover:bg-white/[0.03]" : "cursor-default"}`} aria-expanded={bad ? isOpen : undefined}>
                  <span className={`w-8 h-8 rounded-lg flex items-center justify-center border ${bad ? S.cls : "text-emerald-300 border-emerald-500/40 bg-emerald-500/10"}`}><Icon size={16} /></span>
                  <span className="flex-1 min-w-0"><span className="block font-bold text-sm text-white">{t(c.titleEn, c.titleAr)}</span><span className="block text-[11px] text-slate-400">{bad ? t(c.hintEn, c.hintAr) : t("No issues found.", "لا توجد مشاكل.")}</span></span>
                  {bad && <span className={`text-[11px] font-bold border rounded-full px-2 py-0.5 ${S.cls}`}>{t(S.en, S.ar)}</span>}
                  {bad && <span className="text-xs font-mono text-slate-200" dir="ltr" data-testid="integrity-count">{c.count}</span>}
                  {bad && c.amount > 0 && <span className="hidden sm:inline text-xs font-mono text-slate-300" dir="ltr">{fmt(c.amount)}</span>}
                  {bad && (isOpen ? <ChevronUp size={14} className="text-slate-400" /> : <ChevronDown size={14} className="text-slate-400" />)}
                </button>
                {bad && isOpen && (
                  <div className="border-t border-slate-800 overflow-x-auto">
                    <table className="w-full text-xs min-w-[520px]"><thead><tr className="bg-slate-800/50 text-slate-300"><th className="px-3 py-2 text-start">{t("Reference", "المرجع")}</th><th className="px-3 py-2 text-start">{t("Date", "التاريخ")}</th><th className="px-3 py-2 text-start">{t("Account", "الحساب")}</th><th className="px-3 py-2 text-end">{t("Amount", "المبلغ")}</th><th className="px-3 py-2 text-start">{t("Note", "ملاحظة")}</th></tr></thead>
                      <tbody className="divide-y divide-slate-800">{c.sample.map((s, i) => (
                        <tr key={i} data-testid="integrity-row"><td className="px-3 py-1.5 font-mono text-slate-100" dir="ltr">{s.ref}</td><td className="px-3 py-1.5 font-mono text-slate-300" dir="ltr">{s.date ?? ""}</td><td className="px-3 py-1.5 text-slate-300">{s.account ?? ""}</td><td className="px-3 py-1.5 text-end font-mono text-slate-100" dir="ltr">{s.amount != null ? fmt(s.amount) : ""}</td><td className="px-3 py-1.5 text-slate-400" dir="ltr">{s.note ?? ""}</td></tr>))}</tbody></table>
                    {c.count > c.sample.length && <p className="text-[11px] text-slate-400 px-3 py-2">{t(`Showing ${c.sample.length} of ${c.count}.`, `يُعرض ${c.sample.length} من ${c.count}.`)}</p>}
                  </div>)}
              </div>);
          })}
        </div>
      </>)}
    </div>
  );
}
