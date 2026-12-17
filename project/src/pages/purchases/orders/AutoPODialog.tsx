// =============================================================
// AutoPODialog.tsx — أوامر شراء تلقائية مقترحة: من حركة المخزون (مبيعات الفترة) + حد الطلب/المتاح + أرخص مورّد من آخر أسعار الشراء.
// يُنشئ مسودات فقط (لا قيد ولا حركة مخزون) بعد مراجعتك. عربي/إنجليزي، بحث ذكي، وضوح في الوضعين.
// =============================================================
import { useCallback, useEffect, useMemo, useState } from "react";
import { RefreshCw, Save, Trash2, X } from "lucide-react";
import { useLang } from "../../../context/LanguageContext";
import { notify } from "../../../components/Toaster";
import SearchSelect from "../../../components/ui/SearchSelect";
import { smartMatch } from "../../lib/smartSearch";
import { fetchSalesAgg, fetchStockRows } from "../../inventory/reorder/reorderApi";
import { DEFAULT_PARAMS, computeSuggestions, type Params, type Suggestion } from "../../inventory/reorder/reorderLogic";
import { buildAutoGroups, codeKey, quotesByCode, totalSaving, type AutoGroup, type SupplierQuote } from "./autoPoLogic";
import { fetchPricePoints } from "./autoPoApi";
import { createPO } from "./poApi";

