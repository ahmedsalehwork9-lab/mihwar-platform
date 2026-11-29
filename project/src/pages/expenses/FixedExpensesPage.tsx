// =============================================================
// src/pages/expenses/FixedExpensesPage.tsx
//
// المصروفات الثابتة + نقطة التعادل — لكل فرع.
// التخزين الآن على Supabase (cafeDb) فيتزامن بين كل المتصفحات.
// • رواتب تفصيلية + مصروفات ثابتة أخرى + تبويب نقطة التعادل.
// • يسحب المبيعات والمشتريات من Supabase، والتحويلات من الطلبات.
// =============================================================

import { useMemo, useState, useEffect } from "react";
import { useAuth } from "../../context/AuthContext";
import { useLang } from "../../context/LanguageContext";
import { dl } from "../lib/dispLabels";
import { supabase } from "../lib/supabase";
import {
  fetchSalesWithMigration, fetchPurchasesWithMigration,
  getSettingWithMigration, setSetting, SETTING_KEYS, LOCAL_KEYS,
} from "../lib/cafeDb";
import { logoBox, contactFooter, waQrDataUrl, SUPPORT_WA } from "../lib/reportChrome";

import { curAr } from "../lib/orgConfig";
import DatePicker from '../../components/ui/DatePicker';
type SalType = "daily" | "weekly" | "monthly";
type Salary = { id: number; name: string; title: string; type: SalType; amount: string; count: string; note: string };
type FEItem = { id: number; name: string; amount: string; dueDate: string; payment: string; inBE: boolean; note: string };
type FEConfig = { salaries: Salary[]; items: FEItem[]; targetUplift: string };

const PAY_OPTS = ["نقدي", "شبكة (مدى)", "تحويل بنكي", "استقطاع", "آجل"];
const SAL_TYPES: { v: SalType; l: string; def: number }[] = [
  { v: "monthly", l: "شهري", def: 1 }, { v: "weekly", l: "أسبوعي", def: 4 }, { v: "daily", l: "يومي", def: 30 },
];
const DEFAULT_ITEM_NAMES = ["إيجار الفرع", "كهرباء ومياه", "إنترنت/اتصالات", "نظافة وصيانة ثابتة", "اشتراكات وبرامج", "تمويل/استقطاع", "مصروفات ثابتة أخرى"];

const fmt = (n: number) => (Math.round(n * 100) / 100).toLocaleString("en-US", { maximumFractionDigits: 2 });
const num = (v: string) => parseFloat(v) || 0;
const uid = () => Date.now() + Math.random();

const newSalary = (): Salary => ({ id: uid(), name: "", title: "", type: "monthly", amount: "", count: "", note: "" });
const seedItems = (): FEItem[] => DEFAULT_ITEM_NAMES.map((nm) => ({ id: uid(), name: dl(nm), amount: "", dueDate: "", payment: PAY_OPTS[0], inBE: true, note: "" }));
const defaultConfig = (): FEConfig => ({ salaries: [newSalary()], items: seedItems(), targetUplift: "40" });

const salaryMonthly = (s: Salary) => {
  const amt = num(s.amount); const st = SAL_TYPES.find((x) => x.v === s.type)!;
  const cnt = s.count.trim() ? num(s.count) : st.def;
  return s.type === "monthly" ? amt : amt * cnt;
};

