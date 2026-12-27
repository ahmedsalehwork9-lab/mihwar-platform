// حالة الحسابات والتجربة — لأدمن المنصة فقط: إيقاف/تفعيل/تمديد التجربة لكل مجموعة.
// الخادم يفرض is_admin() داخل الدالة platform_set_org_subscription
// (يتطلب supabase/proposals/20261227_account_lock.sql).
import { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2, Lock, Search } from "lucide-react";
import { useLang } from "../../context/LanguageContext";
import { useAuth } from "../../context/AuthContext";
import { supabase } from "../lib/supabase";
import DatePicker from "../../components/ui/DatePicker";
import { STATUS_AR, STATUS_EN, STATUS_OPTIONS, lockReason, todayIn, trialDaysLeft, validateChange } from "../lib/accountLock";

type Org = { id: number; name: string; subscription_status: string | null; trial_started_at: string | null; trial_ends_at: string | null; is_internal: boolean | null; timezone: string | null };
const CARD = "rounded-2xl border border-slate-800 bg-slate-900";
const errText = (e: unknown): string => (e && typeof e === "object" && "message" in e ? String((e as { message: unknown }).message) : String(e));
const addDays = (iso: string, n: number): string => { const d = new Date(iso + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

export default function AccountStatusPage() {
  const { t, isRTL } = useLang();
  const { isAdmin } = useAuth();
  const [orgs, setOrgs] = useState<Org[]>([]);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [editId, setEditId] = useState<number | null>(null);
  const [status, setStatus] = useState("trial");
  const [ends, setEnds] = useState("");
  const [reason, setReason] = useState("");

  const load = useCallback(async () => {
    const { data, error } = await supabase.from("organizations").select("id, name, subscription_status, trial_started_at, trial_ends_at, is_internal, timezone").order("id");
    if (error) { setMsg({ ok: false, text: errText(error) }); return; }
    setOrgs((data as Org[]) || []);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    return orgs.filter((o) => !s || o.name.toLowerCase().includes(s) || String(o.id) === s || (STATUS_AR[o.subscription_status || ""] || "").includes(s) || (o.subscription_status || "").includes(s));
  }, [orgs, q]);

  const apply = async (o: Org, st: string, tEnds: string, why: string) => {
    const bad = validateChange(st, tEnds);
    if (bad) { setMsg({ ok: false, text: bad === "trial_needs_date" ? t("Trial needs an end date.", "الحالة التجريبية تتطلب تاريخ انتهاء.") : t("Invalid status.", "حالة غير صحيحة.") }); return; }
    setBusy(true); setMsg(null);
    const { error } = await supabase.rpc("platform_set_org_subscription", { p_org: o.id, p_status: st, p_trial_ends: st === "trial" ? tEnds : null, p_reason: why || null });
    setBusy(false);
    if (error) { setMsg({ ok: false, text: /does not exist|42883|PGRST202/i.test(error.message) ? t("The function is not installed on the database yet.", "الدالة غير مثبتة على قاعدة البيانات بعد.") : errText(error) }); return; }
    setMsg({ ok: true, text: t(`Saved: ${o.name}`, `تم الحفظ: ${o.name}`) });
    setEditId(null); setReason(""); await load();
  };

  if (!isAdmin) return <div className="p-6 text-slate-300" dir={isRTL ? "rtl" : "ltr"}>{t("Admins only.", "للأدمن فقط.")}</div>;

  return (
    <div className="p-4 md:p-6 max-w-5xl mx-auto space-y-4" dir={isRTL ? "rtl" : "ltr"} data-testid="account-status-page">
      <div className="flex items-center gap-2"><Lock size={20} className="text-amber-300" /><h1 className="text-xl font-black text-white">{t("Accounts & trial status", "حالة الحسابات والتجربة")}</h1></div>
      <p className="text-xs text-slate-300 leading-relaxed">{t("When a trial ends (the day after its end date) or an account is suspended, its users can no longer work: the app shows a stop screen and the database refuses writes. Platform admins are never locked. A trial without an end date never expires.", "عند انتهاء التجربة (اليوم التالي لتاريخ الانتهاء) أو إيقاف الحساب، لا يستطيع مستخدموه العمل: يظهر لهم شاشة إيقاف وترفض القاعدة أي كتابة. أدمن المنصة لا يُوقَف أبدًا. التجربة بلا تاريخ انتهاء لا تنتهي.")}</p>
      <div className="relative">
        <Search size={16} className="absolute top-1/2 -translate-y-1/2 start-3 text-slate-400" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Search by name, number or status…", "ابحث بالاسم أو الرقم أو الحالة…")} className="w-full h-10 ps-9 pe-3 rounded-xl bg-slate-950 border border-slate-700 text-sm text-slate-100" data-testid="account-status-search" />
      </div>
      {msg && <div className={`rounded-xl border p-3 text-sm ${msg.ok ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200" : "border-red-500/40 bg-red-500/10 text-red-200"}`}>{msg.text}</div>}
      <div className="space-y-3">
        {rows.map((o) => {
          const lk = lockReason({ subscription_status: o.subscription_status, trial_ends_at: o.trial_ends_at, is_internal: !!o.is_internal, timezone: o.timezone });
          const today = todayIn(o.timezone);
          const dl = trialDaysLeft(o.trial_ends_at, today);
          const st = o.subscription_status || "active";
          return (
            <div key={o.id} className={`${CARD} p-4 space-y-3`} data-testid={`acc-${o.id}`}>
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-black text-white">{o.name}</span><span className="text-xs text-slate-400">#{o.id}</span>
                <span className="text-xs font-bold px-2 py-0.5 rounded-lg bg-slate-800 text-slate-100">{t(STATUS_EN[st] || st, STATUS_AR[st] || st)}</span>
                {lk ? <span className="text-xs font-black px-2 py-0.5 rounded-lg bg-red-500/20 text-red-200">{t("Stopped", "موقوف فعليًا")}</span> : <span className="text-xs font-black px-2 py-0.5 rounded-lg bg-emerald-500/20 text-emerald-200">{t("Working", "يعمل")}</span>}
                {o.is_internal && <span className="text-xs px-2 py-0.5 rounded-lg bg-blue-500/20 text-blue-200">{t("Internal (never locked)", "داخلي (لا يُوقَف)")}</span>}
              </div>
              <div className="text-xs text-slate-300 flex flex-wrap gap-x-5 gap-y-1">
                <span>{t("Trial start", "بداية التجربة")}: <b className="[direction:ltr] inline-block">{o.trial_started_at?.slice(0, 10) || "—"}</b></span>
                <span>{t("Trial end", "نهاية التجربة")}: <b className="[direction:ltr] inline-block">{o.trial_ends_at?.slice(0, 10) || t("none (never expires)", "لا يوجد (لا تنتهي)")}</b></span>
                {st === "trial" && dl != null && <span>{dl >= 0 ? t(`${dl} day(s) left`, `متبقّي ${dl} يوم`) : t(`ended ${-dl} day(s) ago`, `انتهت منذ ${-dl} يوم`)}</span>}
              </div>
              <div className="flex flex-wrap gap-2">
                {st !== "suspended" && <button type="button" disabled={busy} onClick={() => { if (window.confirm(t(`Stop account "${o.name}" now?`, `إيقاف حساب «${o.name}» الآن؟`))) void apply(o, "suspended", "", "manual suspend"); }} className="h-9 px-3 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-bold">{t("Stop now", "إيقاف الآن")}</button>}
                {st !== "active" && <button type="button" disabled={busy} onClick={() => void apply(o, "active", "", "reactivate")} className="h-9 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold">{t("Activate (paid)", "تفعيل (مدفوع)")}</button>}
                {[7, 14, 30].map((n) => (
                  <button key={n} type="button" disabled={busy} onClick={() => { const base = o.trial_ends_at && o.trial_ends_at.slice(0, 10) > today ? o.trial_ends_at.slice(0, 10) : today; void apply(o, "trial", addDays(base, n), `extend ${n}d`); }} className="h-9 px-3 rounded-lg bg-slate-700 hover:bg-slate-600 text-white text-xs font-bold">{t(`Extend ${n} days`, `تمديد ${n} يوم`)}</button>
                ))}
                <button type="button" onClick={() => { setEditId(editId === o.id ? null : o.id); setStatus(st); setEnds(o.trial_ends_at?.slice(0, 10) || addDays(today, 30)); setReason(""); }} className="h-9 px-3 rounded-lg border border-slate-600 text-slate-100 text-xs font-bold">{t("Edit…", "تعديل…")}</button>
              </div>
              {editId === o.id && (
                <div className="rounded-xl border border-slate-700 bg-slate-950 p-3 grid gap-3 md:grid-cols-3" data-testid="acc-edit">
                  <label className="text-xs text-slate-300 space-y-1 block">{t("Status", "الحالة")}
                    <select value={status} onChange={(e) => setStatus(e.target.value)} className="w-full h-10 rounded-lg bg-slate-900 border border-slate-700 text-sm text-slate-100 px-2">
                      {STATUS_OPTIONS.map((s) => <option key={s} value={s}>{t(STATUS_EN[s], STATUS_AR[s])}</option>)}
                    </select>
                  </label>
                  {status === "trial" && <label className="text-xs text-slate-300 space-y-1 block">{t("Trial end date", "تاريخ انتهاء التجربة")}<DatePicker value={ends} onChange={(e) => setEnds(e.target.value)} /></label>}
                  <label className="text-xs text-slate-300 space-y-1 block">{t("Reason (optional)", "السبب (اختياري)")}
                    <input value={reason} onChange={(e) => setReason(e.target.value)} className="w-full h-10 rounded-lg bg-slate-900 border border-slate-700 text-sm text-slate-100 px-2" />
                  </label>
                  <div className="md:col-span-3 flex gap-2">
                    <button type="button" disabled={busy} onClick={() => void apply(o, status, ends, reason)} className="h-9 px-4 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold inline-flex items-center gap-1">{busy && <Loader2 size={14} className="animate-spin" />}{t("Save", "حفظ")}</button>
                    <button type="button" onClick={() => setEditId(null)} className="h-9 px-4 rounded-lg border border-slate-600 text-slate-100 text-xs font-bold">{t("Cancel", "إلغاء")}</button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
        {rows.length === 0 && <div className="text-sm text-slate-400 p-4">{t("No results.", "لا توجد نتائج.")}</div>}
      </div>
    </div>
  );
}
