// =============================================================
// src/pages/inventory/bulk/BulkEditDialog.tsx — تعديل جماعي للأصناف المحددة: الأسعار أو الفئة/الماركة، مع معاينة قبل/بعد وتأكيد.
// لا يغيّر الكميات ولا ينشئ قيودًا. عربي/إنجليزي، بحث ذكي في المعاينة، وضوح في الوضعين.
// =============================================================
import { useMemo, useState } from "react";
import { X } from "lucide-react";
import { confirmAsync } from "../../../components/ConfirmDialog";
import { notify } from "../../../components/Toaster";
import { useLang } from "../../../context/LanguageContext";
import { smartMatch } from "../../lib/smartSearch";
import { applyPricePlan, applyTextPlan } from "./bulkApi";
import { PRICE_ERR_TXT, SKIP_TXT, planPriceChange, planTextChange, validatePriceOpts, type BulkItem, type PriceField, type PriceMode } from "./bulkLogic";

const INPUT = "w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100";
const BTN = "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold bg-slate-800 text-slate-100 hover:bg-slate-700 disabled:opacity-40";
const BTN_BLUE = "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold bg-blue-600 text-white hover:bg-blue-500 disabled:opacity-40";
const n2 = (n: number | null): string => (n == null ? "—" : (Math.round(n * 100) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));

