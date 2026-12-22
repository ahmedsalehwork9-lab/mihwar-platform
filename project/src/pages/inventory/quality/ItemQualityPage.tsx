// =============================================================
// src/pages/inventory/quality/ItemQualityPage.tsx — لوحة جودة بيانات الأصناف + تسعير جماعي للأصناف ذات الرصيد بلا سعر بيع.
// فروع المستخدم الفعلية فقط. التطبيق يكتب selling_price فقط وبعد معاينة وتأكيد صريح. عربي/إنجليزي، بحث ذكي، فاتح/داكن.
// =============================================================
import { useCallback, useEffect, useMemo, useState } from "react";
import * as XLSX from "xlsx";
import { AlertTriangle, CheckCircle2, Download, FolderTree, Loader2, RefreshCw, Repeat, Search, Tags } from "lucide-react";
import { useAuth } from "../../../context/AuthContext";
import { useLang } from "../../../context/LanguageContext";
import SearchSelect from "../../../components/ui/SearchSelect";
import { smartMatch } from "../../lib/smartSearch";
import { resolveOrgBranches, type OrgBranch } from "./orgScope";
import { applyReorderDefaults, applyCategories, applySuggestedPrices, fetchQualityItems } from "./qualityApi";
import { categoryEn, planCategories } from "./categorizeLogic";
import { categoryCounts, planDefaults, type DefaultsTable } from "./reorderDefaultsLogic";
import { DEFAULT_TIERS, ISSUES, applicable, effectivePrice, issuesOf, planPrices, summarize, validTiers, type IssueKey, type QItem, type RoundMode, type Severity, type Tier } from "./qualityLogic";

