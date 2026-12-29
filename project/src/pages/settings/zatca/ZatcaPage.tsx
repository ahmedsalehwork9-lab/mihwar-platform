// =============================================================
// ZatcaPage.tsx — تفعيل الفوترة الإلكترونية (هيئة الزكاة، المرحلة الثانية) لكل فرع.
// مالك المنشأة يُدخل رمز OTP الذي ينشئه بنفسه من بوابة فاتورة؛ التوقيع والمفاتيح كلها في الخادم (Vault) ولا تصل هنا.
// =============================================================
import { useCallback, useEffect, useMemo, useState } from "react";
import { CheckCircle2, FlaskConical, Loader2, ShieldCheck, AlertTriangle, Send } from "lucide-react";
import { useAuth } from "../../../context/AuthContext";
import { useLang } from "../../../context/LanguageContext";
import SearchSelect from "../../../components/ui/SearchSelect";
import { supabase } from "../../lib/supabase";
import { zatcaPendingCount, zatcaSweep, type SweepCount } from "../../lib/zatcaClient";
import { noteSentCount, sweepSentCount } from "../../lib/zatcaNotice";
import ZatcaReadiness from "./ZatcaReadiness";
import { GAP_LABEL, addressGaps, branchState, docSummary, friendlyError, otpValid, sweepSummary, type DocView, type Env, type ShopAddr, type UnitView } from "./zatcaLogic";

const CARD = "rounded-2xl border border-slate-800 bg-slate-900/60";
const INPUT = "w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100";
const BTN = "inline-flex items-center gap-1 rounded-lg border border-blue-500 bg-blue-600 px-4 py-2 text-sm font-bold text-white hover:bg-blue-500 disabled:opacity-50";

