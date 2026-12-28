// =============================================================
// PriceListsPage.tsx — إدارة قوائم الأسعار (جملة/مشاريع…): قواعد بنسبة فوق/تحت سعر البيع لكل فئة أو ماركة مع حد كمية.
// الحفظ والحذف عبر RPC لمالك المنشأة/المشرف فقط. تُطبَّق من عرض السعر. عربي/إنجليزي، RTL/LTR، بحث ذكي، وضوح في الوضعين.
// =============================================================
import { useCallback, useEffect, useMemo, useState } from "react";
import { Plus, Tags, Trash2, X } from "lucide-react";
import SearchSelect from "../../../components/ui/SearchSelect";
import { confirmAsync } from "../../../components/ConfirmDialog";
import { notify } from "../../../components/Toaster";
import { useAuth } from "../../../context/AuthContext";
import { useLang } from "../../../context/LanguageContext";
import * as DB from "../../lib/accountingDb";
import { smartMatch } from "../../lib/smartSearch";
import { deleteList, fetchFacets, fetchLists, saveList } from "./priceListApi";
import { LIST_ERR_TXT, ruleLabel, validateList, type MatchKind, type PLRule, type PriceList } from "./priceListLogic";

const CARD = "bg-slate-900 border border-slate-800 rounded-2xl";
const INPUT = "w-full bg-slate-950 border border-slate-700 rounded-xl text-white px-3 py-2 text-sm outline-none focus:border-blue-500 transition-colors";
const BTN = "inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 border border-slate-700 text-slate-200 hover:text-white text-xs font-bold transition-colors disabled:opacity-40";
const BTN_BLUE = "inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white font-bold text-xs transition-colors";
type Draft = { id: number | null; name: string; notes: string; active: boolean; rules: (PLRule & { k: number })[] };
let seq = 1;
const blank = (): Draft => ({ id: null, name: "", notes: "", active: true, rules: [{ k: seq++, matchKind: "all", matchValue: "", minQty: 1, pct: -5 }] });