export default function BulkEditDialog({ items, categories, onClose, onDone }: { items: BulkItem[]; categories: string[]; onClose: () => void; onDone: () => void }) {
  const { t, lang } = useLang(); const l2 = lang === "en" ? "en" : "ar";
  const [tab, setTab] = useState<"price" | "text">("price");
  const [field, setField] = useState<PriceField>("selling"); const [mode, setMode] = useState<PriceMode>("pct");
  const [dir, setDir] = useState<"up" | "down">("up"); const [value, setValue] = useState(""); const [round, setRound] = useState<0 | 2>(2);
  const [brand, setBrand] = useState(""); const [category, setCategory] = useState("");
  const [q, setQ] = useState(""); const [busy, setBusy] = useState(false);

  const opts = useMemo(() => ({ field, mode, value: Number(value) || 0, dir, round }), [field, mode, value, dir, round]);
  const err = value === "" ? null : validatePriceOpts(opts);
  const pricePlan = useMemo(() => (value === "" || err ? [] : planPriceChange(items, opts)), [items, opts, value, err]);
  const textPlan = useMemo(() => planTextChange(items, { brand, category }), [items, brand, category]);
  const priceShown = useMemo(() => pricePlan.filter((r) => smartMatch(q, r.code, r.name)), [pricePlan, q]);
  const textShown = useMemo(() => textPlan.filter((r) => smartMatch(q, r.code, r.name)), [textPlan, q]);
  const priceCount = pricePlan.filter((r) => !r.skipped).length; const textCount = textPlan.filter((r) => r.changed).length;

  const apply = async () => {
    const n = tab === "price" ? priceCount : textCount; if (!n) return;
    const what = tab === "price" ? (field === "cost" ? t("cost price", "سعر التكلفة") : t("selling price", "سعر البيع")) : t("category/brand", "الفئة/الماركة");
    if (!(await confirmAsync({ message: t(`Update ${what} for ${n} item(s)? Quantities are not changed.`, `تعديل ${what} لـ ${n} صنف؟ لا تتغير الكميات.`) }))) return;
    setBusy(true);
    const r = tab === "price" ? await applyPricePlan(field, pricePlan) : await applyTextPlan(textPlan);
    setBusy(false);
    if (r.failed === 0) notify.success(t(`Updated ${r.done} item(s)`, `تم تعديل ${r.done} صنف ✓`)); else notify.error(t(`Updated ${r.done}, failed ${r.failed} (you may lack permission)`, `تم ${r.done} وفشل ${r.failed} (قد لا تملك صلاحية تعديلها)`));
    onDone();
  };

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/60 p-3" dir={l2 === "ar" ? "rtl" : "ltr"} data-testid="bulk-dialog">
      <div className="w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-2xl border border-slate-700 bg-slate-900 p-4 space-y-3 text-slate-100">
        <div className="flex items-center justify-between"><h2 className="text-base font-extrabold">{t(`Bulk edit — ${items.length} item(s)`, `تعديل جماعي — ${items.length} صنف`)}</h2><button className={BTN} onClick={onClose} aria-label={t("Close", "إغلاق")}><X size={14} /></button></div>
        <div className="flex gap-2">
          <button className={tab === "price" ? BTN_BLUE : BTN} onClick={() => setTab("price")} data-testid="bulk-tab-price">{t("Prices", "الأسعار")}</button>
          <button className={tab === "text" ? BTN_BLUE : BTN} onClick={() => setTab("text")} data-testid="bulk-tab-text">{t("Category / Brand", "الفئة / الماركة")}</button>
        </div>

        {tab === "price" ? (
          <div className="grid gap-2 md:grid-cols-5">
            <label className="text-xs text-slate-300">{t("Price", "السعر")}<select className={INPUT} value={field} onChange={(e) => setField(e.target.value as PriceField)}><option value="selling">{t("Selling price", "سعر البيع")}</option><option value="cost">{t("Cost price", "سعر التكلفة")}</option></select></label>
            <label className="text-xs text-slate-300">{t("Method", "الطريقة")}<select className={INPUT} value={mode} onChange={(e) => setMode(e.target.value as PriceMode)}><option value="pct">{t("Percentage", "نسبة %")}</option><option value="amount">{t("Fixed amount", "مبلغ")}</option><option value="set">{t("Set price", "تحديد سعر")}</option></select></label>
            {mode !== "set" && <label className="text-xs text-slate-300">{t("Direction", "الاتجاه")}<select className={INPUT} value={dir} onChange={(e) => setDir(e.target.value as "up" | "down")}><option value="up">{t("Increase", "رفع")}</option><option value="down">{t("Decrease", "خفض")}</option></select></label>}
            <label className="text-xs text-slate-300">{t("Value", "القيمة")}<input type="number" min={0} step="0.01" className={INPUT} value={value} onChange={(e) => setValue(e.target.value)} data-testid="bulk-value" /></label>
            {mode !== "set" && <label className="text-xs text-slate-300">{t("Rounding", "التقريب")}<select className={INPUT} value={round} onChange={(e) => setRound(Number(e.target.value) as 0 | 2)}><option value={2}>{t("2 decimals", "خانتان عشريتان")}</option><option value={0}>{t("Whole number", "عدد صحيح")}</option></select></label>}
            {err && <div className="md:col-span-5 text-xs text-red-300">{PRICE_ERR_TXT[err][l2]}</div>}
          </div>
        ) : (
          <div className="grid gap-2 md:grid-cols-2">
            <label className="text-xs text-slate-300">{t("New category (empty = unchanged)", "الفئة الجديدة (فارغ = بلا تغيير)")}<input list="bulk-cats" className={INPUT} value={category} onChange={(e) => setCategory(e.target.value)} data-testid="bulk-category" /></label>
            <datalist id="bulk-cats">{categories.map((c) => <option key={c} value={c} />)}</datalist>
            <label className="text-xs text-slate-300">{t("New brand (empty = unchanged)", "الماركة الجديدة (فارغ = بلا تغيير)")}<input className={INPUT} value={brand} onChange={(e) => setBrand(e.target.value)} data-testid="bulk-brand" /></label>
          </div>
        )}

        <input className={`${INPUT} max-w-xs`} placeholder={t("Search preview…", "بحث في المعاينة…")} value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="overflow-x-auto max-h-[40vh] overflow-y-auto rounded-lg border border-slate-800">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-slate-900"><tr className="text-xs text-slate-300 border-b border-slate-800">
              {(tab === "price" ? [t("Code", "الكود"), t("Item", "الصنف"), t("Old", "قبل"), t("New", "بعد"), t("Note", "ملاحظة")] : [t("Code", "الكود"), t("Item", "الصنف"), t("Category", "الفئة"), t("Brand", "الماركة")]).map((h) => <th key={h} className="p-2 text-start font-semibold">{h}</th>)}
            </tr></thead>
            <tbody>
              {tab === "price" ? priceShown.map((r) => (
                <tr key={r.id} className="border-b border-slate-800/60"><td className="p-2" dir="ltr">{r.code}</td><td className="p-2">{r.name}</td><td className="p-2 tabular-nums">{n2(r.oldValue)}</td>
                  <td className={`p-2 tabular-nums font-bold ${r.skipped ? "text-slate-400" : "text-emerald-300"}`}>{r.skipped === "NO_PRICE" ? "—" : n2(r.newValue)}</td><td className="p-2 text-xs text-slate-300">{r.skipped ? SKIP_TXT[r.skipped]?.[l2] ?? r.skipped : ""}</td></tr>
              )) : textShown.map((r) => (
                <tr key={r.id} className="border-b border-slate-800/60"><td className="p-2" dir="ltr">{r.code}</td><td className="p-2">{r.name}</td>
                  <td className="p-2 text-xs">{r.oldCategory || "—"} → <b className={r.newCategory !== r.oldCategory ? "text-emerald-300" : ""}>{r.newCategory || "—"}</b></td>
                  <td className="p-2 text-xs">{r.oldBrand || "—"} → <b className={r.newBrand !== r.oldBrand ? "text-emerald-300" : ""}>{r.newBrand || "—"}</b></td></tr>
              ))}
              {((tab === "price" && !priceShown.length) || (tab === "text" && !textShown.length)) && <tr><td colSpan={5} className="p-4 text-center text-slate-300">{tab === "price" && value === "" ? t("Enter a value to preview.", "أدخل قيمة لعرض المعاينة.") : t("Nothing to show.", "لا شيء للعرض.")}</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs text-slate-300">{t(`${tab === "price" ? priceCount : textCount} item(s) will change`, `سيتغير ${tab === "price" ? priceCount : textCount} صنف`)}</span>
          <div className="flex gap-2"><button className={BTN} onClick={onClose}>{t("Cancel", "إلغاء")}</button><button className={BTN_BLUE} disabled={busy || !(tab === "price" ? priceCount : textCount)} onClick={() => void apply()} data-testid="bulk-apply">{busy ? "…" : t("Apply", "تطبيق")}</button></div>
        </div>
      </div>
    </div>
  );
}
