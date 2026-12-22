// =============================================================
// src/pages/settings/zatca/ZatcaReadiness.tsx — جدول جاهزية كل الفروع للفوترة الإلكترونية (قراءة فقط) + انتهاء الشهادة.
// ثنائي اللغة RTL/LTR، فاتح/داكن. الضغط على صف يختار الفرع في النموذج أدناه.
// =============================================================
import { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2, RefreshCw, ShieldCheck } from "lucide-react";
import { useLang } from "../../../context/LanguageContext";
import { fetchReadinessData } from "./readinessApi";
import { buildReadiness, type ReadinessRow } from "./readinessLogic";
import type { BranchState } from "./zatcaLogic";

type Props = { branches: { id: number; name: string }[]; selected: number | ""; onPick: (id: number) => void; reloadKey?: number };
const STATE: Record<BranchState, { en: string; ar: string; c: string }> = {
  none: { en: "Not activated", ar: "غير مفعّل", c: "text-slate-300 border-slate-600 bg-slate-800/60" },
  in_progress: { en: "Incomplete", ar: "غير مكتمل", c: "text-sky-300 border-sky-500/40 bg-sky-500/10" },
  sandbox: { en: "Sandbox only", ar: "تجريبي فقط", c: "text-amber-300 border-amber-500/40 bg-amber-500/10" },
  active: { en: "Active", ar: "مفعّل", c: "text-emerald-300 border-emerald-500/40 bg-emerald-500/10" },
};
const CERT_C = { ok: "text-emerald-300", soon: "text-amber-300", expired: "text-red-300", none: "text-slate-500", unreadable: "text-slate-400" } as const;
const fmtDate = (iso: string): string => { try { return new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Riyadh", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso)).replace(",", ""); } catch { return iso; } };

export default function ZatcaReadiness({ branches, selected, onPick, reloadKey = 0 }: Props) {
  const { t, isRTL } = useLang(); const dir = isRTL ? "rtl" : "ltr";
  const [rows, setRows] = useState<ReadinessRow[]>([]); const [loading, setLoading] = useState(false); const [err, setErr] = useState("");
  const key = useMemo(() => branches.map((b) => b.id).join(","), [branches]);
  const load = useCallback(async () => {
    setLoading(true); setErr("");
    const r = await fetchReadinessData(branches.map((b) => b.id));
    if (r.error) { setErr(r.error); setLoading(false); return; }
    setRows(buildReadiness(branches, r.units, r.docs, new Date())); setLoading(false);
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void load(); }, [load, reloadKey]);
  const anyLive = rows.some((r) => r.state === "active");

  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 space-y-3" dir={dir} data-testid="zatca-readiness">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="flex-1 min-w-[180px] text-sm font-black text-slate-100 flex items-center gap-2"><ShieldCheck size={15} className="text-blue-400" />{t("Branch readiness", "جاهزية الفروع")}</h2>
        <button type="button" onClick={() => void load()} disabled={loading} data-testid="zr-reload" className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 font-bold text-xs disabled:opacity-50">{loading ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />}{t("Refresh", "تحديث")}</button>
      </div>
      {rows.length > 0 && !anyLive && !loading && <p className="text-xs text-amber-200 bg-amber-500/10 border border-amber-500/30 rounded-xl px-3 py-2" data-testid="zr-no-live">{t("No branch is in production or simulation yet — invoices are not being cleared or reported to ZATCA.", "لا يوجد فرع في الإنتاج أو المحاكاة بعد — الفواتير لا تُعتمد ولا تُبلَّغ للهيئة.")}</p>}
      {err && <p className="text-sm text-red-300" data-testid="zr-err">{t("Could not load data", "تعذّر تحميل البيانات")}: {err}</p>}
      <div className="overflow-x-auto rounded-xl border border-slate-800">
        <table className="w-full text-xs min-w-[720px]"><thead><tr className="bg-slate-800/50 text-slate-300"><th className="px-3 py-2 text-start">{t("Branch", "الفرع")}</th><th className="px-3 py-2 text-start">{t("Status", "الحالة")}</th><th className="px-3 py-2 text-start">{t("Environment", "البيئة")}</th><th className="px-3 py-2 text-end">ICV</th><th className="px-3 py-2 text-start">{t("Certificate expiry", "انتهاء الشهادة")}</th><th className="px-3 py-2 text-start">{t("Documents", "المستندات")}</th><th className="px-3 py-2 text-start">{t("Last document", "آخر مستند")}</th></tr></thead>
          <tbody className="divide-y divide-slate-800">
            {rows.length === 0 && <tr><td colSpan={7} className="px-3 py-5 text-center text-slate-400" data-testid="zr-empty">{loading ? t("Loading…", "جارٍ التحميل…") : t("No branches.", "لا فروع.")}</td></tr>}
            {rows.map((r) => (
              <tr key={r.id} data-testid="zr-row" data-branch={r.id} data-state={r.state} onClick={() => onPick(r.id)} className={`cursor-pointer hover:bg-slate-800/40 ${selected === r.id ? "bg-blue-500/10" : ""}`}>
                <td className="px-3 py-2 text-slate-100 font-bold">{r.name}</td>
                <td className="px-3 py-2"><span className={`inline-flex text-[11px] font-bold border rounded-full px-2 py-0.5 ${STATE[r.state].c}`}>{t(STATE[r.state].en, STATE[r.state].ar)}</span></td>
                <td className="px-3 py-2 text-slate-300" dir="ltr">{r.env ?? "—"}</td>
                <td className="px-3 py-2 text-end font-mono text-slate-200" dir="ltr">{r.icv ?? "—"}</td>
                <td className={`px-3 py-2 ${CERT_C[r.cert.level]}`} data-testid="zr-cert" data-level={r.cert.level}>
                  {r.cert.notAfter ? <><span className="font-mono" dir="ltr">{r.cert.notAfter.slice(0, 10)}</span> <span className="text-[11px]">· {r.cert.level === "expired" ? t("expired", "منتهية") : t(`${r.cert.days} days`, `${r.cert.days} يومًا`)}</span></> : r.cert.level === "unreadable" ? t("Unreadable", "تعذّرت القراءة") : "—"}
                </td>
                <td className="px-3 py-2 font-mono text-slate-200" dir="ltr">{r.docs.total === 0 ? "—" : <><span className="text-emerald-300">✓{r.docs.ok}</span>{r.docs.pending > 0 && <span className="text-amber-300"> ⏳{r.docs.pending}</span>}{r.docs.rejected > 0 && <span className="text-red-300"> ✗{r.docs.rejected}</span>}{r.docs.error > 0 && <span className="text-red-300"> ⚠{r.docs.error}</span>}</>}</td>
                <td className="px-3 py-2 font-mono text-slate-300" dir="ltr">{r.lastDocAt ? fmtDate(r.lastDocAt) : "—"}</td>
              </tr>))}
          </tbody></table>
      </div>
    </div>
  );
}