export default function PriceListsPage() {
  const { t, lang, isRTL } = useLang(); const l2 = lang === "en" ? "en" : "ar";
  const { ownedShopId } = (useAuth() as unknown as { ownedShopId: number | null }) ?? { ownedShopId: null };
  const [org, setOrg] = useState<{ id: number; name: string } | null>(null);
  const [rows, setRows] = useState<PriceList[]>([]); const [loading, setLoading] = useState(true); const [missing, setMissing] = useState(false);
  const [facets, setFacets] = useState<{ categories: string[]; brands: string[] }>({ categories: [], brands: [] });
  const [q, setQ] = useState(""); const [draft, setDraft] = useState<Draft | null>(null); const [busy, setBusy] = useState(false);

  const load = useCallback(async (orgId: number) => {
    setLoading(true); const r = await fetchLists(orgId); if (r.error) { setMissing(true); setRows([]); } else { setMissing(false); setRows(r.rows); } setLoading(false);
  }, []);
  useEffect(() => { let alive = true; void (async () => { const o = await DB.getOrgForBranch(ownedShopId ?? null); if (!alive || !o) { setLoading(false); return; } setOrg(o); void load(o.id); setFacets(await fetchFacets(o.id)); })(); return () => { alive = false; }; }, [ownedShopId, load]);

  const shown = useMemo(() => rows.filter((r) => smartMatch(q, r.name, r.notes)), [rows, q]);
  const err = draft ? validateList({ name: draft.name, rules: draft.rules }) : null;
  const why = (e: string): string => e === "MISSING_TABLES" ? t("Price lists are not enabled on the server yet.", "قوائم الأسعار غير مفعّلة على الخادم بعد.") : e === "NOT_ALLOWED" ? t("Only the organization owner or an admin can manage price lists.", "إدارة قوائم الأسعار لمالك المنشأة أو المشرف فقط.") : e === "READ_ONLY" ? t("This account is read-only.", "الحساب للقراءة فقط.") : e === "DUP_NAME" ? t("A list with this name already exists.", "توجد قائمة بهذا الاسم.") : e;
  const setRule = (k: number, p: Partial<PLRule>): void => setDraft((d) => d && { ...d, rules: d.rules.map((r) => (r.k === k ? { ...r, ...p } : r)) });
  const save = async (): Promise<void> => {
    if (!org || !draft || err) return; setBusy(true);
    const r = await saveList(org.id, { id: draft.id, name: draft.name, notes: draft.notes, active: draft.active, rules: draft.rules.map(({ k, ...x }) => { void k; return x; }) });
    setBusy(false); if (!r.ok) { notify.error(why(r.error ?? "")); return; }
    notify.success(t("Price list saved.", "تم حفظ قائمة الأسعار.")); setDraft(null); await load(org.id);
  };
  const remove = async (l: PriceList): Promise<void> => {
    if (!org) return; if (!(await confirmAsync({ message: t(`Delete the price list "${l.name}"? Existing quotations are not affected.`, `حذف قائمة الأسعار «${l.name}»؟ لا تتأثر عروض الأسعار المحفوظة.`) }))) return;
    const r = await deleteList(org.id, l.id); if (!r.ok) notify.error(why(r.error ?? "")); else { notify.success(t("Deleted.", "تم الحذف.")); await load(org.id); }
  };
  const kindOpts = [{ value: "all", label: t("All items", "كل الأصناف") }, { value: "category", label: t("Category", "فئة") }, { value: "brand", label: t("Brand", "ماركة") }];

  return (
    <div className="p-3 md:p-5 space-y-4 max-w-5xl mx-auto" dir={isRTL ? "rtl" : "ltr"} data-testid="pricelists-page">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div><h1 className="text-lg font-extrabold text-white flex items-center gap-2"><Tags size={18} />{t("Price lists", "قوائم الأسعار")}</h1>
          <p className="text-xs text-slate-400">{t("Each rule adds or subtracts a percentage from the item's selling price, by category or brand and minimum quantity. Apply a list from the quotation screen.", "كل قاعدة تزيد أو تنقص نسبة من سعر بيع الصنف حسب الفئة أو الماركة وحد الكمية. تُطبَّق القائمة من شاشة عرض السعر.")}</p></div>
        <div className="flex gap-2"><input className={`${INPUT} !w-48`} value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Search…", "بحث…")} />
          <button className={BTN_BLUE} disabled={missing || !org} onClick={() => setDraft(blank())} data-testid="pl-new"><Plus size={14} />{t("New list", "قائمة جديدة")}</button></div>
      </div>
      {missing && <div className="text-xs text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-xl px-3 py-2" data-testid="pl-missing">{why("MISSING_TABLES")}</div>}
      {loading ? <div className="p-8 text-center text-slate-400 text-sm">{t("Loading…", "جارٍ التحميل…")}</div>
        : !missing && shown.length === 0 ? <div className={`${CARD} p-8 text-center text-slate-400 text-sm`}>{t("No price lists yet.", "لا توجد قوائم أسعار بعد.")}</div>
        : <div className="grid gap-3 md:grid-cols-2">{shown.map((l) => (
          <div key={l.id} className={`${CARD} p-3 space-y-2`} data-testid={`pl-card-${l.id}`}>
            <div className="flex items-center justify-between gap-2"><div className="font-bold text-white">{l.name} {!l.active && <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-700 text-slate-200">{t("inactive", "موقوفة")}</span>}</div>
              <div className="flex gap-1.5"><button className={BTN} onClick={() => setDraft({ id: l.id, name: l.name, notes: l.notes, active: l.active, rules: l.rules.map((r) => ({ ...r, k: seq++ })) })}>{t("Edit", "تعديل")}</button>
                <button className={`${BTN} !text-red-300`} onClick={() => void remove(l)} aria-label={t("Delete", "حذف")}><Trash2 size={13} /></button></div></div>
            {l.notes && <div className="text-xs text-slate-400">{l.notes}</div>}
            <div className="flex flex-wrap gap-1.5">{l.rules.map((r, i) => <span key={i} className="text-[11px] px-2 py-0.5 rounded bg-slate-800 border border-slate-700 text-slate-200" dir="ltr">{ruleLabel(r, l2)}</span>)}</div>
          </div>))}</div>}

      {draft && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/60 p-3" role="dialog" aria-modal="true" dir={isRTL ? "rtl" : "ltr"} data-testid="pl-editor">
          <div className="w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-2xl border border-slate-700 bg-slate-900 p-4 space-y-3 text-slate-100">
            <div className="flex items-center justify-between"><h2 className="font-extrabold">{draft.id ? t("Edit price list", "تعديل قائمة أسعار") : t("New price list", "قائمة أسعار جديدة")}</h2><button className={BTN} onClick={() => setDraft(null)} aria-label={t("Close", "إغلاق")}><X size={14} /></button></div>
            <div className="grid gap-2 md:grid-cols-3">
              <label className="text-xs text-slate-300 md:col-span-1">{t("Name", "الاسم")}<input className={INPUT} maxLength={80} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} data-testid="pl-name" /></label>
              <label className="text-xs text-slate-300 md:col-span-1">{t("Notes", "ملاحظات")}<input className={INPUT} maxLength={300} value={draft.notes} onChange={(e) => setDraft({ ...draft, notes: e.target.value })} /></label>
              <label className="text-xs text-slate-300 flex items-end gap-2 pb-2"><input type="checkbox" checked={draft.active} onChange={(e) => setDraft({ ...draft, active: e.target.checked })} />{t("Active", "فعّالة")}</label>
            </div>
            <div className="space-y-2" data-testid="pl-rules">
              <div className="text-xs font-bold text-slate-300">{t("Rules (percentage: negative = discount, positive = markup)", "القواعد (النسبة: سالب = خصم، موجب = زيادة)")}</div>
              {draft.rules.map((r) => (
                <div key={r.k} className="grid gap-2 grid-cols-2 md:grid-cols-[9rem_1fr_6rem_6rem_2.5rem] items-end rounded-xl border border-slate-800 bg-slate-950 p-2">
                  <div><div className="text-[10px] text-slate-400 mb-1">{t("Applies to", "ينطبق على")}</div><SearchSelect<string> value={r.matchKind} onChange={(v) => v && setRule(r.k, { matchKind: v as MatchKind, matchValue: "" })} options={kindOpts} className={`${INPUT} flex items-center justify-between`} /></div>
                  <div><div className="text-[10px] text-slate-400 mb-1">{r.matchKind === "brand" ? t("Brand", "الماركة") : r.matchKind === "category" ? t("Category", "الفئة") : "—"}</div>
                    {r.matchKind === "all" ? <div className={`${INPUT} text-slate-500`}>—</div>
                      : <SearchSelect<string> value={r.matchValue} onChange={(v) => setRule(r.k, { matchValue: v ?? "" })} options={(r.matchKind === "brand" ? facets.brands : facets.categories).map((x) => ({ value: x, label: x }))} className={`${INPUT} flex items-center justify-between`} testId={`pl-val-${r.k}`} />}</div>
                  <div><div className="text-[10px] text-slate-400 mb-1">{t("Min qty", "حد الكمية")}</div><input type="number" min={0.001} step="any" className={INPUT} dir="ltr" value={r.minQty} onChange={(e) => setRule(r.k, { minQty: Number(e.target.value) })} /></div>
                  <div><div className="text-[10px] text-slate-400 mb-1">%</div><input type="number" step="any" className={INPUT} dir="ltr" value={r.pct} onChange={(e) => setRule(r.k, { pct: Number(e.target.value) })} data-testid={`pl-pct-${r.k}`} /></div>
                  <button className={`${BTN} !px-2`} onClick={() => setDraft({ ...draft, rules: draft.rules.filter((x) => x.k !== r.k) })} aria-label={t("Remove rule", "حذف القاعدة")}><Trash2 size={13} /></button>
                </div>))}
              <button className={BTN} onClick={() => setDraft({ ...draft, rules: [...draft.rules, { k: seq++, matchKind: "all", matchValue: "", minQty: 1, pct: 0 }] })} data-testid="pl-add-rule"><Plus size={13} />{t("Add rule", "إضافة قاعدة")}</button>
              <div className="text-[11px] text-slate-400">{t("Most specific rule wins (brand, then category, then all), then the highest quantity tier reached. Items with no recorded selling price are never changed.", "تُختار القاعدة الأخص (ماركة ثم فئة ثم الكل) ثم أعلى شريحة كمية تحققت. الأصناف بلا سعر بيع مسجَّل لا يتغير سعرها.")}</div>
            </div>
            {err && <div className="text-xs text-red-300" data-testid="pl-err">{LIST_ERR_TXT[err][l2]}</div>}
            <div className="flex justify-end gap-2"><button className={BTN} onClick={() => setDraft(null)}>{t("Cancel", "إلغاء")}</button><button className={BTN_BLUE} disabled={busy || !!err} onClick={() => void save()} data-testid="pl-save">{busy ? "…" : t("Save", "حفظ")}</button></div>
          </div>
        </div>)}
    </div>
  );
}
