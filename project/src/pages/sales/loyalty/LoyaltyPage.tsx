// =============================================================
// LoyaltyPage.tsx — إعدادات نقاط الولاء وأرصدة العملاء. عربي/إنجليزي، بحث ذكي، وضوح في الوضعين.
// الكسب تلقائي عند ترحيل فاتورة لعميل. الاستبدال دالة جاهزة في القاعدة (loyalty_redeem) وسيُربط بالفاتورة لاحقًا.
// =============================================================
import { useCallback, useEffect, useMemo, useState } from "react";
import { Gift, Save } from "lucide-react";
import { notify } from "../../../components/Toaster";
import { useAuth } from "../../../context/AuthContext";
import { useLang } from "../../../context/LanguageContext";
import * as DB from "../../lib/accountingDb";
import { smartMatch } from "../../lib/smartSearch";
import * as API from "./loyaltyApi";
import { DEFAULT_SETTINGS, buildBalanceRows, cashbackPct, discountFor, pointsFor, toForm, validateSettings, type LoyaltySettings, type SettingsErr, type SettingsForm } from "./loyaltyLogic";

const CARD = "rounded-2xl border border-slate-800 bg-slate-900/60";
const INPUT = "w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100";
const LBL = "block text-[11px] font-bold text-slate-400 mb-1";

