// =============================================================
// AbcPage.tsx — تحليل ABC للأصناف: يرتّب الأصناف بالأهمية (صافي المبيعات/الكمية/قيمة المخزون) ويقسمها A/B/C، مع ملخص وتصدير.
// قراءة فقط. يجمّع الصنف عبر الفروع بالكود. عربي/إنجليزي، RTL/LTR، بحث ذكي، وضوح في الوضعين.
// =============================================================
import { useEffect, useMemo, useState } from "react";
import { RefreshCw } from "lucide-react";
import { useAuth } from "../../../context/AuthContext";
import { useLang } from "../../../context/LanguageContext";
import * as DB from "../../lib/accountingDb";
import { smartMatch } from "../../lib/smartSearch";
import DatePicker from "../../../components/ui/DatePicker";
import SearchSelect from "../../../components/ui/SearchSelect";
import { fetchShopHead, type ShopHead } from "../itemMovement/movementApi";
import * as API from "../analytics/analyticsApi";
import { addDays, salesByProduct, type Prod, type SaleDoc } from "../analytics/analyticsLogic";
import { BTN_SOFT, CARD, Chip, DataGrid, INPUT, LABEL, MultiSelect, IA_CSS, makeFmt, type GCol } from "../analytics/AnalyticsKit";
import { CLASS_TXT, DEFAULT_ABC, buildAbc, summarize, validateTh, type AbcBasis, type AbcClass, type AbcRow } from "./abcLogic";

const todayStr = (): string => new Date().toISOString().slice(0, 10);
const TONE: Record<AbcClass, "emerald" | "blue" | "amber" | "slate"> = { A: "emerald", B: "blue", C: "amber", N: "slate" };

