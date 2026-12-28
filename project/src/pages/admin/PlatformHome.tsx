// =============================================================
// PlatformHome.tsx — الرئيسية لأدمن المنصة: قرارات معلّقة + ملخص المنصة (مركز القيادة)، ولوحة المتجر الخاص خلف زر (مطوية).
// =============================================================
import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { ChevronDown, ChevronUp, Inbox, RefreshCw } from "lucide-react";
import { supabase } from "../lib/supabase";
import { useLang } from "../../context/LanguageContext";
import { anyUnknown, pendingItems, trialsNeedingAttention, type PendingCounts, type TrialRow } from "./platformHomeLogic";
import { todayIn, trialDaysLeft } from "../lib/accountLock";

const AdminDashboardPage = lazy(() => import("../AdminDashboardPage"));
const DashboardPage = lazy(() => import("../DashboardPage"));
type Props = { onNavigate: (p: string) => void; onSection?: (s: string) => void };

async function count(table: string, col: string, val: string): Promise<number | null> {
  try { const r = await supabase.from(table).select("*", { count: "exact", head: true }).eq(col, val); return r.error ? null : r.count ?? 0; } catch { return null; }
}

async function trialCount(): Promise<number | null> {
  try {
    const r = await supabase.from("organizations").select("subscription_status, trial_ends_at, is_internal, timezone");
    if (r.error) return null;
    return trialsNeedingAttention((r.data as TrialRow[]) ?? [], (x) => trialDaysLeft(x.trial_ends_at, todayIn(x.timezone)));
  } catch { return null; }
}

export default function PlatformHome({ onNavigate, onSection }: Props): JSX.Element {
  const { t } = useLang();
  const [c, setC] = useState<PendingCounts | null>(null); const [busy, setBusy] = useState(false); const [shop, setShop] = useState(false);
  const load = useCallback(async () => {
    setBusy(true);
    const [subscription, branch, user, trial] = await Promise.all([count("subscription_requests", "status", "new"), count("branch_requests", "status", "pending"), count("user_requests", "status", "pending"), trialCount()]);
    setC({ subscription, branch, user, trial }); setBusy(false);
  }, []);
  useEffect(() => { void load(); }, [load]);
  const items = c ? pendingItems(c) : [];
  return (
    <div className="space-y-5" data-testid="platform-home">
      <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4" aria-label={t("Pending decisions", "قرارات تنتظرك")}>
        <div className="flex items-center justify-between gap-2 mb-2">
          <h2 className="font-black text-slate-100 flex items-center gap-2"><Inbox size={16} className="text-amber-400" />{t("Awaiting your decision", "قرارات تنتظرك")}</h2>
          <button type="button" onClick={() => void load()} disabled={busy} className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs text-slate-200 hover:bg-slate-700 disabled:opacity-50" data-testid="ph-reload"><RefreshCw size={13} className={busy ? "animate-spin" : ""} />{t("Refresh", "تحديث")}</button>
        </div>
        {c && items.length === 0 && !anyUnknown(c) && <p className="text-sm text-slate-400" data-testid="ph-none">{t("Nothing is waiting for you.", "لا شيء ينتظر قرارك.")}</p>}
        <div className="flex flex-wrap gap-2">
          {items.map((i) => (
            <button key={i.key} type="button" onClick={() => onNavigate(i.page)} className="inline-flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-slate-100 hover:bg-amber-500/20" data-testid={`ph-${i.key}`}>
              <b className="tabular-nums text-amber-300">{i.count}</b>{t(i.en, i.ar)}
            </button>))}
        </div>
        {c && anyUnknown(c) && <p className="text-[11px] text-slate-400 mt-2" role="status">{t("Some counts could not be loaded.", "تعذّر جلب بعض الأعداد.")}</p>}
      </section>

      <Suspense fallback={<div className="p-6 text-center text-slate-400 text-sm">{t("Loading…", "جارٍ التحميل…")}</div>}>
        <AdminDashboardPage onNavigate={onNavigate} />
      </Suspense>

      <section className="rounded-2xl border border-slate-800 bg-slate-900/60">
        <button type="button" onClick={() => setShop((v) => !v)} aria-expanded={shop} className="w-full flex items-center justify-between gap-2 p-4 text-start text-slate-200 font-bold" data-testid="ph-shop-toggle">
          <span>{t("My store dashboard (operations apps)", "لوحة متجري (تطبيقات التشغيل)")}</span>{shop ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
        </button>
        {shop && <div className="p-2 md:p-4 border-t border-slate-800"><Suspense fallback={null}><DashboardPage onNavigate={onNavigate as never} onSection={onSection} /></Suspense></div>}
      </section>
    </div>
  );
}