const INPUT = "w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100";
const BTN = "inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-bold text-slate-200 hover:bg-slate-700 disabled:opacity-40";
const ymd = (d: Date): string => d.toISOString().slice(0, 10);
const fmt = (n: number): string => (Number(n) || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const r2 = (n: number): number => Math.round(n * 100) / 100;

type Props = { orgId: number; orgName: string; branches: { id: number; name: string }[]; poBranchId: number | null; suppliers: { id: number; name: string }[]; onClose: (created: boolean) => void };

export default function AutoPODialog({ orgId, branches, poBranchId, suppliers, onClose }: Props) {
  const { t, isRTL } = useLang();
  const [params, setParams] = useState<Params>(DEFAULT_PARAMS);
  const [sugs, setSugs] = useState<Suggestion[]>([]);
  const [quotes, setQuotes] = useState<Map<string, SupplierQuote[]>>(new Map());
  const [overrides, setOverrides] = useState<Map<string, number | null>>(new Map());
  const [qtyEdit, setQtyEdit] = useState<Map<string, number>>(new Map());
  const [off, setOff] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false); const [saving, setSaving] = useState(false); const [err, setErr] = useState<string | null>(null);
  const [q, setQ] = useState(""); const [stats, setStats] = useState({ stagnant: 0, healthy: 0 });
  const supName = useMemo(() => new Map(suppliers.map((s) => [s.id, s.name])), [suppliers]);

  const load = useCallback(async () => {
    if (!branches.length) return; setBusy(true); setErr(null);
    const st = await fetchStockRows(branches.map((b) => b.id));
    const codeOf = new Map(st.rows.map((r) => [r.productId, r.code] as const));
    const today = ymd(new Date());
    const [sa, pr] = await Promise.all([fetchSalesAgg(orgId, ymd(new Date(Date.now() - params.days * 86400000)), codeOf), fetchPricePoints(orgId, ymd(new Date(Date.now() - 365 * 86400000)), codeOf)]);
    const e = st.error || sa.error || pr.error; if (e) setErr(e);
    const res = computeSuggestions(st.rows, sa.agg, today, params);
    setSugs(res.suggestions); setStats({ stagnant: res.stagnant, healthy: res.healthy }); setQuotes(quotesByCode(pr.points, today)); setOverrides(new Map()); setQtyEdit(new Map()); setOff(new Set()); setBusy(false);
  }, [branches, orgId, params]);
  useEffect(() => { void load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  const groups: AutoGroup[] = useMemo(() => buildAutoGroups(sugs, quotes, overrides).map((g) => {
    const lines = g.lines.filter((l) => !off.has(codeKey(l.code) || `#${l.productId}`)).map((l) => { const k = codeKey(l.code) || `#${l.productId}`; return { ...l, qty: qtyEdit.get(k) ?? l.qty }; });
    return { ...g, lines, total: r2(lines.reduce((s, l) => s + l.qty * l.estCost, 0)) };
  }).filter((g) => g.lines.length), [sugs, quotes, overrides, qtyEdit, off]);
  const gName = (g: AutoGroup): string => (g.partyId != null ? supName.get(g.partyId) || g.supplier : "") || t("No supplier (no price history)", "بلا مورّد (لا سجل أسعار)");
  const grand = r2(groups.reduce((s, g) => s + g.total, 0)); const nLines = groups.reduce((s, g) => s + g.lines.length, 0);

  const create = async (): Promise<void> => {
    if (saving || !groups.length) return; setSaving(true);
    const exp = ymd(new Date(Date.now() + params.leadDays * 86400000)); let ok = 0; let bad: string | null = null;
    for (const g of groups) {
      const r = await createPO(orgId, { branch_id: poBranchId, date: ymd(new Date()), expected_date: exp, party_id: g.partyId, supplier_name: g.partyId != null ? gName(g) : null,
        items: g.lines.map((l) => ({ product_id: l.productId, code: l.code, name: l.name, qty: l.qty, cost: l.estCost })), discount: 0, tax_rate: 15,
        notes: t(`Auto-suggested from stock movement (${params.days}d sales, lead ${params.leadDays}d, cover ${params.coverDays}d) and best recent supplier price.`, `مقترح تلقائيًا من حركة المخزون (مبيعات ${params.days} يومًا، توريد ${params.leadDays} أيام، تغطية ${params.coverDays} يومًا) وأفضل سعر مورّد حديث.`) });
      if (r.ok) ok++; else { bad = r.error; break; }
    }
    setSaving(false);
    if (bad) { notify(`${t("Created", "أُنشئ")} ${ok} — ${bad}`); if (ok) onClose(true); return; }
    notify(t(`${ok} draft purchase order(s) created.`, `أُنشئت ${ok} مسودة أمر شراء.`)); onClose(true);
  };
  const num = (k: keyof Params, v: string): void => setParams({ ...params, [k]: Math.max(1, Math.round(Number(v) || 1)) });

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true" data-testid="auto-po-dialog" dir={isRTL ? "rtl" : "ltr"}>
      <div className="w-full max-w-5xl max-h-[92vh] overflow-y-auto rounded-2xl border border-slate-700 bg-slate-900 p-4 text-slate-100 shadow-2xl space-y-3">
        <div className="flex items-center justify-between gap-2"><div><h2 className="font-bold">{t("Auto purchase orders", "أوامر شراء تلقائية")}</h2>
          <p className="text-xs text-slate-400">{t("Quantities come from stock movement and reorder level; each item goes to the supplier with the lowest recent price. Transfers between branches are covered first. Nothing is saved until you create the drafts.", "الكميات من حركة المخزون وحد الطلب والمتاح؛ وكل صنف يذهب لأرخص مورّد من آخر أسعار الشراء. التحويل بين الفروع يُغطّى أولًا. لا يُحفظ شيء حتى تنشئ المسودات.")}</p></div>
          <button type="button" className={BTN} onClick={() => onClose(false)} aria-label={t("Close", "إغلاق")}><X size={14} /></button></div>
        <div className="grid gap-2 sm:grid-cols-5 items-end">
          {([["days", t("Sales window (days)", "فترة المبيعات (يوم)")], ["leadDays", t("Supplier lead (days)", "مدة التوريد (يوم)")], ["coverDays", t("Cover (days)", "التغطية المطلوبة (يوم)")], ["stagnantDays", t("Stagnant after (days)", "راكد بعد (يوم)")]] as [keyof Params, string][]).map(([k, lb]) => (
            <div key={k}><label className="block text-[11px] text-slate-400 mb-0.5">{lb}</label><input className={INPUT} inputMode="numeric" value={params[k]} onChange={(e) => num(k, e.target.value)} /></div>))}
          <button type="button" className={BTN} onClick={() => void load()} disabled={busy}><RefreshCw size={13} className={busy ? "animate-spin" : ""} /> {t("Recalculate", "إعادة الحساب")}</button>
        </div>
        <input className={INPUT} value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Smart search: code, item, supplier…", "بحث ذكي: كود، صنف، مورّد…")} />
        {err && <div role="alert" className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-2 text-xs text-amber-100">{err}</div>}
        {busy ? <p className="text-sm text-slate-400 py-6 text-center">{t("Calculating…", "جارٍ الحساب…")}</p>
          : !groups.length ? <p className="text-sm text-slate-400 py-6 text-center" data-testid="auto-po-empty">{t("Nothing needs purchasing now.", "لا شيء يحتاج شراءً الآن.")} ({stats.stagnant} {t("stagnant skipped", "راكد مُستبعد")})</p>
          : <div className="space-y-3">
            <div className="flex flex-wrap gap-3 text-xs text-slate-300"><span>{t("Orders", "الأوامر")}: <b className="tabular-nums">{groups.length}</b></span><span>{t("Items", "الأصناف")}: <b className="tabular-nums">{nLines}</b></span><span>{t("Est. total (before VAT)", "الإجمالي التقديري (قبل الضريبة)")}: <b className="tabular-nums">{fmt(grand)}</b></span>
              <span className="text-emerald-300">{t("Saving vs next-best supplier", "الوفر مقابل ثاني أرخص مورّد")}: <b className="tabular-nums">{fmt(totalSaving(groups))}</b></span><span className="text-slate-400">{stats.stagnant} {t("stagnant skipped", "راكد مُستبعد")}</span></div>
            {groups.map((g) => {
              const lines = g.lines.filter((l) => smartMatch(q, l.code, l.name, gName(g)));
              if (!lines.length) return null;
              return (
                <div key={g.partyId ?? "none"} className="rounded-xl border border-slate-800 p-2 space-y-1.5" data-testid="auto-po-group">
                  <div className="flex items-center justify-between gap-2"><b className="text-sm">{gName(g)}</b><span className="text-xs text-slate-300 tabular-nums">{g.lines.length} {t("items", "صنف")} — {fmt(g.total)}</span></div>
                  {lines.map((l) => { const k = codeKey(l.code) || `#${l.productId}`; const all = [...(l.best ? [l.best] : []), ...l.alts];
                    return (
                      <div key={k} className="grid gap-1.5 sm:grid-cols-[1fr_200px_80px_90px_36px] items-center text-sm">
                        <div className="min-w-0"><div className="truncate font-semibold">{l.name}</div><div className="text-[11px] text-slate-400 truncate">{l.code} · {l.branches.map((b) => `${branches.find((x) => x.id === b.branchId)?.name ?? b.branchId}: ${b.qty}`).join(" | ")}</div></div>
                        {all.length ? <SearchSelect<number> value={l.best?.partyId ?? ""} onChange={(v) => setOverrides(new Map(overrides).set(k, v === "" ? null : Number(v)))} emptyLabel={t("— No supplier —", "— بلا مورّد —")} options={all.map((x) => ({ value: x.partyId, label: supName.get(x.partyId) || x.supplier || String(x.partyId), hint: fmt(x.cost) }))} ariaLabel={t("Supplier", "المورد")} searchPlaceholder={t("Search suppliers…", "ابحث في الموردين…")} />
                          : <span className="text-[11px] text-slate-400">{t("No price history", "لا سجل أسعار")}</span>}
                        <input className={INPUT} inputMode="decimal" aria-label={t("Qty", "الكمية")} value={l.qty} onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v) && v > 0) setQtyEdit(new Map(qtyEdit).set(k, v)); }} />
                        <span className="text-xs tabular-nums text-slate-300">{fmt(l.estCost)}{l.saving > 0 && <span className="block text-emerald-300">−{fmt(l.saving)}</span>}</span>
                        <button type="button" className={BTN} aria-label={t("Remove", "حذف")} onClick={() => setOff(new Set(off).add(k))}><Trash2 size={13} /></button>
                      </div>); })}
                </div>); })}
          </div>}
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-800 pt-3">
          <button type="button" className={BTN} onClick={() => onClose(false)}>{t("Cancel", "إلغاء")}</button>
          <button type="button" className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-40 px-4 py-2 text-xs font-black text-white" disabled={saving || busy || !groups.length} onClick={() => void create()} data-testid="auto-po-create"><Save size={14} /> {saving ? t("Creating…", "جارٍ الإنشاء…") : t(`Create ${groups.length} draft order(s)`, `إنشاء ${groups.length} مسودة أمر`)}</button>
        </div>
      </div>
    </div>
  );
}