export default function AbcPage() {
  const { t, lang, isRTL } = useLang();
  const { ownedShopId, branches } = (useAuth() as unknown as { ownedShopId: number | null; branches?: { id: number; name: string }[] }) ?? { ownedShopId: null };
  const l2: "ar" | "en" = lang === "en" ? "en" : "ar"; const dir: "rtl" | "ltr" = isRTL ? "rtl" : "ltr";
  const [org, setOrg] = useState<{ id: number; name: string } | null>(null); const [head, setHead] = useState<ShopHead>(null);
  const [prods, setProds] = useState<Prod[]>([]); const [docs, setDocs] = useState<SaleDoc[]>([]);
  const [loading, setLoading] = useState(true); const [errs, setErrs] = useState<string[]>([]); const [trunc, setTrunc] = useState(false); const [nonce, setNonce] = useState(0);
  const [basis, setBasis] = useState<AbcBasis>("net"); const [from, setFrom] = useState(addDays(todayStr(), -364)); const [to, setTo] = useState(todayStr());
  const [thA, setThA] = useState("80"); const [thB, setThB] = useState("95");
  const [br, setBr] = useState<Set<string> | null>(null); const [q, setQ] = useState(""); const [cls, setCls] = useState<AbcClass | "all">("all");

  useEffect(() => {
    let alive = true; setLoading(true);
    void (async () => {
      const o = await DB.getOrgForBranch(ownedShopId ?? null); if (!alive) return;
      if (!o) { setErrs([t("No organization found for this user.", "تعذّر تحديد المؤسسة لهذا المستخدم.")]); setLoading(false); return; }
      setOrg(o);
      const [p, s, h] = await Promise.all([API.fetchProducts(o.id), API.fetchSaleDocs(o.id), ownedShopId ? fetchShopHead(Number(ownedShopId)) : Promise.resolve(null)]);
      if (!alive) return;
      setProds(p.rows); setDocs(s.rows); setHead(h); setTrunc(p.truncated || s.truncated); setErrs([p.error, s.error].filter((x): x is string => !!x)); setLoading(false);
    })();
    return () => { alive = false; };
  }, [ownedShopId, nonce]); // eslint-disable-line react-hooks/exhaustive-deps

  const th = useMemo(() => ({ a: Number(thA), b: Number(thB) }), [thA, thB]); const thOk = validateTh(th);
  const scoped = useMemo(() => (br ? prods.filter((p) => p.branchId != null && br.has(String(p.branchId))) : prods), [prods, br]);
  const stats = useMemo(() => salesByProduct(scoped, docs, from, to), [scoped, docs, from, to]);
  const all = useMemo(() => buildAbc(scoped, stats, basis, thOk ? th : DEFAULT_ABC), [scoped, stats, basis, th, thOk]);
  const sum = useMemo(() => summarize(all), [all]);
  const shown = useMemo(() => all.filter((r) => (cls === "all" || r.cls === cls) && (!q.trim() || smartMatch(q, r.code, r.name, r.brand, r.category))), [all, cls, q]);
  const brOpts = useMemo(() => (branches || []).map((b) => ({ value: String(b.id), label: b.name })), [branches]);

  const fmt = useMemo(() => makeFmt("en"), []);
  const L = useMemo(() => ({
    columns: t("Columns", "الأعمدة"), excel: "Excel", excelSel: t("Excel (selected)", "Excel (المحدد)"), print: t("Print / PDF", "طباعة / PDF"), page: t("Page", "صفحة"), of: t("of", "من"), rows: t("rows", "صف"),
    selected: t("selected", "محدد"), empty: t("No data for the current filters.", "لا توجد بيانات ضمن الفلاتر الحالية."), clear: t("clear", "مسح"),
  }), [t]);
  const metricLabel = basis === "net" ? t("Net sales", "صافي المبيعات") : basis === "qty" ? t("Qty sold", "الكمية المباعة") : t("Stock value", "قيمة المخزون");
  const cols: GCol<AbcRow>[] = useMemo(() => [
    { id: "rank", label: "#", get: (r) => (r.rank || null), kind: "int", w: "3rem" },
    { id: "cls", label: t("Class", "الفئة"), get: (r) => r.cls, render: (r) => <Chip tone={TONE[r.cls]}>{r.cls === "N" ? t("None", "—") : r.cls}</Chip> },
    { id: "code", label: t("Code", "الكود"), get: (r) => r.code, render: (r) => <span dir="ltr" className="font-bold">{r.code || "—"}</span> },
    { id: "name", label: t("Item", "الصنف"), get: (r) => r.name },
    { id: "brand", label: t("Brand", "الماركة"), get: (r) => r.brand },
    { id: "category", label: t("Category", "الفئة (تصنيف)"), get: (r) => r.category, hidden: true },
    { id: "branches", label: t("Branches", "الفروع"), get: (r) => r.branches, kind: "int", hidden: true },
    { id: "net", label: t("Net sales", "صافي المبيعات"), get: (r) => r.net, kind: "money" },
    { id: "sold", label: t("Qty sold", "الكمية المباعة"), get: (r) => r.soldQty, kind: "qty" },
    { id: "share", label: t("Share %", "النسبة %"), get: (r) => r.share, kind: "pct" },
    { id: "cum", label: t("Cumulative %", "التراكمي %"), get: (r) => (r.cls === "N" ? null : r.cum), kind: "pct" },
    { id: "stockQty", label: t("Stock qty", "كمية المخزون"), get: (r) => r.stockQty, kind: "qty" },
    { id: "stockValue", label: t("Stock value", "قيمة المخزون"), get: (r) => r.stockValue, kind: "money" },
  ], [t]);
  const orgName = org?.name || ""; const meta = { taxNumber: head?.tax_number, logoUrl: head?.logo_url, address: head?.address };

  return (
    <div className="p-3 md:p-5 space-y-4 max-w-7xl mx-auto" dir={dir} data-testid="abc-page">
      <style>{IA_CSS}</style>
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div><h1 className="text-lg font-extrabold text-white">{t("ABC analysis", "تحليل ABC للأصناف")}</h1>
          <p className="text-xs text-slate-400">{t("Ranks items by importance and splits them into A / B / C. Branches are combined by item code.", "يرتّب الأصناف بالأهمية ويقسمها إلى A / B / C. تُجمَّع الفروع بكود الصنف.")}</p></div>
        <button type="button" className={BTN_SOFT} onClick={() => setNonce((n) => n + 1)} disabled={loading}><RefreshCw size={14} className={loading ? "animate-spin" : ""} />{t("Refresh", "تحديث")}</button>
      </div>

      <div className={`${CARD} p-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-6 items-end`}>
        <div><span className={LABEL}>{t("Basis", "الأساس")}</span>
          <SearchSelect<string> value={basis} onChange={(v) => v && setBasis(v as AbcBasis)} options={[{ value: "net", label: t("Net sales (value)", "صافي المبيعات (قيمة)") }, { value: "qty", label: t("Quantity sold", "الكمية المباعة") }, { value: "stock", label: t("Stock value", "قيمة المخزون") }]} className={`${INPUT} flex items-center justify-between`} testId="abc-basis" /></div>
        {basis !== "stock" && <><div><span className={LABEL}>{t("From", "من")}</span><DatePicker className={INPUT} value={from} max={to} onChange={(e) => setFrom(e.target.value)} data-testid="abc-from" /></div>
          <div><span className={LABEL}>{t("To", "إلى")}</span><DatePicker className={INPUT} value={to} min={from} onChange={(e) => setTo(e.target.value)} data-testid="abc-to" /></div></>}
        <div><span className={LABEL}>{t("A up to %", "حد A حتى %")}</span><input type="number" min={1} max={99} className={INPUT} dir="ltr" value={thA} onChange={(e) => setThA(e.target.value)} data-testid="abc-tha" /></div>
        <div><span className={LABEL}>{t("B up to %", "حد B حتى %")}</span><input type="number" min={2} max={100} className={INPUT} dir="ltr" value={thB} onChange={(e) => setThB(e.target.value)} data-testid="abc-thb" /></div>
        <MultiSelect label={t("Branches", "الفروع")} allLabel={t("All branches", "كل الفروع")} options={brOpts} selected={br} onChange={setBr} testId="abc-br" />
        <div className="lg:col-span-2"><span className={LABEL}>{t("Search", "بحث")}</span><input className={INPUT} value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Code, name, brand, category…", "الكود، الاسم، الماركة، الفئة…")} data-testid="abc-q" /></div>
        {!thOk && <div className="lg:col-span-6 text-xs text-red-300" data-testid="abc-th-err">{t("A must be above 0 and below B, and B at most 100. Defaults 80/95 are used until fixed.", "يجب أن يكون A أكبر من 0 وأقل من B، وB لا يتجاوز 100. تُستخدم القيم 80/95 حتى يُصحَّح.")}</div>}
      </div>

      {errs.length > 0 && <div className="text-xs text-red-300 bg-red-500/10 border border-red-500/30 rounded-xl px-3 py-2">{errs.join(" · ")}</div>}
      {trunc && <div className="text-xs text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-xl px-3 py-2">{t("Data was capped; results may be incomplete.", "تم تقييد حجم البيانات؛ قد تكون النتائج ناقصة.")}</div>}

      <div className="grid gap-3 grid-cols-2 lg:grid-cols-4" data-testid="abc-summary">
        {sum.map((s) => (
          <button type="button" key={s.cls} onClick={() => setCls(cls === s.cls ? "all" : s.cls)} className={`${CARD} p-3 text-start transition-colors ${cls === s.cls ? "!border-blue-500" : "hover:border-slate-600"}`} data-testid={`abc-card-${s.cls}`}>
            <div className="flex items-center justify-between"><Chip tone={TONE[s.cls]}>{CLASS_TXT[s.cls][l2]}</Chip><span className="text-lg font-extrabold text-white tabular-nums" dir="ltr">{fmt.int(s.items)}</span></div>
            <div className="text-[11px] text-slate-300 mt-2 tabular-nums" dir="ltr">{s.cls !== "N" && <>{metricLabel}: <b>{basis === "qty" ? fmt.qty(s.metric) : fmt.money(s.metric)}</b> ({fmt.pct(s.share)})<br /></>}{t("Items", "الأصناف")}: {fmt.pct(s.itemsPct)} · {t("Stock", "المخزون")}: {fmt.money(s.stockValue)} ({fmt.pct(s.stockPct)})</div>
            <div className="text-[10px] text-slate-400 mt-1">{CLASS_TXT[s.cls].hint[l2]}</div>
          </button>))}
      </div>

      {loading ? <div className="p-8 text-center text-slate-400 text-sm">{t("Loading…", "جارٍ التحميل…")}</div>
        : <DataGrid<AbcRow> fmt={fmt} labels={L} orgName={orgName} orgMeta={meta} dir={dir} lang={l2} rows={shown} cols={cols} rowKey={(r) => r.key} title={t("ABC analysis", "تحليل ABC")} fileName="abc_analysis" onReport={() => undefined} testId="grid-abc" pageSizes={[50, 100, 250]} />}
    </div>
  );
}