export default function LoyaltyPage(): JSX.Element {
  const { t } = useLang();
  const auth = useAuth() as unknown as { ownedShopId: number | null; branches?: { id: number }[] };
  const [org, setOrg] = useState<{ id: number; name: string } | null>(null);
  const [form, setForm] = useState<SettingsForm>(toForm(DEFAULT_SETTINGS)); const [saved, setSaved] = useState<LoyaltySettings>(DEFAULT_SETTINGS);
  const [rows, setRows] = useState<ReturnType<typeof buildBalanceRows>>([]); const [q, setQ] = useState(""); const [busy, setBusy] = useState(false); const [err, setErr] = useState<SettingsErr | null>(null);

  useEffect(() => { let on = true; void (async () => { const o = await DB.getOrgForBranch(auth.ownedShopId ?? auth.branches?.[0]?.id ?? null); if (on && o) setOrg(o); })(); return () => { on = false; }; }, [auth.ownedShopId, auth.branches]);
  const load = useCallback(async () => {
    if (!org) return;
    const [s, cust, bal] = await Promise.all([API.fetchSettings(org.id), DB.fetchParties(org.id, "customer"), API.fetchBalances(org.id)]);
    setSaved(s); setForm(toForm(s)); setRows(buildBalanceRows(cust.filter((c) => c.is_active !== false).map((c) => ({ id: c.id, name: c.name, phone: c.phone ?? null })), bal));
  }, [org]);
  useEffect(() => { void load(); }, [load]);

  const preview = useMemo(() => { const v = validateSettings(form); return v.ok ? v.value : null; }, [form]);
  const dirty = useMemo(() => JSON.stringify(toForm(saved)) !== JSON.stringify(form), [saved, form]);
  const ERR: Record<SettingsErr, string> = { cpp: t("Amount per point must be greater than zero.", "المبلغ لكل نقطة يجب أن يكون أكبر من صفر."), value: t("Point value cannot be negative.", "قيمة النقطة لا تكون سالبة."), min: t("Minimum redeem must be a whole number (0 or more).", "الحد الأدنى للاستبدال عدد صحيح (0 أو أكثر).") };

  const save = async (): Promise<void> => {
    if (!org) return; const v = validateSettings(form);
    if (!v.ok) { setErr(v.error); return; } setErr(null); setBusy(true);
    const r = await API.saveSettings(org.id, v.value); setBusy(false);
    if (!r.ok) { notify(t("Could not save: ", "تعذّر الحفظ: ") + (r.error ?? "")); return; }
    notify(t("Loyalty settings saved.", "تم حفظ إعدادات الولاء.")); void load();
  };
  const shown = useMemo(() => rows.filter((r) => !q.trim() || smartMatch(`${r.name} ${r.phone ?? ""}`, q)), [rows, q]);
  const totalPoints = useMemo(() => rows.reduce((s, r) => s + r.points, 0), [rows]);

  return (
    <div className="space-y-4" data-testid="loyalty-page">
      <div className="flex items-center gap-2"><Gift size={18} className="text-amber-400" /><h2 className="text-lg font-bold text-white">{t("Loyalty points", "نقاط الولاء")}</h2></div>
      <div className={`${CARD} p-4 space-y-3`}>
        <label className="flex items-center gap-2 text-sm text-slate-200"><input type="checkbox" className="w-4 h-4 accent-blue-500" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} data-testid="loy-active" />{t("Enable loyalty points", "تفعيل نقاط الولاء")}</label>
        <div className="grid gap-3 sm:grid-cols-3">
          <div><label className={LBL}>{t("SAR spent per 1 point", "كل كم ريال = نقطة")}</label><input className={INPUT} dir="ltr" inputMode="decimal" value={form.currencyPerPoint} onChange={(e) => setForm({ ...form, currencyPerPoint: e.target.value })} data-testid="loy-cpp" /></div>
          <div><label className={LBL}>{t("Value of 1 point on redeem (SAR)", "قيمة النقطة عند الاستبدال (ريال)")}</label><input className={INPUT} dir="ltr" inputMode="decimal" value={form.pointValue} onChange={(e) => setForm({ ...form, pointValue: e.target.value })} data-testid="loy-value" /></div>
          <div><label className={LBL}>{t("Minimum points to redeem", "الحد الأدنى للاستبدال (نقطة)")}</label><input className={INPUT} dir="ltr" inputMode="numeric" value={form.minRedeem} onChange={(e) => setForm({ ...form, minRedeem: e.target.value })} data-testid="loy-min" /></div>
        </div>
        {err && <div className="text-xs text-red-300" role="alert">{ERR[err]}</div>}
        {preview && <p className="text-xs text-slate-300 bg-slate-800/60 border border-slate-700 rounded-lg p-2" data-testid="loy-preview">
          {t(`Example: a SAR 1,000 invoice earns ${pointsFor(1000, preview.currency_per_point)} points; ${preview.min_redeem_points} points = SAR ${discountFor(preview.min_redeem_points, preview.point_value).toFixed(2)}. Effective return ≈ ${cashbackPct(preview)}%.`,
            `مثال: فاتورة 1,000 ريال تمنح ${pointsFor(1000, preview.currency_per_point)} نقطة؛ و${preview.min_redeem_points} نقطة = ${discountFor(preview.min_redeem_points, preview.point_value).toFixed(2)} ريال. العائد الفعلي ≈ ${cashbackPct(preview)}٪.`)}</p>}
        <div className="flex justify-end"><button type="button" onClick={() => void save()} disabled={busy || !org || !dirty} className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-bold bg-blue-600 text-white hover:bg-blue-500 disabled:opacity-40" data-testid="loy-save"><Save size={14} />{busy ? t("Saving…", "جارٍ الحفظ…") : t("Save", "حفظ")}</button></div>
        <p className="text-[11px] text-slate-500">{t("Points are earned automatically when a sales invoice is posted for a customer (once per invoice). Redeeming points on the invoice is not connected yet.", "تُكسب النقاط تلقائيًا عند ترحيل فاتورة مبيعات لعميل (مرة واحدة لكل فاتورة). استبدال النقاط داخل الفاتورة لم يُربط بعد.")}</p>
      </div>

      <div className={`${CARD} p-4`}>
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <h3 className="font-bold text-sm text-white">{t("Customer balances", "أرصدة العملاء")}</h3>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Search customer / phone", "بحث بالعميل / الجوال")} className={`${INPUT} sm:max-w-xs`} data-testid="loy-search" />
        </div>
        <div className="overflow-x-auto rounded-xl border border-slate-800">
          <table className="w-full text-sm"><thead className="bg-slate-950 text-xs text-slate-400"><tr><th className="p-2 text-start">{t("Customer", "العميل")}</th><th className="p-2 text-start">{t("Phone", "الجوال")}</th><th className="p-2 text-end">{t("Points", "النقاط")}</th><th className="p-2 text-end">{t("Value (SAR)", "القيمة (ريال)")}</th></tr></thead>
            <tbody>{shown.map((r) => (
              <tr key={r.id} className="border-t border-slate-800" data-testid="loy-row"><td className="p-2 text-slate-100">{r.name}</td><td className="p-2 text-slate-400" dir="ltr">{r.phone || "—"}</td>
                <td className="p-2 text-end font-mono tabular-nums text-amber-300" dir="ltr">{r.points}</td><td className="p-2 text-end font-mono tabular-nums text-slate-200" dir="ltr">{discountFor(r.points, saved.point_value).toFixed(2)}</td></tr>))}
              {shown.length === 0 && <tr><td colSpan={4} className="p-6 text-center text-slate-500 text-sm">{t("No customers found.", "لا يوجد عملاء.")}</td></tr>}</tbody></table>
        </div>
        <div className="text-xs text-slate-400 mt-2">{shown.length} {t("customer(s)", "عميل")} · {t("Total outstanding points", "إجمالي النقاط القائمة")}: <b className="text-amber-300 font-mono" dir="ltr">{totalPoints}</b></div>
      </div>
    </div>
  );
}
