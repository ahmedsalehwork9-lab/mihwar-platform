// تصفير بيانات التجربة — للأدمن فقط. الخادم يفرض is_admin() والتأكيد النصي؛ هذه الصفحة معاينة وتأكيد فقط.
// يتطلب تثبيت الدالتين admin_trial_reset / admin_trial_reset_preview (supabase/proposals/20261130_admin_trial_reset.sql).
import { useCallback, useEffect, useState } from "react";
import SearchSelect from "../../components/ui/SearchSelect";
import { AlertTriangle, Loader2, Trash2 } from "lucide-react";
import { useLang } from "../../context/LanguageContext";
import { useAuth } from "../../context/AuthContext";
import { supabase } from "../lib/supabase";
import { COUNT_LABELS, confirmOk, confirmPhrase, externalKept, hasMixed, normalizeCounts, totalToDelete, type ResetCounts } from "../lib/trialResetLogic";

type Org = { id: number; name: string; subscription_status?: string | null };
type Branch = { id: number; shop_name: string };
const CARD = "rounded-2xl border border-slate-800 bg-slate-900";
const errText = (e: unknown): string => (e && typeof e === "object" && "message" in e ? String((e as { message: unknown }).message) : String(e));

export default function TrialResetPage() {
  const { t, isRTL } = useLang();
  const { isAdmin } = useAuth();
  const [orgs, setOrgs] = useState<Org[]>([]);
  const [orgId, setOrgId] = useState<number | null>(null);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [branchId, setBranchId] = useState<number | null>(null); // null = المنشأة كلها
  const [counts, setCounts] = useState<ResetCounts | null>(null);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    supabase.from("organizations").select("id, name, subscription_status").order("id").then(({ data }) => setOrgs((data as Org[]) || []));
  }, []);

  useEffect(() => {
    setBranches([]); setBranchId(null);
    if (orgId == null) return;
    supabase.from("shops").select("id, shop_name").eq("organization_id", orgId).order("id").then(({ data }) => setBranches((data as Branch[]) || []));
  }, [orgId]);

  const preview = useCallback(async (id: number, br: number | null) => {
    setBusy(true); setMsg(null); setCounts(null); setTyped("");
    const { data, error } = br == null ? await supabase.rpc("admin_trial_reset_preview", { p_org: id }) : await supabase.rpc("admin_trial_reset_branch_preview", { p_org: id, p_branch: br });
    setBusy(false);
    if (error) {
      setMsg({ ok: false, text: /does not exist|42883|PGRST202/i.test(error.message) ? t("The reset function is not installed on the database yet.", "دالة التصفير غير مثبتة على قاعدة البيانات بعد.") : errText(error) });
      return;
    }
    setCounts(normalizeCounts(data));
  }, [t]);

  const run = async () => {
    if (orgId == null || !confirmOk(orgId, typed, branchId)) return;
    setBusy(true); setMsg(null);
    const { data, error } = branchId == null
      ? await supabase.rpc("admin_trial_reset", { p_org: orgId, p_confirm: confirmPhrase(orgId) })
      : await supabase.rpc("admin_trial_reset_branch", { p_org: orgId, p_branch: branchId, p_confirm: confirmPhrase(orgId, branchId) });
    setBusy(false);
    if (error) { setMsg({ ok: false, text: errText(error) }); return; }
    const c = normalizeCounts(data);
    setMsg({ ok: true, text: t(`Done. Deleted ${totalToDelete(c)} rows (backed up first) and zeroed ${c.products_zeroed ?? 0} products.`, `تم. حُذف ${totalToDelete(c)} صفًا (بعد نسخها احتياطيًا) وصُفّرت كميات ${c.products_zeroed ?? 0} صنف.`) });
    setCounts(null); setTyped("");
  };

  if (!isAdmin) return <div className="p-6 text-slate-300" dir={isRTL ? "rtl" : "ltr"}>{t("Admins only.", "للأدمن فقط.")}</div>;
  const org = orgs.find((o) => o.id === orgId) || null;
  const mixed = counts != null && hasMixed(counts);
  const phrase = orgId != null ? confirmPhrase(orgId, branchId) : "";
  const ready = orgId != null && counts != null && !mixed && confirmOk(orgId, typed, branchId) && !busy;
  const br = branches.find((b) => b.id === branchId) || null;

  return (
    <div className="p-4 md:p-6 max-w-3xl mx-auto space-y-4" dir={isRTL ? "rtl" : "ltr"} data-testid="trial-reset-page">
      <div className="flex items-center gap-2">
        <Trash2 size={20} className="text-red-300" />
        <h1 className="text-xl font-black text-white">{t("Reset trial data", "تصفير بيانات التجربة")}</h1>
      </div>
      <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-100 leading-relaxed flex gap-2">
        <AlertTriangle size={16} className="shrink-0 mt-0.5" />
        <p>{t("Deletes the selected organization's journal entries, sales/purchase documents, stock moves and counters, and zeroes product quantities (products, chart of accounts, treasuries, parties and users are kept). Everything deleted is copied first to trial_reset_backups. Cannot be undone from the UI.",
              "يحذف قيود المجموعة أو الفرع المختار ومستندات المبيعات والمشتريات وحركات المخزون والعدّادات، ويصفّر كميات الأصناف (تبقى الأصناف ودليل الحسابات والخزائن والأطراف والمستخدمون). كل ما يُحذف يُنسخ أولًا إلى trial_reset_backups. لا يمكن التراجع منه من الواجهة.")}</p>
      </div>

      <div className={`${CARD} p-4 space-y-3`}>
        <label className="block text-[11px] text-slate-400">{t("Group", "المجموعة")}</label>
        <div className="flex flex-wrap gap-2">
          <div className="min-w-[260px]"><SearchSelect<number> value={orgId ?? ""} onChange={(x) => { const v = x === "" ? null : Number(x); setOrgId(v); setCounts(null); setMsg(null); setTyped(""); }} testId="tr-org" className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-slate-100 text-sm flex items-center justify-between gap-2 text-start" emptyLabel={t("— choose —", "— اختر —")} options={orgs.map((o) => ({ value: o.id, label: `${o.name}${o.subscription_status ? ` (${o.subscription_status})` : ""}`, hint: String(o.id) }))} /></div>
          <select value={branchId ?? ""} disabled={orgId == null} onChange={(e) => { setBranchId(e.target.value ? Number(e.target.value) : null); setCounts(null); setMsg(null); setTyped(""); }} data-testid="tr-branch" className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-slate-100 text-sm min-w-[200px]">
            <option value="">{t("Whole group (all branches)", "المجموعة كلها (كل الفروع)")}</option>
            {branches.map((b) => <option key={b.id} value={b.id}>{b.id} — {b.shop_name}</option>)}
          </select>
          <button type="button" disabled={orgId == null || busy} onClick={() => orgId != null && preview(orgId, branchId)} data-testid="tr-preview" className="px-4 py-2 rounded-lg bg-slate-800 border border-slate-700 text-slate-100 text-xs font-bold disabled:opacity-40">
            {busy && !counts ? <Loader2 size={14} className="animate-spin inline" /> : t("Preview counts", "معاينة الأعداد")}
          </button>
        </div>

        {counts && (
          <div className="space-y-3" data-testid="tr-counts">
            <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1 text-sm">
              {COUNT_LABELS.map((l) => (
                <li key={l.key} className="flex justify-between border-b border-slate-800/60 py-1"><span className="text-slate-300">{t(l.en, l.ar)}</span><b className="text-white [direction:ltr]">{counts[l.key] ?? 0}</b></li>
              ))}
            </ul>
            {mixed && <p className="text-xs text-red-300" data-testid="tr-mixed">{t("Some of this branch's entries also touch other branches — nothing can be deleted at branch scope. Use the whole organization or clean those entries first.", "بعض قيود هذا الفرع تمس فروعًا أخرى — لا يمكن الحذف بنطاق الفرع. استخدم نطاق المجموعة كلها أو عالج هذه القيود أولًا.")}</p>}
            {externalKept(counts) > 0 && <p className="text-xs text-amber-300" data-testid="orders-external-kept">{t(`${externalKept(counts)} order(s) with establishments outside this scope will NOT be touched.`, `${externalKept(counts)} طلبًا مع منشآت خارج هذا النطاق لن تُمسّ.`)}</p>}
            <p className="text-xs text-slate-400">{t(`Total rows to delete: ${totalToDelete(counts)}`, `إجمالي الصفوف التي ستُحذف: ${totalToDelete(counts)}`)}</p>
            <div className="flex flex-wrap items-center gap-2">
              <input value={typed} onChange={(e) => setTyped(e.target.value)} dir="ltr" placeholder={phrase} data-testid="tr-typed" className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-slate-100 text-sm w-44" />
              <button type="button" disabled={!ready} onClick={run} data-testid="tr-run" className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-white text-sm font-bold disabled:opacity-40">
                {busy ? <Loader2 size={14} className="animate-spin inline" /> : t(`Delete trial data of «${br ? br.shop_name : org?.name ?? ""}»`, `تصفير بيانات «${br ? br.shop_name : org?.name ?? ""}»`)}
              </button>
            </div>
            <p className="text-[11px] text-slate-500">{t(`Type exactly ${phrase} to enable the button.`, `اكتب بالضبط ${phrase} لتفعيل الزر.`)}</p>
          </div>
        )}
        {msg && <p className={`text-xs ${msg.ok ? "text-emerald-300" : "text-red-300"}`} data-testid="tr-msg">{msg.text}</p>}
      </div>
    </div>
  );
}