export default function FixedExpensesPage() {
  const { t, isRTL } = useLang();
  const dir = isRTL ? "rtl" : "ltr";
  const { ownedShopId } = (useAuth() as any) ?? {};
  const [branch, setBranch] = useState<string>("");
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const waNum = SUPPORT_WA;
  const [qr, setQr] = useState<string>("");
  useEffect(() => {
    let active = true;
    (async () => {
      if (!ownedShopId) { setBranch(""); setLogoUrl(null); return; }
      const { data } = await supabase.from("shops").select("shop_name, logo_url").eq("id", ownedShopId).single();
      if (active && data) {
        setBranch((data as any).shop_name ?? "");
        setLogoUrl((data as any).logo_url ?? null);
      }
    })();
    return () => { active = false; };
  }, [ownedShopId]);
  useEffect(() => { let a = true; (async () => { const d = await waQrDataUrl(waNum); if (a) setQr(d); })(); return () => { a = false; }; }, [waNum]);

  // تحويلات الفرع (طلبات) من Supabase
  const [orders, setOrders] = useState<any[]>([]);
  useEffect(() => {
    let active = true;
    (async () => {
      if (!ownedShopId) { setOrders([]); return; }
      const { data } = await supabase
        .from("orders")
        .select("id, from_shop_id, to_shop_id, status, total_amount, created_at")
        .or(`from_shop_id.eq.${ownedShopId},to_shop_id.eq.${ownedShopId}`);
      if (active) setOrders(data || []);
    })();
    return () => { active = false; };
  }, [ownedShopId]);

  // مبيعات ومشتريات الفرع من Supabase (لحساب المقترحات)
  const [salesRows, setSalesRows] = useState<any[]>([]);
  const [purchRows, setPurchRows] = useState<any[]>([]);
  useEffect(() => {
    let active = true;
    (async () => {
      const s = await fetchSalesWithMigration(ownedShopId ?? null);
      const p = await fetchPurchasesWithMigration(ownedShopId ?? null);
      if (!active) return;
      setSalesRows(s || []); setPurchRows(p || []);
    })();
    return () => { active = false; };
  }, [ownedShopId]);

  const [tab, setTab] = useState<"fixed" | "breakeven">("fixed");
  useEffect(() => { try { if (sessionStorage.getItem("mihwar_open_tab") === "fixed-expenses") { setTab("breakeven"); sessionStorage.removeItem("mihwar_open_tab"); } } catch (e) {} }, []);

  // ── إعداد المصروفات (ثابت لكل فرع، مخزّن على Supabase) ──
  const [salaries, setSalaries] = useState<Salary[]>([newSalary()]);
  const [items, setItems] = useState<FEItem[]>(seedItems());
  const [targetUplift, setTargetUplift] = useState("40");
  const [ready, setReady] = useState(false);

  useEffect(() => {
    (async () => {
      const cfg = await getSettingWithMigration(ownedShopId ?? null, SETTING_KEYS.fixedExpenses, LOCAL_KEYS.FE_LKEY, defaultConfig());
      setSalaries(Array.isArray(cfg?.salaries) && cfg.salaries.length ? cfg.salaries : [newSalary()]);
      setItems(Array.isArray(cfg?.items) && cfg.items.length ? cfg.items : seedItems());
      setTargetUplift(cfg?.targetUplift || "40");
      setReady(true);
    })();
  }, [ownedShopId]);
  useEffect(() => { if (ready) setSetting(ownedShopId ?? null, SETTING_KEYS.fixedExpenses, { salaries, items, targetUplift } as FEConfig); }, [salaries, items, targetUplift, ready, ownedShopId]);

  const addSalary = () => setSalaries((p) => [...p, newSalary()]);
  const delSalary = (id: number) => setSalaries((p) => (p.length > 1 ? p.filter((r) => r.id !== id) : [newSalary()]));
  const editSalary = (id: number, patch: Partial<Salary>) => setSalaries((p) => p.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const addItem = () => setItems((p) => [...p, { id: uid(), name: "", amount: "", dueDate: "", payment: PAY_OPTS[0], inBE: true, note: "" }]);
  const delItem = (id: number) => setItems((p) => p.filter((r) => r.id !== id));
  const editItem = (id: number, patch: Partial<FEItem>) => setItems((p) => p.map((r) => (r.id === id ? { ...r, ...patch } : r)));

  const salariesTotal = useMemo(() => salaries.reduce((s, r) => s + salaryMonthly(r), 0), [salaries]);
  const itemsTotal = useMemo(() => items.reduce((s, r) => s + num(r.amount), 0), [items]);
  const fixedTotal = salariesTotal + itemsTotal;
  const fixedForBE = useMemo(() => salariesTotal + items.filter((r) => r.inBE).reduce((s, r) => s + num(r.amount), 0), [salariesTotal, items]);

  // ── نقطة التعادل ──
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const suggSales = useMemo(() => salesRows.filter((e) => (e.date || "").slice(0, 7) === month).reduce((s, e) => s + (e.gAct || 0), 0), [salesRows, month]);
  const suggPurch = useMemo(() => purchRows.filter((e) => (e.date || "").slice(0, 7) === month).reduce((s, e) => s + ((e.subtotal ?? e.total) || 0), 0), [purchRows, month]);
  const transfers = useMemo(() => {
    const inMonth = orders.filter((o) => (o.created_at || "").slice(0, 7) === month && (o.status === "completed" || o.status === "partially_approved"));
    const transIn = inMonth.filter((o) => o.to_shop_id === ownedShopId).reduce((s, o) => s + (o.total_amount || 0), 0);
    const transOut = inMonth.filter((o) => o.from_shop_id === ownedShopId).reduce((s, o) => s + (o.total_amount || 0), 0);
    return { transIn, transOut };
  }, [orders, month, ownedShopId]);
  const suggVar = suggPurch + transfers.transIn - transfers.transOut;
  const [salesOv, setSalesOv] = useState("");
  const [varOv, setVarOv] = useState("");
  useEffect(() => { setSalesOv(""); setVarOv(""); }, [month, ownedShopId]);

  const actualSales = salesOv.trim() ? num(salesOv) : suggSales;
  const variableCosts = varOv.trim() ? num(varOv) : suggVar;

  const be = useMemo(() => {
    const varPct = actualSales > 0 ? variableCosts / actualSales : 0;
    const cm = 1 - varPct;
    const breakEven = cm > 0 ? fixedForBE / cm : 0;
    const dailyBE = breakEven / 30;
    const uplift = num(targetUplift) / 100;
    const target = breakEven * (1 + uplift);
    const achievement = target > 0 ? (actualSales / target) * 100 : 0;
    const beAchievement = breakEven > 0 ? (actualSales / breakEven) * 100 : 0;
    const profit = actualSales - variableCosts - fixedForBE;
    const scenarios = [
      { l: t("Minimum", "حد أدنى"), up: 35 }, { l: t("Base", "أساسي"), up: num(targetUplift) }, { l: t("Maximum", "حد أعلى"), up: 50 },
    ].map((s) => ({ ...s, target: breakEven * (1 + s.up / 100), diff: breakEven * (s.up / 100) }));
    return { varPct, cm, breakEven, dailyBE, target, achievement, beAchievement, profit, scenarios };
  }, [actualSales, variableCosts, fixedForBE, targetUplift]);

  // ── تصدير التعادل (تصميم محور) ──
  const buildBEHTML = () => {
    const now = new Date().toLocaleString("ar-SA");
    const card = (l: string, v: string, green = false) => `<div style="flex:1;background:#fff;border:1px solid #e5e7eb;border-radius:12px;padding:10px 14px;"><div style="font-size:10px;color:#6b7280;font-weight:700;">${l}</div><div style="font-size:16px;font-weight:800;margin-top:3px;color:${green ? "#15a06a" : "#111827"};">${v}</div></div>`;
    const header = `<div style="background:#0f1b2b;padding:16px 20px;display:flex;justify-content:space-between;align-items:center;"><div style="text-align:end;"><div style="font-size:20px;font-weight:800;color:#34d399;">${t("Break-even & target", "نقطة التعادل والمستهدف")}</div><div style="font-size:12px;color:#9fb3c8;">${t("Month:", "الشهر:")} ${month} — ${now}</div></div><div style="display:flex;align-items:center;gap:10px;"><div style="text-align:start;"><div style="font-size:18px;font-weight:800;color:#fff;">${t("MIHWAR", "محور")}</div><div style="font-size:9px;letter-spacing:3px;color:#9fb3c8;">MIHWAR PLATFORM</div></div>${logoBox(logoUrl)}</div></div>`;
    const cards = `<div style="display:flex;gap:10px;padding:14px 20px;background:#f8fafc;">${card(t("Branch", "الفرع"), branch || "—")}${card(t("Actual sales", "المبيعات الفعلية"), fmt(actualSales) + " " + curAr())}${card(t("Break-even", "نقطة التعادل"), fmt(be.breakEven) + " " + curAr(), true)}${card(t("Target", "المستهدف"), fmt(be.target) + " " + curAr(), true)}</div>`;
    const row = (l: string, v: string, note = "") => `<tr><td style="border:1px solid #e5e7eb;padding:6px 10px;font-size:12px;text-align:start;font-weight:600;color:#374151;">${l}</td><td style="border:1px solid #e5e7eb;padding:6px 10px;font-size:12px;text-align:center;font-weight:800;color:#0f1b2b;">${v}</td><td style="border:1px solid #e5e7eb;padding:6px 10px;font-size:11px;text-align:start;color:#6b7280;">${note}</td></tr>`;
    const metrics = `<div style="padding:8px 20px;"><table style="border-collapse:collapse;width:100%;max-width:640px;">
      ${row(t("Actual monthly sales", "المبيعات الشهرية الفعلية"), fmt(actualSales) + " " + curAr(), t("From Sales Reconciliation data", "من بيانات تسوية المبيعات"))}
      ${row(t("Monthly fixed costs", "التكاليف الثابتة الشهرية"), fmt(fixedForBE) + " " + curAr(), t("From the Fixed Expenses page", "من صفحة المصروفات الثابتة"))}
      ${row(t("Variable costs", "التكاليف المتغيرة"), fmt(variableCosts) + " " + curAr(), t("purchases + incoming transfer − outgoing transfer", "مشتريات + تحويل وارد − تحويل صادر"))}
      ${row(t("— incoming transfer (complete/partial)", "— تحويل وارد (مكتمل/جزئي)"), "+" + fmt(transfers.transIn) + " " + curAr(), t("Orders received by the branch", "طلبات واردة للفرع"))}
      ${row(t("— outgoing transfer (complete/partial)", "— تحويل صادر (مكتمل/جزئي)"), "−" + fmt(transfers.transOut) + " " + curAr(), t("Orders sent from the branch", "طلبات صادرة من الفرع"))}
      ${row(t("Variable cost ratio", "نسبة التكلفة المتغيرة"), (be.varPct * 100).toFixed(1) + "%", t("variable ÷ sales", "متغيرة ÷ مبيعات"))}
      ${row(t("Contribution margin", "هامش المساهمة"), (be.cm * 100).toFixed(1) + "%", t("1 − variable ratio", "1 − نسبة المتغيرة"))}
      ${row(t("Monthly break-even", "نقطة التعادل الشهرية"), fmt(be.breakEven) + " " + curAr(), t("fixed ÷ contribution margin", "ثابتة ÷ هامش المساهمة"))}
      ${row(t("Daily break-even", "نقطة التعادل اليومية"), fmt(be.dailyBE) + " " + curAr(), t("monthly ÷ 30", "شهري ÷ 30"))}
      ${row(t("Target", "المستهدف (Target)"), fmt(be.target) + " " + curAr(), t(`break-even × (1 + ${targetUplift}%)`, `تعادل × (1 + ${targetUplift}%)`))}
      ${row(t("Target achieved", "تحقيق المستهدف"), be.achievement.toFixed(1) + "%", t("sales ÷ target", "مبيعات ÷ المستهدف"))}
      ${row(t("Estimated net profit", "صافي الربح التقديري"), fmt(be.profit) + " " + curAr(), t("sales − variable − fixed", "مبيعات − متغيرة − ثابتة"))}
    </table></div>`;
    const scen = `<div style="padding:4px 20px 14px;"><div style="font-size:13px;font-weight:800;color:#0f1b2b;margin:6px 0;">${t("Target scenarios above break-even", "سيناريوهات المستهدف فوق نقطة التعادل")}</div>
      <table style="border-collapse:collapse;width:100%;max-width:640px;"><tr>${[t("Scenario", "السيناريو"), t("Uplift", "الزيادة"), "Target", t("Difference from break-even", "الفرق عن التعادل")].map((h) => `<th style="border:1px solid #d1d5db;padding:6px 8px;background:#14304d;color:#fff;font-size:11px;">${h}</th>`).join("")}</tr>
      ${be.scenarios.map((s) => `<tr><td style="border:1px solid #e5e7eb;padding:5px 8px;font-size:11px;text-align:start;">${s.l}</td><td style="border:1px solid #e5e7eb;padding:5px 8px;font-size:11px;text-align:center;">${s.up}%</td><td style="border:1px solid #e5e7eb;padding:5px 8px;font-size:11px;text-align:center;font-weight:800;color:#15a06a;">${fmt(s.target)}</td><td style="border:1px solid #e5e7eb;padding:5px 8px;font-size:11px;text-align:center;">${fmt(s.diff)}</td></tr>`).join("")}</table></div>`;
    const footer = `<div style="display:flex;justify-content:space-between;align-items:center;padding:12px 20px;border-top:1px solid #e5e7eb;color:#9ca3af;font-size:10px;gap:12px;"><div><div>${t("This report was generated automatically from the Fixed Expenses / Break-even page", "تم إنشاء هذا التقرير آليًا من صفحة المصروفات الثابتة / نقطة التعادل")}</div><div>${t("MIHWAR platform — MIHWAR B2B Marketplace", "منصة محور — MIHWAR B2B Marketplace")}</div></div>${contactFooter(waNum, qr)}</div>`;
    return `<div dir="${dir}" style="font-family:Tahoma,Arial,sans-serif;color:#1f2937;background:#fff;">${header}${cards}${metrics}${scen}${footer}</div>`;
  };
  const exportPDF = () => {
    const w = window.open("", "_blank", "width=1000,height=900"); if (!w) return;
    w.document.write(`<!DOCTYPE html><html dir="${dir}" lang="${isRTL ? 'ar' : 'en'}" style="color-scheme:light;background:#fff;"><head><meta charset="UTF-8"><meta name="color-scheme" content="light"><style>@page{size:A4 landscape;margin:8mm}@media print{html,body{-webkit-print-color-adjust:exact;print-color-adjust:exact}}</style><title>${t("Break-even —", "نقطة التعادل —")} ${branch}</title></head><body style="margin:0;background:#fff;">${buildBEHTML()}<script>window.onload=function(){window.print();}<\/script></body></html>`);
    w.document.close();
  };

  const upliftNum = num(targetUplift);

  // ================= UI =================
  return (
    <div className="p-4 lg:p-6 min-h-screen" dir={dir}>
      <div className="flex flex-wrap items-center justify-between gap-4 mb-5">
        <div>
          <h1 className="text-2xl font-black text-white flex items-center gap-3">
            <span className="w-10 h-10 rounded-xl bg-blue-500/10 flex items-center justify-center text-xl">🏦</span>
            {t("Fixed expenses & break-even", "المصروفات الثابتة ونقطة التعادل")}
          </h1>
          <p className="text-slate-500 text-sm mt-1">{t("Salaries & fixed expenses + break-even and target calculation", "الرواتب والمصروفات الثابتة + حساب نقطة التعادل والمستهدف")}</p>
        </div>
        <div className="bg-slate-900 border border-slate-800 rounded-xl px-4 py-2">
          <div className="text-[10px] text-slate-500 font-bold">{t("Branch", "الفرع")}</div>
          <div className="text-sm font-bold text-white">{branch || "—"}</div>
        </div>
      </div>

      <div className="inline-flex gap-1 bg-slate-900 border border-slate-800 rounded-2xl p-1 mb-5">
        {([["fixed", t("🏢 Fixed expenses", "🏢 المصروفات الثابتة")], ["breakeven", t("🎯 Break-even", "🎯 نقطة التعادل")]] as const).map(([k, label]) => (
          <button key={k} onClick={() => setTab(k)} className={`px-5 py-2.5 rounded-xl font-bold text-sm transition-all ${tab === k ? "bg-blue-600 text-white" : "text-slate-400 hover:text-slate-200"}`}>{label}</button>
        ))}
      </div>

      {/* ===== المصروفات الثابتة ===== */}
      {tab === "fixed" && (
        <>
          {/* الرواتب */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden mb-4">
            <div className="px-4 py-3 border-b border-slate-800 flex items-center gap-2"><span className="w-1 h-4 rounded bg-emerald-500" /><h2 className="text-sm font-bold text-white">{t("Salaries (detailed)", "الرواتب (تفصيلي)")}</h2><span className="text-[11px] text-emerald-400 font-bold mr-auto">{t("Monthly total:", "إجمالي شهري:")} {fmt(salariesTotal)} {curAr()}</span></div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse" style={{ minWidth: 820 }}>
                <thead><tr className="bg-slate-950">{[t("Employee name", "اسم الموظف"), t("Job title", "الوظيفة"), t("Salary type", "نوع الراتب"), t("Amount", "القيمة"), t("Count/month", "العدد/الشهر"), t("Monthly due", "المستحق الشهري"), t("Notes", "ملاحظات"), ""].map((h) => <th key={h} className="text-right text-[10px] font-bold text-slate-500 px-3 py-2 whitespace-nowrap">{h}</th>)}</tr></thead>
                <tbody>
                  {salaries.map((s) => {
                    const st = SAL_TYPES.find((x) => x.v === s.type)!;
                    return (
                      <tr key={s.id} className="border-t border-slate-800">
                        <td className="px-2 py-1.5"><input value={s.name} onChange={(e) => editSalary(s.id, { name: e.target.value })} placeholder={t("Name", "الاسم")} className="w-full min-w-[130px] bg-slate-950 border border-slate-700 rounded-lg text-white px-2 py-1.5 text-xs" /></td>
                        <td className="px-2 py-1.5"><input value={s.title} onChange={(e) => editSalary(s.id, { title: e.target.value })} placeholder={t("e.g. Barista", "مثال: باريستا")} className="w-full min-w-[110px] bg-slate-950 border border-slate-700 rounded-lg text-white px-2 py-1.5 text-xs" /></td>
                        <td className="px-2 py-1.5"><select value={s.type} onChange={(e) => editSalary(s.id, { type: e.target.value as SalType })} className="w-24 bg-slate-950 border border-slate-700 rounded-lg text-white px-2 py-1.5 text-xs">{SAL_TYPES.map((o) => <option key={o.v} value={o.v}>{dl(o.l)}</option>)}</select></td>
                        <td className="px-2 py-1.5"><input type="number" step="0.01" value={s.amount} onChange={(e) => editSalary(s.id, { amount: e.target.value })} placeholder="0" className="w-24 bg-slate-950 border border-slate-700 rounded-lg text-white px-2 py-1.5 text-center font-mono text-xs [direction:ltr]" /></td>
                        <td className="px-2 py-1.5">{s.type === "monthly" ? <span className="text-slate-600 text-xs">—</span> : <input type="number" value={s.count} onChange={(e) => editSalary(s.id, { count: e.target.value })} placeholder={String(st.def)} className="w-16 bg-slate-950 border border-slate-700 rounded-lg text-white px-2 py-1.5 text-center font-mono text-xs [direction:ltr]" />}</td>
                        <td className="px-2 py-1.5 text-center font-mono text-emerald-400 text-xs [direction:ltr] whitespace-nowrap">{fmt(salaryMonthly(s))}</td>
                        <td className="px-2 py-1.5"><input value={s.note} onChange={(e) => editSalary(s.id, { note: e.target.value })} placeholder={t("Note", "ملاحظة")} className="w-full min-w-[90px] bg-slate-950 border border-slate-700 rounded-lg text-white px-2 py-1.5 text-xs" /></td>
                        <td className="px-2 py-1.5 text-center"><button onClick={() => delSalary(s.id)} className="w-7 h-7 rounded-lg bg-red-500/10 text-red-400">✕</button></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <button onClick={addSalary} className="m-3.5 bg-blue-600/10 border border-dashed border-blue-500 text-blue-300 py-2.5 rounded-xl w-[calc(100%-28px)] font-bold text-xs">{t("+ Add employee", "+ إضافة موظف")}</button>
          </div>

          {/* مصروفات ثابتة أخرى */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden mb-4">
            <div className="px-4 py-3 border-b border-slate-800 flex items-center gap-2"><span className="w-1 h-4 rounded bg-blue-500" /><h2 className="text-sm font-bold text-white">{t("Other fixed expenses", "مصروفات ثابتة أخرى")}</h2><span className="text-[11px] text-slate-400 font-bold mr-auto">{t("Total:", "إجمالي:")} {fmt(itemsTotal)} {curAr()}</span></div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse" style={{ minWidth: 820 }}>
                <thead><tr className="bg-slate-950">{[t("Item", "البند"), t("Monthly amount", "القيمة الشهرية"), t("Due date", "تاريخ الاستحقاق"), t("Payment method", "طريقة الدفع"), t("Counts in break-even?", "يدخل في التعادل؟"), t("Notes", "ملاحظات"), ""].map((h) => <th key={h} className="text-right text-[10px] font-bold text-slate-500 px-3 py-2 whitespace-nowrap">{h}</th>)}</tr></thead>
                <tbody>
                  {items.map((r) => (
                    <tr key={r.id} className="border-t border-slate-800">
                      <td className="px-2 py-1.5"><input value={r.name} onChange={(e) => editItem(r.id, { name: e.target.value })} placeholder={t("Item name", "اسم البند")} className="w-full min-w-[150px] bg-slate-950 border border-slate-700 rounded-lg text-white px-2 py-1.5 text-xs" /></td>
                      <td className="px-2 py-1.5"><input type="number" step="0.01" value={r.amount} onChange={(e) => editItem(r.id, { amount: e.target.value })} placeholder="0" className="w-28 bg-slate-950 border border-slate-700 rounded-lg text-white px-2 py-1.5 text-center font-mono text-xs [direction:ltr]" /></td>
                      <td className="px-2 py-1.5"><DatePicker value={r.dueDate} onChange={(e) => editItem(r.id, { dueDate: e.target.value })} className="bg-slate-950 border border-slate-700 rounded-lg text-white px-2 py-1.5 text-xs [color-scheme:dark]" /></td>
                      <td className="px-2 py-1.5"><select value={r.payment} onChange={(e) => editItem(r.id, { payment: e.target.value })} className="w-28 bg-slate-950 border border-slate-700 rounded-lg text-white px-2 py-1.5 text-xs">{PAY_OPTS.map((o) => <option key={o} value={o}>{dl(o)}</option>)}</select></td>
                      <td className="px-2 py-1.5 text-center"><button onClick={() => editItem(r.id, { inBE: !r.inBE })} className={`text-xs font-bold px-3 py-1 rounded-full ${r.inBE ? "bg-emerald-500/15 text-emerald-400" : "bg-slate-600/20 text-slate-500"}`}>{r.inBE ? t("✓ Yes", "✓ نعم") : t("No", "لا")}</button></td>
                      <td className="px-2 py-1.5"><input value={r.note} onChange={(e) => editItem(r.id, { note: e.target.value })} placeholder={t("Source/note", "المصدر/ملاحظة")} className="w-full min-w-[110px] bg-slate-950 border border-slate-700 rounded-lg text-white px-2 py-1.5 text-xs" /></td>
                      <td className="px-2 py-1.5 text-center"><button onClick={() => delItem(r.id)} className="w-7 h-7 rounded-lg bg-red-500/10 text-red-400">✕</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <button onClick={addItem} className="m-3.5 bg-blue-600/10 border border-dashed border-blue-500 text-blue-300 py-2.5 rounded-xl w-[calc(100%-28px)] font-bold text-xs">{t("+ Add item", "+ إضافة بند")}</button>
          </div>

          {/* إجماليات */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4"><div className="text-[10px] text-slate-500 font-bold">{t("Total salaries", "إجمالي الرواتب")}</div><div className="text-xl font-black font-mono mt-1 text-white [direction:ltr]">{fmt(salariesTotal)} <span className="text-[11px] text-slate-500">{curAr()}</span></div></div>
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4"><div className="text-[10px] text-slate-500 font-bold">{t("Total other expenses", "إجمالي المصروفات الأخرى")}</div><div className="text-xl font-black font-mono mt-1 text-white [direction:ltr]">{fmt(itemsTotal)} <span className="text-[11px] text-slate-500">{curAr()}</span></div></div>
            <div className="bg-gradient-to-br from-blue-600/20 to-slate-900 border border-blue-500/20 rounded-2xl p-4"><div className="text-[10px] text-slate-400 font-bold">{t("Total fixed expenses", "إجمالي المصروفات الثابتة")}</div><div className="text-2xl font-black font-mono mt-1 text-emerald-400 [direction:ltr]">{fmt(fixedTotal)} <span className="text-xs text-slate-400">{curAr()}</span></div></div>
          </div>
        </>
      )}

      {/* ===== نقطة التعادل ===== */}
      {tab === "breakeven" && (
        <>
          <div className="flex flex-wrap items-end gap-3 mb-4">
            <div className="flex flex-col gap-1"><label className="text-[10px] text-slate-500 font-bold">{t("Month", "الشهر")}</label><input type="month" value={month} onChange={(e) => setMonth(e.target.value)} className="bg-slate-900 border border-slate-700 rounded-xl text-white px-3 py-2 text-sm [color-scheme:dark]" /></div>
            <div className="flex flex-col gap-1"><label className="text-[10px] text-slate-500 font-bold">{t("Target uplift %", "نسبة الزيادة المستهدفة %")}</label><input type="number" value={targetUplift} onChange={(e) => setTargetUplift(e.target.value)} className="w-32 bg-slate-900 border border-slate-700 rounded-xl text-white px-3 py-2 text-sm text-center font-mono [direction:ltr]" /></div>
            <button onClick={exportPDF} className="px-4 py-2.5 rounded-xl bg-red-500/10 border border-red-500/20 text-red-400 font-bold text-xs mr-auto">⬇ PDF</button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 mb-4">
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
              <div className="flex items-center justify-between mb-1"><span className="text-[10px] text-slate-500 font-bold">{t("Actual sales (monthly)", "المبيعات الفعلية (شهري)")}</span>{salesOv.trim() && <button onClick={() => setSalesOv("")} className="text-[10px] text-blue-400">{t("Use suggestion", "استخدم المقترح")}</button>}</div>
              <input type="number" value={salesOv} onChange={(e) => setSalesOv(e.target.value)} placeholder={fmt(suggSales)} className="w-full bg-slate-950 border border-slate-700 rounded-xl text-white px-3 py-2 text-lg font-mono text-center [direction:ltr]" />
              <div className="text-[10px] text-slate-500 mt-1">{t("Suggested from Sales Reconciliation:", "مقترح من تسوية المبيعات:")} {fmt(suggSales)} {curAr()}</div>
            </div>
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
              <div className="flex items-center justify-between mb-1"><span className="text-[10px] text-slate-500 font-bold">{t("Variable costs (monthly)", "التكاليف المتغيرة (شهري)")}</span>{varOv.trim() && <button onClick={() => setVarOv("")} className="text-[10px] text-blue-400">{t("Use suggestion", "استخدم المقترح")}</button>}</div>
              <input type="number" value={varOv} onChange={(e) => setVarOv(e.target.value)} placeholder={fmt(suggVar)} className="w-full bg-slate-950 border border-slate-700 rounded-xl text-white px-3 py-2 text-lg font-mono text-center [direction:ltr]" />
              <div className="text-[10px] text-slate-500 mt-1 leading-relaxed [direction:ltr] text-right">{t("Purchases", "مشتريات")} {fmt(suggPurch)} <span className="text-emerald-400">{t("+ incoming", "+ وارد")} {fmt(transfers.transIn)}</span> <span className="text-red-400">{t("− outgoing", "− صادر")} {fmt(transfers.transOut)}</span> = <b className="text-slate-300">{fmt(suggVar)}</b> {curAr()}</div>
            </div>
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
              <div className="text-[10px] text-slate-500 font-bold">{t("Fixed costs (from this page)", "التكاليف الثابتة (من الصفحة)")}</div>
              <div className="w-full text-lg font-mono text-center text-white [direction:ltr] py-2">{fmt(fixedForBE)}</div>
              <div className="text-[10px] text-slate-500 mt-1">{t("Salaries + items counted in break-even", "الرواتب + البنود الداخلة في التعادل")}</div>
            </div>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4"><div className="text-[10px] text-slate-500 font-bold">{t("Contribution margin", "هامش المساهمة")}</div><div className="text-xl font-black font-mono mt-1 text-white [direction:ltr]">{(be.cm * 100).toFixed(1)}%</div><div className="text-[10px] text-slate-600 mt-0.5">{t("Variable:", "متغيرة:")} {(be.varPct * 100).toFixed(1)}%</div></div>
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4"><div className="text-[10px] text-slate-500 font-bold">{t("Monthly break-even", "نقطة التعادل الشهرية")}</div><div className="text-xl font-black font-mono mt-1 text-amber-400 [direction:ltr]">{fmt(be.breakEven)}</div><div className="text-[10px] text-slate-600 mt-0.5">{t("Daily:", "يومي:")} {fmt(be.dailyBE)}</div></div>
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4"><div className="text-[10px] text-slate-500 font-bold">{t("Target (+", "المستهدف (+")}{upliftNum}%)</div><div className="text-xl font-black font-mono mt-1 text-emerald-400 [direction:ltr]">{fmt(be.target)}</div></div>
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4"><div className="text-[10px] text-slate-500 font-bold">{t("Estimated net profit", "صافي الربح التقديري")}</div><div className={`text-xl font-black font-mono mt-1 [direction:ltr] ${be.profit >= 0 ? "text-emerald-400" : "text-red-400"}`}>{fmt(be.profit)}</div></div>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 mb-4">
            <div className="flex justify-between text-xs mb-2"><span className="text-slate-400 font-bold">{t("Actual sales vs break-even and target", "المبيعات الفعلية مقابل التعادل والمستهدف")}</span><span className="font-mono text-white [direction:ltr]">{fmt(actualSales)} {curAr()}</span></div>
            <div className="relative h-5 bg-slate-800 rounded-full overflow-hidden">
              <div className={`h-full rounded-full ${actualSales >= be.breakEven ? "bg-gradient-to-l from-emerald-500 to-blue-500" : "bg-gradient-to-l from-amber-500 to-red-500"}`} style={{ width: `${be.target > 0 ? Math.min(100, (actualSales / be.target) * 100) : 0}%` }} />
              {be.target > 0 && <div className="absolute top-0 h-full border-r-2 border-dashed border-amber-300" style={{ right: `${Math.min(100, (be.breakEven / be.target) * 100)}%` }} title={t("Break-even", "نقطة التعادل")} />}
            </div>
            <div className="flex justify-between text-[10px] text-slate-500 mt-1.5">
              <span>{t("Break-even achieved:", "تحقيق التعادل:")} <b className={be.beAchievement >= 100 ? "text-emerald-400" : "text-amber-400"}>{be.beAchievement.toFixed(0)}%</b></span>
              <span>{t("Target achieved:", "تحقيق المستهدف:")} <b className={be.achievement >= 100 ? "text-emerald-400" : "text-amber-400"}>{be.achievement.toFixed(0)}%</b></span>
            </div>
            <div className="mt-2 text-xs font-bold">
              {actualSales >= be.target ? <span className="text-emerald-400">{t("✅ Target exceeded", "✅ تجاوزت المستهدف")}</span>
                : actualSales >= be.breakEven ? <span className="text-blue-400">{t("✔️ Above break-even — needs", "✔️ فوق نقطة التعادل — تحتاج")} {fmt(Math.max(0, be.target - actualSales))} {curAr()} {t("to reach the target", "للوصول للمستهدف")}</span>
                : <span className="text-amber-400">{t("⚠️ Below break-even — needs", "⚠️ تحت نقطة التعادل — تحتاج")} {fmt(Math.max(0, be.breakEven - actualSales))} {curAr()} {t("to reach break-even", "للوصول للتعادل")}</span>}
            </div>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-800 flex items-center gap-2"><span className="w-1 h-4 rounded bg-emerald-500" /><h2 className="text-sm font-bold text-white">{t("Target scenarios above break-even", "سيناريوهات المستهدف فوق نقطة التعادل")}</h2></div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse" style={{ minWidth: 520 }}>
                <thead><tr>{[t("Scenario", "السيناريو"), t("Uplift", "الزيادة"), t("Monthly target", "Target الشهري"), t("Difference from break-even", "الفرق عن التعادل")].map((h) => <th key={h} className="text-[10px] px-3 py-2.5 bg-slate-950 text-slate-500 border-b border-slate-700">{h}</th>)}</tr></thead>
                <tbody>
                  {be.scenarios.map((s, i) => (
                    <tr key={i} className={i === 1 ? "bg-emerald-500/[0.05]" : ""}>
                      <td className="px-3 py-2 text-xs text-right text-slate-200 border-b border-slate-800">{s.l}{i === 1 && <span className="text-[10px] text-emerald-400 mr-1">{t("(base)", "(أساسي)")}</span>}</td>
                      <td className="px-3 py-2 text-xs text-center font-mono text-slate-300 [direction:ltr] border-b border-slate-800">{s.up}%</td>
                      <td className="px-3 py-2 text-xs text-center font-mono font-bold text-emerald-400 [direction:ltr] border-b border-slate-800">{fmt(s.target)}</td>
                      <td className="px-3 py-2 text-xs text-center font-mono text-slate-300 [direction:ltr] border-b border-slate-800">{fmt(s.diff)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
