// =============================================================
// AccessLogPanel.tsx — سجل الاطلاع على بيانات البنوك (للمدير): من أظهر/نسخ/شارك ومتى.
// =============================================================
import { useEffect, useMemo, useState } from "react";
import { Search, ShieldCheck } from "lucide-react";
import { useLang } from "../../context/LanguageContext";
import * as API from "./officeApi";
import { buildAccessView, countByUser, filterAccess, type AccessRow, type AccessView } from "./accessLogLogic";

const CARD = "rounded-2xl border border-slate-800 bg-slate-900/60";
const INPUT = "w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100";
const BTN = "inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2 py-1 text-xs text-slate-200 hover:bg-slate-700";

export default function AccessLogPanel({ orgId }: { orgId: number }): JSX.Element {
  const { t, lang } = useLang();
  const [view, setView] = useState<AccessView[] | null>(null);
  const [q, setQ] = useState(""); const [act, setAct] = useState<"all" | AccessRow["action"]>("all");
  useEffect(() => { let on = true; void API.fetchAccessLog(orgId).then((r) => { if (on) setView(buildAccessView(r.rows, r.titles, r.users)); }); return () => { on = false; }; }, [orgId]);
  const AL: Record<AccessRow["action"], string> = { reveal: t("Revealed IBAN", "أظهر الآيبان"), copy: t("Copied IBAN", "نسخ الآيبان"), share: t("Copied as message", "نسخ كرسالة") };
  const shown = useMemo(() => filterAccess(view ?? [], q, act), [view, q, act]);
  const per = useMemo(() => countByUser(view ?? []).slice(0, 5), [view]);
  const fmt = (iso: string): string => new Intl.DateTimeFormat(lang === "ar" ? "ar-SA-u-ca-gregory-nu-latn" : "en-GB", { dateStyle: "medium", timeStyle: "short" }).format(new Date(iso));
  return (
    <div className="space-y-3" data-testid="access-log">
      <div className="flex items-center gap-2 text-sm font-bold text-white"><ShieldCheck size={16} className="text-emerald-400" />{t("Bank details access log (last 300)", "سجل الاطلاع على بيانات البنوك (آخر 300)")}</div>
      {view === null && <div className={`${CARD} p-4 text-sm text-slate-300`}>{t("Loading…", "جارٍ التحميل…")}</div>}
      {view !== null && view.length === 0 && <div className={`${CARD} p-6 text-center text-sm text-slate-300`} data-testid="access-empty">{t("No access recorded yet (or the log is not set up).", "لا يوجد اطلاع مسجَّل بعد (أو أن السجل غير مفعّل).")}</div>}
      {view !== null && view.length > 0 && (<>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[180px]"><Search size={14} className="absolute top-2.5 start-2.5 text-slate-400" /><input className={`${INPUT} ps-8`} value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Search user or bank…", "ابحث بالمستخدم أو البنك…")} data-testid="access-search" /></div>
          {(["all", "reveal", "copy", "share"] as const).map((k) => <button key={k} className={`${BTN} ${act === k ? "!bg-blue-600 !text-white !border-blue-500" : ""}`} onClick={() => setAct(k)}>{k === "all" ? t("All", "الكل") : AL[k]}</button>)}
        </div>
        {per.length > 0 && <div className="text-xs text-slate-300">{t("Most active: ", "الأكثر اطلاعًا: ")}{per.map((p) => `${p.user} (${p.n})`).join(" · ")}</div>}
        <div className={`${CARD} overflow-x-auto`}>
          <table className="w-full text-sm"><thead className="text-xs text-slate-400"><tr><th className="p-2 text-start">{t("When", "الوقت")}</th><th className="p-2 text-start">{t("User", "المستخدم")}</th><th className="p-2 text-start">{t("Action", "الإجراء")}</th><th className="p-2 text-start">{t("Account", "الحساب")}</th></tr></thead>
            <tbody>{shown.map((r) => <tr key={r.id} className="border-t border-slate-800 text-slate-100" data-testid="access-row"><td className="p-2 whitespace-nowrap" dir="ltr">{fmt(r.when)}</td><td className="p-2" dir="auto">{r.userKey}</td><td className="p-2">{AL[r.action]}</td><td className="p-2" dir="auto">{r.item}</td></tr>)}</tbody></table>
        </div>
      </>)}
    </div>
  );
}