const CARD = "rounded-2xl border border-slate-800 bg-slate-900/60";
const INPUT = "rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100";
const BTN = "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold bg-slate-800 text-slate-100 hover:bg-slate-700 disabled:opacity-40";
const SEV: Record<Severity, { en: string; ar: string; tone: string }> = {
  high: { en: "Needs action", ar: "يحتاج إجراء", tone: "border-red-500/40 bg-red-500/10 text-red-200" },
  medium: { en: "Should fix", ar: "يُستحسن إصلاحه", tone: "border-amber-500/40 bg-amber-500/10 text-amber-200" },
  low: { en: "Nice to have", ar: "تحسين", tone: "border-slate-600 bg-slate-800/60 text-slate-300" },
};
const SHOW = 200;
const money = (n: number): string => (Math.round(n * 100) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const q3 = (n: number): string => (Math.round(n * 1000) / 1000).toLocaleString("en-US", { maximumFractionDigits: 3 });

export default function ItemQualityPage({ onNavigate }: { onNavigate?: (p: string) => void }) {
  const { t, lang } = useLang(); const ar = lang !== "en";
  const auth = useAuth() as unknown as { ownedShopId: number | null; can: (p: string, a: "edit") => boolean; readOnly?: boolean };
  const [branches, setBranches] = useState<OrgBranch[]>([]);
  const names = useMemo(() => new Map(branches.map((b) => [b.id, b.name])), [branches]);
  const canEdit = !auth.readOnly && auth.can("inventory", "edit");
  const [items, setItems] = useState<QItem[]>([]); const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  const [branch, setBranch] = useState<number | null>(null); const [issue, setIssue] = useState<IssueKey | "all">("stocked_no_price"); const [q, setQ] = useState(""); const [limit, setLimit] = useState(SHOW);
  const [margin, setMargin] = useState("30"); const [mode, setMode] = useState<RoundMode>("0.5"); const [onlyStocked, setOnlyStocked] = useState(true);
  const [method, setMethod] = useState<"tiers" | "flat">("tiers"); const [useSibling, setUseSibling] = useState(true); const [tierTxt, setTierTxt] = useState<string[]>(DEFAULT_TIERS.map((x) => String(x.margin)));
  const [rdTable, setRdTable] = useState<DefaultsTable>({}); const [rdConfirm, setRdConfirm] = useState(false); const [rdApplying, setRdApplying] = useState(false); const [rdRes, setRdRes] = useState<{ done: number; skipped: number; failed: number } | null>(null);
  const [catOff, setCatOff] = useState<Set<string>>(new Set()); const [catConfirm, setCatConfirm] = useState(false); const [catApplying, setCatApplying] = useState(false); const [catRes, setCatRes] = useState<{ done: number; skipped: number; failed: number } | null>(null); const [catShow, setCatShow] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false); const [applying, setApplying] = useState(false); const [res, setRes] = useState<{ done: number; skipped: number; failed: number } | null>(null);

  const load = useCallback(async () => {
    setBusy(true); setErr(""); setConfirm(false);
    const sc = await resolveOrgBranches(auth.ownedShopId);
    if (sc.error) { setBranches([]); setItems([]); setErr(sc.error === "no_active_branch" || sc.error === "no_org" ? t("Pick an active branch of your company first.", "اختر أولًا فرعًا نشطًا من منشأتك.") : sc.error); setBusy(false); return; }
    setBranches(sc.branches); setBranch((b) => (b != null && sc.branches.some((x) => x.id === b) ? b : null));
    const r = await fetchQualityItems(sc.branches.map((b) => b.id)); if (r.error) setErr(r.error); setItems(r.items); setBusy(false);
  }, [auth.ownedShopId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void load(); }, [load]);

  const scoped = useMemo(() => (branch == null ? items : items.filter((i) => i.branchId === branch)), [items, branch]);
  const sum = useMemo(() => summarize(scoped), [scoped]);
  const rows = useMemo(() => {
    const base = scoped.filter((i) => issue === "all" || issuesOf(i).includes(issue));
    return q.trim() ? base.filter((i) => smartMatch(q, i.code, i.name, i.brand, i.category, i.barcode)) : base;
  }, [scoped, issue, q]);
  useEffect(() => { setLimit(SHOW); }, [issue, q, branch]);

  const m = Number(margin.replace(/[,\s]/g, ""));
  const tiers: Tier[] = useMemo(() => DEFAULT_TIERS.map((x, i) => ({ upTo: x.upTo, margin: Number(String(tierTxt[i] ?? "").replace(/[,\s]/g, "")) })), [tierTxt]);
  const tiersOk = validTiers(tiers) && tierTxt.every((x) => x.trim() !== "");
  const planReady = method === "flat" ? m >= 0 : tiersOk;
  const sugg = useMemo(() => (planReady ? planPrices(scoped, items, { method, flatMargin: m, tiers, useSibling, mode, onlyStocked }) : []), [planReady, scoped, items, method, m, tiers, useSibling, mode, onlyStocked]);
  const toApply = useMemo(() => applicable(sugg), [sugg]);
  const skippedNoCost = sugg.filter((r) => r.skipped === "no_cost").length; const skippedBelow = sugg.filter((r) => r.skipped === "below_cost").length;
  const nSibling = toApply.filter((r) => r.method === "sibling").length; const nTiers = toApply.filter((r) => r.method === "tiers").length; const nFlat = toApply.filter((r) => r.method === "flat").length;
  const addValue = useMemo(() => toApply.reduce((s, r) => s + r.qty * (r.newPrice ?? 0), 0), [toApply]);

  const rdCats = useMemo(() => categoryCounts(scoped), [scoped]);
  const rdPlan = useMemo(() => planDefaults(scoped, rdTable), [scoped, rdTable]);
  const setRd = (cat: string, k: "min" | "reorder", v: string) => { setRdTable((t0) => ({ ...t0, [cat]: { min: t0[cat]?.min ?? "", reorder: t0[cat]?.reorder ?? "", [k]: v } })); setRdConfirm(false); };
  const applyRd = async () => { setRdApplying(true); setRdRes(null); const r = await applyReorderDefaults(rdPlan.rows); setRdRes(r); setRdApplying(false); setRdConfirm(false); await load(); };
  const catPlan = useMemo(() => planCategories(scoped), [scoped]);
  const catRows = useMemo(() => catPlan.rows.filter((r) => !catOff.has(r.category)), [catPlan, catOff]);
  const applyCats = async () => { setCatApplying(true); setCatRes(null); const r = await applyCategories(catRows); setCatRes(r); setCatApplying(false); setCatConfirm(false); await load(); };
  const apply = async () => {
    setApplying(true); setRes(null); const r = await applySuggestedPrices(toApply); setRes(r); setApplying(false); setConfirm(false); await load();
  };
  const exportXlsx = () => {
    const head = [t("Code", "الكود"), t("Item", "الصنف"), t("Branch", "الفرع"), t("Qty", "الكمية"), t("Cost", "التكلفة"), t("Selling price", "سعر البيع"), t("Issues", "المشاكل")];
    const body = rows.map((i) => [i.code, i.name, names.get(i.branchId) ?? i.branchId, i.qty, i.cost, effectivePrice(i) ?? "", issuesOf(i).map((k) => { const d = ISSUES.find((x) => x.key === k); return d ? (ar ? d.ar : d.en) : k; }).join(" | ")]);
    const ws = XLSX.utils.aoa_to_sheet([head, ...body]); const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "Item quality"); XLSX.writeFile(wb, `item-quality-${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  const groups: Severity[] = ["high", "medium", "low"];
  return (
    <div className="space-y-4 p-4" dir={ar ? "rtl" : "ltr"} data-testid="item-quality">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex-1 min-w-[220px]"><h1 className="text-lg font-black text-slate-100">{t("Item data quality", "جودة بيانات الأصناف")}</h1><p className="text-xs text-slate-400">{t("Your active branches only. Nothing changes until you confirm a price update.", "فروعك الفعلية فقط. لا يتغير شيء قبل تأكيدك لتحديث الأسعار.")}</p></div>
        <div className="w-48"><SearchSelect<number> value={branch ?? ""} onChange={(v) => setBranch(v === "" ? null : Number(v))} options={branches.map((b) => ({ value: b.id, label: b.name }))} emptyLabel={t("All branches", "كل الفروع")} className={`${INPUT} flex items-center`} /></div>
        <button type="button" className={BTN} onClick={() => void load()} disabled={busy} data-testid="iq-reload">{busy ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />}{t("Refresh", "تحديث")}</button>
        <button type="button" className={BTN} onClick={exportXlsx} disabled={!rows.length} data-testid="iq-export"><Download size={13} />Excel</button>
        {onNavigate && <button type="button" className={BTN} onClick={() => onNavigate("inventory")}>{t("Open items", "فتح الأصناف")}</button>}
      </div>
      {err && <p className="text-sm text-red-300" data-testid="iq-err">{t("Could not load data", "تعذّر تحميل البيانات")}: {err}</p>}

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3" data-testid="iq-kpis">
        {[[t("Items", "الأصناف"), String(sum.total), "text-slate-100"], [t("Data completeness", "اكتمال البيانات"), `${sum.score}%`, sum.score >= 90 ? "text-emerald-300" : sum.score >= 60 ? "text-amber-300" : "text-red-300"], [t("Fully clean items", "أصناف بلا أي مشكلة"), String(sum.clean), "text-slate-100"], [t("Stock value (cost)", "قيمة المخزون بالتكلفة"), money(sum.stockedValue), "text-slate-100"]].map(([l, v, c]) => (
          <div key={l} className={`${CARD} p-3`}><div className="text-[11px] text-slate-400">{l}</div><div className={`text-xl font-black font-mono ${c}`} dir="ltr">{v}</div></div>))}
      </div>

      <div className="space-y-2">
        {groups.map((g) => (
          <div key={g} className={`rounded-2xl border p-3 ${SEV[g].tone}`}>
            <div className="text-xs font-bold mb-2">{t(SEV[g].en, SEV[g].ar)}</div>
            <div className="flex flex-wrap gap-2">
              {ISSUES.filter((x) => x.sev === g).map((x) => (
                <button key={x.key} type="button" title={t(x.hEn, x.hAr)} onClick={() => setIssue(issue === x.key ? "all" : x.key)} data-testid={`iq-card-${x.key}`} data-count={sum.counts[x.key]}
                  className={`rounded-xl border px-3 py-2 text-start text-xs min-w-[150px] ${issue === x.key ? "border-blue-400 bg-blue-500/20 text-white" : "border-slate-700 bg-slate-900/70 text-slate-100 hover:bg-slate-800"}`}>
                  <div className="font-bold">{t(x.en, x.ar)}</div><div className="font-mono text-base" dir="ltr">{sum.counts[x.key].toLocaleString("en-US")}</div>
                </button>))}
            </div>
          </div>))}
      </div>

      <div className={`${CARD} p-4 space-y-3`} data-testid="iq-pricing">
        <h2 className="text-sm font-black text-slate-100 flex items-center gap-2"><Tags size={15} className="text-blue-400" />{t("Bulk pricing for unpriced items", "تسعير جماعي للأصناف بلا سعر بيع")}</h2>
        <p className="text-xs text-slate-400">{t("Items that already have a price or margin are never touched, and nothing is priced below its cost. Default tiers come from your branch 72 pricing (median selling price ÷ cost by cost band).", "لا يُمسّ صنف له سعر أو هامش، ولا يُسعَّر صنف دون تكلفته. الشرائح الافتراضية من تسعيرك الفعلي في فرع 72 (وسيط السعر÷التكلفة لكل شريحة).")}</p>
        <div className="flex flex-wrap items-end gap-4">
          <label className="flex items-center gap-2 text-xs text-slate-300"><input type="checkbox" checked={useSibling} onChange={(e) => { setUseSibling(e.target.checked); setConfirm(false); }} data-testid="iq-sibling" />{t("First use the same item's price ratio in another branch", "أولًا: نسبة سعر نفس الصنف في فرع آخر")}</label>
          <label className="text-xs text-slate-300">{t("Otherwise", "وإلا")}
            <select className={`${INPUT} block mt-1`} value={method} onChange={(e) => { setMethod(e.target.value as "tiers" | "flat"); setConfirm(false); }} data-testid="iq-method"><option value="tiers">{t("Margin by cost band", "هامش حسب شريحة التكلفة")}</option><option value="flat">{t("One flat margin", "هامش ثابت واحد")}</option></select></label>
          <label className="text-xs text-slate-300">{t("Round up to", "التقريب لأعلى إلى")}
            <select className={`${INPUT} block mt-1`} value={mode} onChange={(e) => { setMode(e.target.value as RoundMode); setConfirm(false); }} data-testid="iq-round"><option value="none">{t("Exact (0.01)", "دقيق (0.01)")}</option><option value="0.5">0.5</option><option value="1">1</option></select></label>
          <label className="flex items-center gap-2 text-xs text-slate-300 pb-2"><input type="checkbox" checked={onlyStocked} onChange={(e) => { setOnlyStocked(e.target.checked); setConfirm(false); }} data-testid="iq-only-stocked" />{t("Only items with stock (untick to price the whole catalog)", "الأصناف ذات الرصيد فقط (ألغِ التحديد لتسعير الكتالوج كله)")}</label>
        </div>
        {method === "flat"
          ? <label className="text-xs text-slate-300 block">{t("Margin over cost %", "هامش فوق التكلفة %")}<input className={`${INPUT} block w-24 mt-1 text-end font-mono`} dir="ltr" inputMode="decimal" value={margin} onChange={(e) => { setMargin(e.target.value); setConfirm(false); }} data-testid="iq-margin" /></label>
          : <div className="flex flex-wrap gap-3" data-testid="iq-tiers">{DEFAULT_TIERS.map((tr, i) => (
              <label key={i} className="text-xs text-slate-300">{tr.upTo === null ? t(`≥ ${DEFAULT_TIERS[i - 1].upTo}`, `${DEFAULT_TIERS[i - 1].upTo} فأكثر`) : t(`Cost < ${tr.upTo}`, `التكلفة < ${tr.upTo}`)} (%)
                <input className={`${INPUT} block w-20 mt-1 text-end font-mono`} dir="ltr" inputMode="decimal" value={tierTxt[i] ?? ""} onChange={(e) => { setTierTxt((a) => a.map((x, j) => (j === i ? e.target.value : x))); setConfirm(false); }} data-testid={`iq-tier-${i}`} /></label>))}</div>}
        {!planReady && <p className="text-xs text-red-300" data-testid="iq-plan-invalid">{t("Enter valid margins (0 or more).", "أدخل هوامش صحيحة (صفر أو أكثر).")}</p>}
        <p className="text-xs text-slate-300" data-testid="iq-preview">
          {t(`${toApply.length} item(s) will get a selling price`, `${toApply.length} صنف سيحصل على سعر بيع`)}
          {toApply.length > 0 && <span className="text-slate-400"> ({nSibling > 0 ? t(`${nSibling} from another branch`, `${nSibling} من فرع آخر`) : ""}{nSibling > 0 && (nTiers + nFlat) > 0 ? " · " : ""}{nTiers > 0 ? t(`${nTiers} by cost band`, `${nTiers} بالشريحة`) : ""}{nFlat > 0 ? t(`${nFlat} flat`, `${nFlat} بهامش ثابت`) : ""})</span>}
          {skippedNoCost > 0 && <span className="text-amber-300"> · {t(`${skippedNoCost} skipped: no cost`, `${skippedNoCost} مستثنى: بلا تكلفة`)}</span>}
          {skippedBelow > 0 && <span className="text-amber-300"> · {t(`${skippedBelow} skipped: would be below cost`, `${skippedBelow} مستثنى: سيصبح أقل من التكلفة`)}</span>}
          {toApply.length > 0 && <span> · {t("Stock value at the new prices", "قيمة المخزون بالأسعار الجديدة")}: <span className="font-mono" dir="ltr">{money(addValue)}</span></span>}
        </p>
        {toApply.length > 0 && (
          <div className="overflow-x-auto rounded-xl border border-slate-800 max-h-56"><table className="w-full text-xs min-w-[600px]"><thead className="sticky top-0 bg-slate-800 text-slate-300"><tr><th className="px-3 py-1.5 text-start">{t("Item", "الصنف")}</th><th className="px-3 py-1.5 text-start">{t("Branch", "الفرع")}</th><th className="px-3 py-1.5 text-start">{t("Method", "الطريقة")}</th><th className="px-3 py-1.5 text-end">{t("Cost", "التكلفة")}</th><th className="px-3 py-1.5 text-end">{t("New price", "السعر الجديد")}</th><th className="px-3 py-1.5 text-end">×</th></tr></thead>
            <tbody className="divide-y divide-slate-800">{toApply.slice(0, 50).map((r) => (<tr key={r.id}><td className="px-3 py-1.5 text-slate-100"><span className="font-mono" dir="ltr">{r.code}</span> {r.name}</td><td className="px-3 py-1.5 text-slate-300">{names.get(r.branchId) ?? r.branchId}</td><td className="px-3 py-1.5 text-slate-300">{r.method === "sibling" ? t("Other branch", "فرع آخر") : r.method === "tiers" ? t("Cost band", "شريحة") : t("Flat", "ثابت")}</td><td className="px-3 py-1.5 text-end font-mono text-slate-200" dir="ltr">{money(r.cost)}</td><td className="px-3 py-1.5 text-end font-mono text-emerald-300" dir="ltr">{money(r.newPrice ?? 0)}</td><td className="px-3 py-1.5 text-end font-mono text-slate-400" dir="ltr">{r.ratio?.toFixed(2)}</td></tr>))}</tbody></table>
            {toApply.length > 50 && <p className="px-3 py-1.5 text-[11px] text-slate-400">{t(`Showing 50 of ${toApply.length}`, `عرض 50 من ${toApply.length}`)}</p>}</div>)}
        {canEdit ? (
          <div className="flex flex-wrap items-center gap-2">
            {!confirm ? <button type="button" className={`${BTN} !bg-blue-600 hover:!bg-blue-500`} disabled={!toApply.length || applying} onClick={() => setConfirm(true)} data-testid="iq-apply">{t("Apply prices…", "تطبيق الأسعار…")}</button>
              : <><span className="text-xs text-amber-200 flex items-center gap-1"><AlertTriangle size={13} />{t(`Set selling price on ${toApply.length} item(s)? Items that got a price meanwhile are left untouched.`, `تعيين سعر بيع لـ ${toApply.length} صنف؟ الأصناف التي سُعِّرت في الأثناء لا تُمسّ.`)}</span>
                <button type="button" className={`${BTN} !bg-emerald-600 hover:!bg-emerald-500`} disabled={applying} onClick={() => void apply()} data-testid="iq-confirm">{applying ? <Loader2 size={13} className="animate-spin" /> : null}{t("Confirm", "تأكيد")}</button>
                <button type="button" className={BTN} disabled={applying} onClick={() => setConfirm(false)}>{t("Cancel", "إلغاء")}</button></>}
          </div>) : <p className="text-xs text-slate-400">{t("You do not have permission to edit item prices.", "لا تملك صلاحية تعديل أسعار الأصناف.")}</p>}
        {res && <p className={`text-xs flex items-center gap-1 ${res.failed ? "text-red-300" : "text-emerald-300"}`} data-testid="iq-result"><CheckCircle2 size={13} />{t(`Updated ${res.done}; already priced ${res.skipped}; failed ${res.failed}.`, `تم تحديث ${res.done}؛ مُسعَّر مسبقًا ${res.skipped}؛ فشل ${res.failed}.`)}</p>}
      </div>

      <div className={`${CARD} p-4 space-y-3`} data-testid="iq-categorize">
        <h2 className="text-sm font-black text-slate-100 flex items-center gap-2"><FolderTree size={15} className="text-blue-400" />{t("Auto-categorize from item names", "تصنيف تلقائي من أسماء الأصناف")}</h2>
        <p className="text-xs text-slate-400">{t("Only items with an empty category are touched. Ambiguous names are left for manual categorizing instead of guessing. Categories are saved in Arabic.", "يُصنَّف فقط ما تصنيفه فارغ. الأسماء الغامضة تُترك لتصنيفها يدويًا بدل التخمين. تُحفظ التصنيفات بالعربية.")}</p>
        <p className="text-xs text-slate-300" data-testid="iq-cat-summary">{t(`${catPlan.rows.length} item(s) can be categorized · ${catPlan.unmatched} left unclassified · ${catPlan.alreadyCategorized} already have a category`, `${catPlan.rows.length} صنف يمكن تصنيفه · ${catPlan.unmatched} بلا تصنيف مقترح · ${catPlan.alreadyCategorized} مصنَّف مسبقًا`)}</p>
        {catPlan.byCategory.length > 0 && <div className="flex flex-wrap gap-2">{catPlan.byCategory.map((c) => { const on = !catOff.has(c.category); return (
          <label key={c.category} className={`flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs cursor-pointer ${on ? "border-blue-500/50 bg-blue-500/10 text-slate-100" : "border-slate-700 bg-slate-900/70 text-slate-500"}`}>
            <input type="checkbox" checked={on} onChange={() => { setCatOff((s) => { const n = new Set(s); if (on) n.add(c.category); else n.delete(c.category); return n; }); setCatConfirm(false); }} data-testid={`iq-cat-${c.category}`} />
            <span className="font-bold">{ar ? c.category : categoryEn(c.category)}</span><span className="font-mono" dir="ltr">{c.n.toLocaleString("en-US")}</span>
            <button type="button" className="underline text-[11px] text-slate-300" onClick={(e) => { e.preventDefault(); setCatShow(catShow === c.category ? null : c.category); }}>{t("view", "عرض")}</button>
          </label>); })}</div>}
        {catShow && (<div className="overflow-x-auto rounded-xl border border-slate-800 max-h-56"><table className="w-full text-xs min-w-[420px]"><tbody className="divide-y divide-slate-800">{catPlan.rows.filter((r) => r.category === catShow).slice(0, 40).map((r) => (<tr key={r.id}><td className="px-3 py-1.5 font-mono text-slate-300" dir="ltr">{r.code}</td><td className="px-3 py-1.5 text-slate-100">{r.name}</td><td className="px-3 py-1.5 text-slate-300">{names.get(r.branchId) ?? r.branchId}</td></tr>))}</tbody></table></div>)}
        {canEdit ? (
          <div className="flex flex-wrap items-center gap-2">
            {!catConfirm ? <button type="button" className={`${BTN} !bg-blue-600 hover:!bg-blue-500`} disabled={!catRows.length || catApplying} onClick={() => setCatConfirm(true)} data-testid="iq-cat-apply">{t(`Apply categories (${catRows.length})…`, `تطبيق التصنيفات (${catRows.length})…`)}</button>
              : <><span className="text-xs text-amber-200 flex items-center gap-1"><AlertTriangle size={13} />{t(`Set the category on ${catRows.length} item(s)? Items categorized meanwhile are left untouched.`, `تعيين التصنيف لـ ${catRows.length} صنف؟ ما صُنِّف في الأثناء لا يُمسّ.`)}</span>
                <button type="button" className={`${BTN} !bg-emerald-600 hover:!bg-emerald-500`} disabled={catApplying} onClick={() => void applyCats()} data-testid="iq-cat-confirm">{catApplying ? <Loader2 size={13} className="animate-spin" /> : null}{t("Confirm", "تأكيد")}</button>
                <button type="button" className={BTN} disabled={catApplying} onClick={() => setCatConfirm(false)}>{t("Cancel", "إلغاء")}</button></>}
          </div>) : <p className="text-xs text-slate-400">{t("You do not have permission to edit items.", "لا تملك صلاحية تعديل الأصناف.")}</p>}
        {catRes && <p className={`text-xs flex items-center gap-1 ${catRes.failed ? "text-red-300" : "text-emerald-300"}`} data-testid="iq-cat-result"><CheckCircle2 size={13} />{t(`Updated ${catRes.done}; already categorized ${catRes.skipped}; failed ${catRes.failed}.`, `تم تحديث ${catRes.done}؛ مصنَّف مسبقًا ${catRes.skipped}؛ فشل ${catRes.failed}.`)}</p>}
      </div>

      <div className={`${CARD} p-4 space-y-3`} data-testid="iq-reorder-defaults">
        <h2 className="text-sm font-black text-slate-100 flex items-center gap-2"><Repeat size={15} className="text-blue-400" />{t("Reorder limits by category", "حدود إعادة الطلب حسب التصنيف")}</h2>
        <p className="text-xs text-slate-400">{t("Enter minimum and reorder quantities per category. Only categorized items with no limits are set; items that already have a limit are never touched. Empty rows are skipped.", "أدخل الحد الأدنى وحد إعادة الطلب لكل تصنيف. يُضبط فقط الأصناف المصنَّفة التي لا حد لها، ولا يُمسّ صنف له حد. الصفوف الفارغة تُتجاهل.")}</p>
        {rdCats.length === 0 ? <p className="text-xs text-slate-400" data-testid="iq-rd-empty">{t("No categorized items yet — categorize items first.", "لا أصناف مصنَّفة بعد — صنِّف الأصناف أولًا.")}</p> : (
          <div className="overflow-x-auto rounded-xl border border-slate-800 max-h-72"><table className="w-full text-xs min-w-[460px]"><thead className="sticky top-0 bg-slate-800 text-slate-300"><tr><th className="px-3 py-1.5 text-start">{t("Category", "التصنيف")}</th><th className="px-3 py-1.5 text-end">{t("Items without limits", "أصناف بلا حد")}</th><th className="px-3 py-1.5 text-end">{t("Minimum", "الحد الأدنى")}</th><th className="px-3 py-1.5 text-end">{t("Reorder level", "حد إعادة الطلب")}</th></tr></thead>
            <tbody className="divide-y divide-slate-800">{rdCats.map((c) => (<tr key={c.category} data-testid="iq-rd-row"><td className="px-3 py-1.5 text-slate-100">{c.category}</td><td className="px-3 py-1.5 text-end font-mono text-slate-300" dir="ltr">{c.missing}/{c.total}</td>
              <td className="px-3 py-1.5 text-end"><input className={`${INPUT} w-20 text-end font-mono`} dir="ltr" inputMode="decimal" disabled={c.missing === 0} value={rdTable[c.category]?.min ?? ""} onChange={(e) => setRd(c.category, "min", e.target.value)} aria-label={`min-${c.category}`} data-testid={`iq-rd-min-${c.category}`} /></td>
              <td className="px-3 py-1.5 text-end"><input className={`${INPUT} w-20 text-end font-mono`} dir="ltr" inputMode="decimal" disabled={c.missing === 0} value={rdTable[c.category]?.reorder ?? ""} onChange={(e) => setRd(c.category, "reorder", e.target.value)} aria-label={`reorder-${c.category}`} data-testid={`iq-rd-reorder-${c.category}`} /></td></tr>))}</tbody></table></div>)}
        {rdPlan.invalidCategories.length > 0 && <p className="text-xs text-amber-300" data-testid="iq-rd-invalid">{t("Incomplete or invalid (reorder must be ≥ minimum): ", "ناقص أو غير صالح (حد الطلب يجب ≥ الحد الأدنى): ")}{rdPlan.invalidCategories.join("، ")}</p>}
        <p className="text-xs text-slate-300" data-testid="iq-rd-preview">{t(`${rdPlan.rows.length} item(s) will get limits`, `${rdPlan.rows.length} صنف سيُضبط له حد`)}</p>
        {canEdit ? (
          <div className="flex flex-wrap items-center gap-2">
            {!rdConfirm ? <button type="button" className={`${BTN} !bg-blue-600 hover:!bg-blue-500`} disabled={!rdPlan.rows.length || rdApplying} onClick={() => setRdConfirm(true)} data-testid="iq-rd-apply">{t("Apply limits…", "تطبيق الحدود…")}</button>
              : <><span className="text-xs text-amber-200 flex items-center gap-1"><AlertTriangle size={13} />{t(`Set limits on ${rdPlan.rows.length} item(s)? Items that got a limit meanwhile are left untouched.`, `ضبط الحدود لـ ${rdPlan.rows.length} صنف؟ ما ضُبط له حد في الأثناء لا يُمسّ.`)}</span>
                <button type="button" className={`${BTN} !bg-emerald-600 hover:!bg-emerald-500`} disabled={rdApplying} onClick={() => void applyRd()} data-testid="iq-rd-confirm">{rdApplying ? <Loader2 size={13} className="animate-spin" /> : null}{t("Confirm", "تأكيد")}</button>
                <button type="button" className={BTN} disabled={rdApplying} onClick={() => setRdConfirm(false)}>{t("Cancel", "إلغاء")}</button></>}
          </div>) : <p className="text-xs text-slate-400">{t("You do not have permission to edit items.", "لا تملك صلاحية تعديل الأصناف.")}</p>}
        {rdRes && <p className={`text-xs flex items-center gap-1 ${rdRes.failed ? "text-red-300" : "text-emerald-300"}`} data-testid="iq-rd-result"><CheckCircle2 size={13} />{t(`Updated ${rdRes.done}; already had limits ${rdRes.skipped}; failed ${rdRes.failed}.`, `تم تحديث ${rdRes.done}؛ لها حد مسبقًا ${rdRes.skipped}؛ فشل ${rdRes.failed}.`)}</p>}
      </div>

      <div className={`${CARD} p-3 space-y-3`}>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[200px]"><Search size={14} className="absolute top-2.5 start-3 text-slate-500" /><input className={`${INPUT} w-full ps-8`} placeholder={t("Smart search: code, name, brand, barcode…", "بحث ذكي: كود، اسم، ماركة، باركود…")} value={q} onChange={(e) => setQ(e.target.value)} data-testid="iq-search" /></div>
          <span className="text-xs text-slate-400" data-testid="iq-count">{rows.length.toLocaleString("en-US")} {t("item(s)", "صنف")}</span>
          {issue !== "all" && <button type="button" className={BTN} onClick={() => setIssue("all")}>{t("Show all", "عرض الكل")}</button>}
        </div>
        <div className="overflow-x-auto rounded-xl border border-slate-800"><table className="w-full text-xs min-w-[720px]"><thead><tr className="bg-slate-800/50 text-slate-300"><th className="px-3 py-2 text-start">{t("Code", "الكود")}</th><th className="px-3 py-2 text-start">{t("Item", "الصنف")}</th><th className="px-3 py-2 text-start">{t("Branch", "الفرع")}</th><th className="px-3 py-2 text-end">{t("Qty", "الكمية")}</th><th className="px-3 py-2 text-end">{t("Cost", "التكلفة")}</th><th className="px-3 py-2 text-end">{t("Price", "السعر")}</th><th className="px-3 py-2 text-start">{t("Issues", "المشاكل")}</th></tr></thead>
          <tbody className="divide-y divide-slate-800">
            {rows.length === 0 && <tr><td colSpan={7} className="px-3 py-6 text-center text-slate-400" data-testid="iq-empty">{busy ? t("Loading…", "جارٍ التحميل…") : t("No items for this filter.", "لا أصناف لهذا الفلتر.")}</td></tr>}
            {rows.slice(0, limit).map((i) => { const eff = effectivePrice(i); return (
              <tr key={i.id} data-testid="iq-row"><td className="px-3 py-2 font-mono text-slate-200" dir="ltr">{i.code}</td><td className="px-3 py-2 text-slate-100">{i.name}</td><td className="px-3 py-2 text-slate-300">{names.get(i.branchId) ?? i.branchId}</td>
                <td className={`px-3 py-2 text-end font-mono ${i.qty < 0 ? "text-red-300" : "text-slate-200"}`} dir="ltr">{q3(i.qty)}</td><td className="px-3 py-2 text-end font-mono text-slate-200" dir="ltr">{money(i.cost)}</td><td className="px-3 py-2 text-end font-mono text-slate-200" dir="ltr">{eff == null ? "—" : money(eff)}</td>
                <td className="px-3 py-2"><div className="flex flex-wrap gap-1">{issuesOf(i).map((k) => { const d = ISSUES.find((x) => x.key === k); return d ? <span key={k} className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${SEV[d.sev].tone}`}>{t(d.en, d.ar)}</span> : null; })}</div></td></tr>); })}
          </tbody></table></div>
        {rows.length > limit && <button type="button" className={BTN} onClick={() => setLimit((l) => l + SHOW)} data-testid="iq-more">{t(`Show more (${rows.length - limit} left)`, `عرض المزيد (${rows.length - limit} متبقٍ)`)}</button>}
      </div>
    </div>
  );
}