export default function ZatcaPage(): JSX.Element {
  const { t, lang } = useLang();
  const ar = lang === "ar";
  const auth = useAuth() as unknown as { branches: { id: number; name: string }[]; ownedShopId: number | null };
  const branches = auth.branches ?? [];
  const [branchId, setBranchId] = useState<number | "">(auth.ownedShopId ?? branches[0]?.id ?? "");
  const [units, setUnits] = useState<UnitView[]>([]);
  const [docs, setDocs] = useState<DocView[]>([]);
  const [shop, setShop] = useState<ShopAddr | null>(null);
  const [env, setEnv] = useState<Env>("sandbox");
  const [otp, setOtp] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [pend, setPend] = useState<SweepCount | null>(null);
  const [sweeping, setSweeping] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [sweepMsg, setSweepMsg] = useState<{ kind: "ok" | "warn" | "err"; text: string } | null>(null);

  const load = useCallback(async () => {
    if (branchId === "") return;
    const [u, d, s] = await Promise.all([
      supabase.from("zatca_units").select("id, branch_id, environment, status, icv_last, activated_at").eq("branch_id", branchId),
      supabase.from("zatca_documents").select("branch_id, status").eq("branch_id", branchId).limit(5000),
      supabase.from("shops").select("street_name, building_number, district, postal_code, city, commercial_registration").eq("id", branchId).maybeSingle(),
    ]);
    setUnits((u.data ?? []) as UnitView[]); setDocs((d.data ?? []) as DocView[]); setShop((s.data ?? null) as ShopAddr | null); setReloadKey((k) => k + 1);
  }, [branchId]);
  useEffect(() => { void load(); }, [load]);

  const st = useMemo(() => branchState(units), [units]);
  const sum = useMemo(() => docSummary(docs), [docs]);
  const liveUnitId = st.unit && st.unit.status === "active" ? st.unit.id : null;
  const loadPending = useCallback(async () => {
    if (liveUnitId == null) { setPend(null); return; }
    try { setPend(await zatcaPendingCount(liveUnitId)); } catch { setPend(null); }
  }, [liveUnitId]);
  useEffect(() => { setSweepMsg(null); void loadPending(); }, [loadPending]);
  const sweep = async (): Promise<void> => {
    if (liveUnitId == null || sweeping) return;
    setSweeping(true); setSweepMsg(null);
    try { const r = await zatcaSweep(liveUnitId); noteSentCount(sweepSentCount(r)); setSweepMsg(sweepSummary(r, ar)); await load(); await loadPending(); }
    catch (e) { setSweepMsg({ kind: "err", text: friendlyError(e instanceof Error ? e.message : String(e), ar) }); }
    setSweeping(false);
  };
  const pendingTotal = pend ? pend.stuck + pend.toIssue : 0;
  const gaps = useMemo(() => (env === "sandbox" ? [] : addressGaps(shop)), [env, shop]);
  const canGo = branchId !== "" && otpValid(otp) && gaps.length === 0 && !busy && st.state !== "active";

  const activate = async (): Promise<void> => {
    if (!canGo) return;
    setBusy(true); setMsg(null);
    try {
      const { data, error } = await supabase.functions.invoke("zatca-onboard", { body: { branchId, environment: env, otp: otp.trim() } });
      if (error) {
        // رسالة الخادم موجودة في جسم الرد
        let text = error.message; try { const j = await (error as unknown as { context?: Response }).context?.json(); if (j?.error) text = String(j.error); } catch { /* تجاهل */ }
        throw new Error(text);
      }
      if ((data as { error?: string })?.error) throw new Error(String((data as { error: string }).error));
      setOtp(""); setMsg({ kind: "ok", text: t("E-invoicing is now active for this branch.", "تم تفعيل الفوترة الإلكترونية لهذا الفرع.") });
      await load();
    } catch (e) { setMsg({ kind: "err", text: friendlyError(e instanceof Error ? e.message : String(e), ar) }); }
    setBusy(false);
  };

  const badge = st.state === "active" ? { c: "text-emerald-300 border-emerald-500/40 bg-emerald-500/10", l: t("Active", "مفعّل"), i: <ShieldCheck size={14} /> }
    : st.state === "sandbox" ? { c: "text-amber-300 border-amber-500/40 bg-amber-500/10", l: t("Sandbox only", "تجريبي فقط"), i: <FlaskConical size={14} /> }
    : st.state === "in_progress" ? { c: "text-sky-300 border-sky-500/40 bg-sky-500/10", l: t("Incomplete", "غير مكتمل"), i: <Loader2 size={14} /> }
    : { c: "text-slate-300 border-slate-600 bg-slate-800/60", l: t("Not activated", "غير مفعّل"), i: <AlertTriangle size={14} /> };

  return (
    <div className="space-y-4 p-4 md:p-6" data-testid="zatca-page" dir={ar ? "rtl" : "ltr"}>
      <div>
        <h1 className="text-xl font-black text-slate-100">{t("E-invoicing (ZATCA Phase 2)", "الفوترة الإلكترونية (هيئة الزكاة — المرحلة الثانية)")}</h1>
        <p className="text-xs text-slate-400">{t("Activate one issuing unit per branch. Signing keys stay on the server; you only enter the one-time code from your Fatoora portal.", "فعّل وحدة إصدار واحدة لكل فرع. مفاتيح التوقيع تبقى في الخادم، وأنت تُدخل فقط الرمز لمرة واحدة من بوابة فاتورة.")}</p>
      </div>

      <ZatcaReadiness branches={branches} selected={branchId} onPick={(id) => { setBranchId(id); setMsg(null); }} reloadKey={reloadKey} />

      <div className={`${CARD} p-4 space-y-3`}>
        <label className="block text-xs font-bold text-slate-300">{t("Branch", "الفرع")}</label>
        <SearchSelect<number> value={branchId} onChange={(v) => { setBranchId(v); setMsg(null); }} options={branches.map((b) => ({ value: b.id, label: b.name, hint: String(b.id), keywords: String(b.id) }))}
          searchPlaceholder={t("Search branch…", "ابحث عن فرع…")} testId="zatca-branch" ariaLabel={t("Branch", "الفرع")} />
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <span className={`inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-bold ${badge.c}`} data-testid="zatca-badge">{badge.i}{badge.l}</span>
          {st.unit && <span className="text-slate-400 text-xs">{t("Environment", "البيئة")}: <b className="text-slate-200">{st.unit.environment}</b> · ICV: <b className="text-slate-200" dir="ltr">{st.unit.icv_last}</b></span>}
        </div>
        {sum.total > 0 && (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 text-center" data-testid="zatca-docs">
            {[[t("Issued", "صادرة"), sum.total, "text-slate-100"], [t("Reported", "مُبلَّغة"), sum.reported, "text-emerald-300"], [t("Pending", "قيد الإرسال"), sum.pending, "text-amber-300"], [t("Rejected", "مرفوضة"), sum.rejected, "text-rose-300"]].map(([l, n, c], i) => (
              <div key={i} className="rounded-xl border border-slate-800 bg-slate-950/60 p-2"><div className="text-[11px] text-slate-400">{l as string}</div><div className={`text-lg font-black ${c as string}`} dir="ltr">{n as number}</div></div>
            ))}
          </div>
        )}
      </div>

      {liveUnitId != null && (
        <div className={`${CARD} p-4 space-y-3`} data-testid="zatca-sweep">
          <h2 className="text-sm font-black text-slate-100">{t("Pending documents", "المستندات المعلّقة")}</h2>
          <p className="text-xs text-slate-400">{t("Documents signed but not yet reported (connection loss), and posted sales that were never issued (offline or credit sales that were not printed). Pressing the button sends them in batches; nothing from before activation is touched.", "مستندات موقّعة لم تُبلَّغ بعد (انقطاع اتصال)، ومبيعات مرحّلة لم تُصدَر قط (بيع غير متصل أو آجل لم يُطبع). الزر يرسلها على دفعات، ولا يمس ما سبق التفعيل.")}</p>
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-sm text-slate-200" data-testid="zatca-pending">{pend ? (pendingTotal === 0 ? t("Nothing pending", "لا يوجد معلّق") : t(`${pend.stuck} awaiting report · ${pend.toIssue} not issued`, `${pend.stuck} بانتظار الإبلاغ · ${pend.toIssue} لم يُصدَر`)) : t("Checking…", "جارٍ الفحص…")}</span>
            <button className={BTN} disabled={sweeping || pendingTotal === 0} onClick={() => void sweep()} data-testid="zatca-sweep-go">{sweeping ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />}{sweeping ? t("Sending…", "جارٍ الإرسال…") : t("Send pending now", "إرسال المعلّق الآن")}</button>
          </div>
          {sweepMsg && <div className={`rounded-xl border p-3 text-sm ${sweepMsg.kind === "ok" ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200" : sweepMsg.kind === "warn" ? "border-amber-500/40 bg-amber-500/10 text-amber-200" : "border-rose-500/40 bg-rose-500/10 text-rose-200"}`} role="status" data-testid="zatca-sweep-msg">{sweepMsg.text}</div>}
        </div>
      )}

      {st.state !== "active" && (
        <div className={`${CARD} p-4 space-y-3`} data-testid="zatca-activate">
          <h2 className="text-sm font-black text-slate-100">{t("Activate this branch", "تفعيل هذا الفرع")}</h2>
          <div>
            <label className="block text-xs font-bold text-slate-300 mb-1">{t("Environment", "البيئة")}</label>
            <SearchSelect<string> value={env} onChange={(v) => setEnv((v || "sandbox") as Env)} testId="zatca-env"
              options={[{ value: "sandbox", label: t("Sandbox (testing, no legal effect)", "تجريبية (اختبار بلا أثر نظامي)") }, { value: "simulation", label: t("Simulation (pre-production)", "محاكاة (قبل الإنتاج)") }, { value: "production", label: t("Production (real invoices)", "إنتاج (فواتير حقيقية)") }]} />
          </div>
          {gaps.length > 0 && (
            <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200" data-testid="zatca-gaps">
              <b>{t("Complete the branch's national address first:", "أكمل العنوان الوطني للفرع أولًا:")}</b>
              <ul className="mt-1 list-disc ps-5">{gaps.map((g) => <li key={g}>{ar ? GAP_LABEL[g].ar : GAP_LABEL[g].en}</li>)}</ul>
              <div className="mt-1 text-amber-300/80">{t("Use the client's current National Address certificate; it is printed on every real invoice.", "استخدم شهادة العنوان الوطني الحالية للعميل؛ فهو يُطبع على كل فاتورة حقيقية.")}</div>
            </div>
          )}
          <div>
            <label className="block text-xs font-bold text-slate-300 mb-1">{t("One-time code (OTP) from the Fatoora portal", "رمز التحقق OTP من بوابة فاتورة")}</label>
            <input className={INPUT} dir="ltr" inputMode="numeric" maxLength={6} value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))} placeholder="123456" data-testid="zatca-otp" />
            <p className="mt-1 text-[11px] text-slate-400">{env === "sandbox" ? t("Sandbox accepts any 6 digits.", "البيئة التجريبية تقبل أي 6 أرقام.") : t("Generated by the tax-account holder in the Fatoora portal (Onboard new solution unit). It expires quickly and is never stored.", "يُنشئه صاحب الحساب الضريبي من بوابة فاتورة (إضافة وحدة حل جديدة). ينتهي سريعًا ولا يُخزَّن.")}</p>
          </div>
          <button className={BTN} disabled={!canGo} onClick={() => void activate()} data-testid="zatca-go">{busy ? <Loader2 size={15} className="animate-spin" /> : <CheckCircle2 size={15} />}{busy ? t("Activating…", "جارٍ التفعيل…") : t("Activate", "تفعيل")}</button>
        </div>
      )}

      {msg && <div className={`rounded-xl border p-3 text-sm ${msg.kind === "ok" ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200" : "border-rose-500/40 bg-rose-500/10 text-rose-200"}`} role="status" data-testid="zatca-msg">{msg.text}</div>}
    </div>
  );
}
