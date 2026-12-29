// رصيد قراءة الفواتير بالذكاء الاصطناعي لكل منشأة — للأدمن فقط. الخادم يفرض is_admin() (admin_set_ai_read_quota).
// يتطلب تثبيت supabase/proposals/20261229_ai_read_quota.sql على قاعدة البيانات.
import { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2, RefreshCw, ScanText, Search } from "lucide-react";
import { useLang } from "../../context/LanguageContext";
import { notify } from "../../components/Toaster";
import { supabase } from "../lib/supabase";
import { smartMatch } from "../lib/smartSearch";
import { parseQuota, quotaLeft, quotaPct, quotaState, type QuotaRow, type QuotaState } from "./aiReadQuotaLogic";

const errText = (e: unknown): string => (e && typeof e === "object" && "message" in e ? String((e as { message: unknown }).message) : String(e));
const BAR: Record<QuotaState, string> = { closed: "bg-slate-600", ok: "bg-emerald-500", warn: "bg-amber-500", full: "bg-red-500" };

export default function AiReadQuotaPage(): JSX.Element {
  const { t, isRTL } = useLang();
  const [rows, setRows] = useState<QuotaRow[]>([]); const [q, setQ] = useState(""); const [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState<Record<number, string>>({}); const [busyId, setBusyId] = useState<number | null>(null); const [fail, setFail] = useState("");

  const load = useCallback(async () => {
    setLoading(true); setFail("");
    const { data, error } = await supabase.from("organizations").select("id, name, ai_read_quota, ai_read_used").order("id");
    setLoading(false);
    if (error) { setFail(/ai_read_quota|42703/i.test(error.message) ? t("The quota columns are not installed on the database yet.", "أعمدة الرصيد غير مثبتة على قاعدة البيانات بعد.") : errText(error)); return; }
    setRows((data as QuotaRow[]) ?? []); setDraft({});
  }, [t]);
  useEffect(() => { void load(); }, [load]);

  const shown = useMemo(() => rows.filter((r) => smartMatch(q, r.name, String(r.id))), [rows, q]);
  const save = async (r: QuotaRow): Promise<void> => {
    const n = parseQuota(draft[r.id] ?? String(r.ai_read_quota));
    if (n == null) { notify(t("Enter a whole number from 0 to 999999.", "أدخل عددًا صحيحًا من 0 إلى 999999.")); return; }
    setBusyId(r.id);
    const { error } = await supabase.rpc("admin_set_ai_read_quota", { p_org: r.id, p_quota: n });
    setBusyId(null);
    if (error) { notify(errText(error)); return; }
    setRows((x) => x.map((y) => (y.id === r.id ? { ...y, ai_read_quota: n } : y))); setDraft((d) => { const c = { ...d }; delete c[r.id]; return c; });
    notify(t(`Balance for «${r.name}» set to ${n}.`, `تم ضبط رصيد «${r.name}» على ${n}.`));
  };
  const STATE_LABEL: Record<QuotaState, string> = { closed: t("Closed", "مغلق"), ok: t("Active", "فعّال"), warn: t("Almost used up", "يقارب النفاد"), full: t("Used up", "منتهي") };

  return (
    <div className="p-4 sm:p-6 max-w-5xl mx-auto space-y-4" dir={isRTL ? "rtl" : "ltr"} data-testid="aiq-page">
      <div className="flex items-center justify-between gap-2">
        <div><h1 className="text-lg font-black text-white flex items-center gap-2"><ScanText size={18} className="text-amber-400" />{t("AI invoice reading balance", "رصيد قراءة الفواتير بالذكاء الاصطناعي")}</h1>
          <p className="text-xs text-slate-400 mt-1">{t("A fixed total per organization (not renewed). 0 = closed. Raise the balance to top up.", "رصيد إجمالي ثابت لكل منشأة (لا يتجدد). 0 = مغلق. ارفع الرصيد للتعبئة.")}</p></div>
        <button type="button" onClick={() => void load()} disabled={loading} aria-label={t("Refresh", "تحديث")} className="rounded-lg border border-slate-700 p-2 text-slate-300 hover:text-white disabled:opacity-50"><RefreshCw size={15} className={loading ? "animate-spin" : ""} /></button>
      </div>
      <div className="relative"><Search size={16} className="absolute top-1/2 -translate-y-1/2 start-3 text-slate-500" />
        <input value={q} onChange={(e) => setQ(e.target.value)} data-testid="aiq-search" placeholder={t("Search an organization…", "ابحث باسم المنشأة…")} className="w-full rounded-xl bg-slate-900 border border-slate-800 ps-9 pe-3 py-2.5 text-sm text-white outline-none focus:border-blue-500" /></div>
      {fail && <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-200" role="alert">{fail}</div>}
      {loading ? <div className="flex justify-center p-8 text-slate-400"><Loader2 className="animate-spin" /></div> : (
        <div className="space-y-2">
          {shown.map((r) => { const st = quotaState(r); const val = draft[r.id] ?? String(r.ai_read_quota); const dirty = (draft[r.id] ?? String(r.ai_read_quota)) !== String(r.ai_read_quota);
            return (
              <div key={r.id} className="rounded-2xl border border-slate-800 bg-slate-900 p-3 space-y-2" data-testid={`aiq-row-${r.id}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-bold text-white text-sm">{r.name} <span className="text-[11px] font-normal text-slate-500">#{r.id}</span></div>
                  <span className={`text-[11px] font-bold rounded-full px-2 py-0.5 ${st === "full" ? "bg-red-500/20 text-red-300" : st === "warn" ? "bg-amber-500/20 text-amber-300" : st === "ok" ? "bg-emerald-500/20 text-emerald-300" : "bg-slate-700 text-slate-300"}`}>{STATE_LABEL[st]}</span>
                </div>
                <div className="h-2 rounded-full bg-slate-800 overflow-hidden"><div className={`h-full ${BAR[st]}`} style={{ width: `${quotaPct(r)}%` }} /></div>
                <div className="flex flex-wrap items-end gap-3 text-xs text-slate-300">
                  <span>{t("Used", "المستهلك")}: <b className="text-white" dir="ltr">{r.ai_read_used}</b></span>
                  <span>{t("Left", "المتبقي")}: <b className="text-white" dir="ltr">{quotaLeft(r)}</b></span>
                  <label className="ms-auto flex items-center gap-2">{t("Total balance", "الرصيد الإجمالي")}
                    <input value={val} inputMode="numeric" onChange={(e) => setDraft((d) => ({ ...d, [r.id]: e.target.value }))} dir="ltr" data-testid={`aiq-input-${r.id}`} className="w-24 rounded-lg bg-slate-950 border border-slate-700 px-2 py-1.5 text-sm text-white outline-none focus:border-blue-500" /></label>
                  <button type="button" onClick={() => void save(r)} disabled={!dirty || busyId === r.id} data-testid={`aiq-save-${r.id}`} className="rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-bold text-slate-950 disabled:opacity-40">{busyId === r.id ? t("Saving…", "جارٍ الحفظ…") : t("Save", "حفظ")}</button>
                </div>
              </div>); })}
          {shown.length === 0 && !fail && <div className="p-6 text-center text-sm text-slate-500">{t("No organizations match.", "لا توجد منشآت مطابقة.")}</div>}
        </div>)}
    </div>
  );
}
