// =============================================================
// LabelsPage.tsx — ملصقات الرف: اختيار أصناف الفرع (بحث ذكي) + عدد النسخ + مقاس + طباعة، وتوليد باركود للأصناف التي بلا باركود.
// بلا باركود: يُرمَّز كود الصنف (Code128). توليد الباركود يكتب products.barcode فقط للفارغ منه، بباركود واحد لكل كود داخل المنشأة.
// عربي/إنجليزي، RTL/LTR، وضوح في الوضعين.
// =============================================================
import { useCallback, useEffect, useMemo, useState } from "react";
import { Barcode, Eraser, Printer, RefreshCw, Wand2 } from "lucide-react";
import SearchSelect from "../../../components/ui/SearchSelect";
import { useAuth } from "../../../context/AuthContext";
import { useLang } from "../../../context/LanguageContext";
import { useOrgConfig } from "../../../context/OrgConfigContext";
import { confirmAsync } from "../../../components/ConfirmDialog";
import { notify } from "../../../components/Toaster";
import * as DB from "../../lib/accountingDb";
import { curAr, curEn } from "../../lib/orgConfig";
import { canDo } from "../../lib/permModel";
import { printHTML } from "../../print/printCore";
import { applyAssignments, clearBarcodes, fetchInternalBarcodes, fetchLabelItems, fetchOrgShopIds, fetchRowsForCodes } from "./labelsApi";
import { SIZES, buildLabelsHTML, expand, isInternalEan, maxInternalSeq, planBarcodes, planClear, type LabelItem, type Opts, type SizeKey } from "./labelsLogic";

const CARD = "bg-slate-900 border border-slate-800 rounded-2xl";
const INPUT = "w-full bg-slate-950 border border-slate-700 rounded-xl text-white px-3 py-2 text-sm outline-none focus:border-blue-500 transition-colors";
const LABEL = "text-[10px] text-slate-500 font-bold mb-1 block";
const BTN = "inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 border border-slate-700 text-slate-200 hover:text-white text-xs font-bold transition-colors disabled:opacity-50";
const BTN_BLUE = "inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white font-bold text-xs transition-colors";
const TH = "px-3 py-2 text-start font-bold text-slate-400 whitespace-nowrap";
const TD = "px-3 py-2 text-slate-200";
const fmt = (n: number): string => (Math.round(n * 100) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function LabelsPage() {
  const { t, lang, isRTL } = useLang();
  const auth = (useAuth() as unknown as { ownedShopId: number | null; branches?: { id: number; name: string }[]; isAdmin?: boolean; readOnly?: boolean; permissions?: string[] | null; actionPermissions?: Record<string, never> | null }) ?? { ownedShopId: null };
  const acc = { pages: auth.permissions ?? null, actions: (auth.actionPermissions ?? null) as never, isAdmin: !!auth.isAdmin, readOnly: !!auth.readOnly };
  const canEdit = canDo(acc, "inventory", "edit") && !auth.readOnly;
  const { cfg } = useOrgConfig();
  const currency = cfg?.currency_symbol || (isRTL ? curAr() : curEn());
  const [org, setOrg] = useState<{ id: number; name: string } | null>(null);
  const [shop, setShop] = useState<number | null>(auth.ownedShopId ?? auth.branches?.[0]?.id ?? null);
  const [q, setQ] = useState(""); const [items, setItems] = useState<LabelItem[]>([]); const [loading, setLoading] = useState(false); const [busy, setBusy] = useState(false);
  const [copies, setCopies] = useState<Map<number, number>>(new Map());
  const [size, setSize] = useState<SizeKey>("50x30");
  const [showName, setShowName] = useState(true); const [showCode, setShowCode] = useState(true); const [showPrice, setShowPrice] = useState(true); const [showShelf, setShowShelf] = useState(false);
  const [suffix, setSuffix] = useState("");

  useEffect(() => { let alive = true; (async () => { const o = await DB.getOrgForBranch(shop); if (alive && o) setOrg(o); })(); return () => { alive = false; }; }, [shop]);
  const load = useCallback(async () => {
    if (shop == null) return; setLoading(true);
    const r = await fetchLabelItems(shop, q); if (r.error) notify.error(r.error); setItems(r.items); setLoading(false);
  }, [shop, q]);
  useEffect(() => { const h = window.setTimeout(() => void load(), 250); return () => window.clearTimeout(h); }, [load]);

  const branchOpts = useMemo(() => (auth.branches ?? []).map((b) => ({ value: b.id, label: b.name })), [auth.branches]);
  // الأصناف المختارة تبقى حتى بعد تغيير البحث
  const [picked, setPicked] = useState<Map<number, LabelItem>>(new Map());
  useEffect(() => { setPicked((p) => { const n = new Map(p); for (const i of items) if (copies.has(i.id)) n.set(i.id, i); return n; }); }, [items, copies]);
  const list = items;
  const setCopy = (i: LabelItem, n: number): void => setCopies((m) => { const x = new Map(m); if (n > 0) x.set(i.id, Math.min(500, Math.floor(n))); else x.delete(i.id); return x; });
  const chosen = useMemo(() => [...copies.keys()].map((id) => picked.get(id) ?? items.find((i) => i.id === id)).filter((x): x is LabelItem => !!x), [copies, picked, items]);
  const ex = useMemo(() => expand(chosen, copies, showPrice), [chosen, copies, showPrice]);
  const noBarcode = chosen.filter((i) => !i.barcode);
  const generated = chosen.filter((i) => isInternalEan(i.barcode));
  const opts: Opts = { size, showName, showCode, showPrice, showShelf, priceSuffix: suffix, currency, dir: isRTL ? "rtl" : "ltr" };
  const doPrint = (): void => { if (!ex.labels.length) { notify.warn(t("Nothing to print.", "لا توجد ملصقات للطباعة.")); return; } printHTML(buildLabelsHTML(ex.labels, opts)); };
  const fillQty = (): void => setCopies(new Map(list.filter((i) => i.qty > 0).map((i) => [i.id, Math.min(500, Math.floor(i.qty))] as const).concat([...copies.entries()].filter(([id]) => !list.some((i) => i.id === id)))));

  const generate = async (): Promise<void> => {
    if (!org || !canEdit || !noBarcode.length) return;
    setBusy(true);
    try {
      const shops = await fetchOrgShopIds(org.id);
      const [rows, existing] = await Promise.all([fetchRowsForCodes(shops, noBarcode.map((i) => i.code).filter(Boolean)), fetchInternalBarcodes(shops)]);
      const plan = planBarcodes(rows.concat(noBarcode.filter((i) => !i.code.trim()).map((i) => ({ id: i.id, shop_id: i.shop_id, product_code: null, barcode: null }))), maxInternalSeq(existing));
      if (!plan.assignments.length) { notify.warn(t("No items need a barcode.", "لا توجد أصناف تحتاج باركود.")); setBusy(false); return; }
      const rowsN = plan.assignments.reduce((s, a) => s + a.ids.length, 0); const fresh = plan.assignments.filter((a) => !a.reused).length;
      const ok = await confirmAsync(t(`Assign ${fresh} new barcode(s) and ${plan.assignments.length - fresh} existing one(s) to ${rowsN} product row(s) across all branches that have the same item code? Existing barcodes are never replaced.`, `سيُعيَّن ${fresh} باركود جديد و${plan.assignments.length - fresh} موجود سابقًا إلى ${rowsN} سطر صنف في كل الفروع التي تحمل نفس كود الصنف. لا يُستبدل أي باركود موجود.`));
      if (!ok) { setBusy(false); return; }
      const r = await applyAssignments(plan.assignments);
      notify[r.failed ? "warn" : "success"](t(`Barcodes saved: ${r.done}${r.failed ? `, failed: ${r.failed}` : ""}.`, `تم حفظ الباركود: ${r.done}${r.failed ? `، وفشل: ${r.failed}` : ""}.`));
      await load();
    } catch (e) { notify.error(e instanceof Error ? e.message : String(e)); }
    setBusy(false);
  };

  const clearGenerated = async (): Promise<void> => {
    if (!org || !canEdit || !generated.length) return;
    setBusy(true);
    try {
      const shops = await fetchOrgShopIds(org.id);
      const rows = await fetchRowsForCodes(shops, generated.map((i) => i.code).filter(Boolean));
      const plan = planClear(generated, rows); const n = plan.groups.reduce((s, g) => s + g.ids.length, 0);
      if (!n) { notify.warn(t("No generated barcodes to remove.", "لا توجد باركودات مولَّدة للحذف.")); setBusy(false); return; }
      const ok = await confirmAsync(t(`Remove ${plan.groups.length} generated barcode(s) from ${n} product row(s) across all branches? Only barcodes generated by the system are removed (never ones you typed or imported). Labels already printed with them will no longer match.`, `سيُحذف ${plan.groups.length} باركود مولَّد من ${n} سطر صنف في كل الفروع؟ يُحذف فقط ما ولّده النظام (لا الباركود الذي أدخلته أو استوردته). الملصقات المطبوعة بها لن تعود تُمسح.`));
      if (!ok) { setBusy(false); return; }
      const r = await clearBarcodes(plan.groups);
      notify[r.failed ? "warn" : "success"](t(`Barcodes removed: ${r.done}${r.failed ? `, failed: ${r.failed}` : ""}.`, `تم حذف الباركود: ${r.done}${r.failed ? `، وفشل: ${r.failed}` : ""}.`));
      await load();
    } catch (e) { notify.error(e instanceof Error ? e.message : String(e)); }
    setBusy(false);
  };

  return (
    <div dir={isRTL ? "rtl" : "ltr"} className="p-4 md:p-6 space-y-4 max-w-6xl mx-auto" data-testid="labels-page">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <h1 className="text-lg font-black text-white flex items-center gap-2"><Barcode size={18} />{t("Shelf labels", "ملصقات الرف والباركود")}</h1>
        <div className="flex gap-1.5">
          <button className={BTN} onClick={() => void load()} disabled={loading}><RefreshCw size={13} />{t("Refresh", "تحديث")}</button>
          <button className={BTN} disabled={!canEdit || busy || !noBarcode.length} onClick={() => void generate()} data-testid="lb-generate"><Wand2 size={13} />{t(`Generate barcodes (${noBarcode.length})`, `توليد باركود (${noBarcode.length})`)}</button>
          <button className={BTN} disabled={!canEdit || busy || !generated.length} onClick={() => void clearGenerated()} data-testid="lb-clear"><Eraser size={13} />{t(`Remove generated (${generated.length})`, `حذف المولَّد (${generated.length})`)}</button>
          <button className={BTN_BLUE} disabled={!ex.labels.length} onClick={doPrint} data-testid="lb-print"><Printer size={13} />{t(`Print (${ex.labels.length})`, `طباعة (${ex.labels.length})`)}</button>
        </div>
      </div>
      <p className="text-[11px] text-slate-400">{t("Pick items, set copies, print. Items without a barcode print their item code as the barcode; generate barcodes to give them a unique scannable one (shared across branches for the same item code). Items with no selling price are skipped when the price is shown.", "اختر الأصناف وعدد النسخ ثم اطبع. الصنف بلا باركود يُطبع كوده كباركود؛ ولتخصيص باركود فريد قابل للمسح استعمل «توليد باركود» (يتشارك نفس الباركود كل الفروع لنفس كود الصنف). الأصناف بلا سعر بيع تُتخطى عند إظهار السعر.")}</p>

      <div className={`${CARD} p-4 space-y-3`}>
        <div className="flex gap-2 flex-wrap items-end">
          <input className={`${INPUT} md:max-w-xs`} placeholder={t("Search code, name, brand, barcode…", "ابحث بالكود أو الاسم أو الماركة أو الباركود…")} value={q} onChange={(e) => setQ(e.target.value)} data-testid="lb-search" />
          <div className="w-52"><label className={LABEL}>{t("Branch", "الفرع")}</label>
            <SearchSelect<number> value={shop ?? ""} onChange={(v) => { setShop(v === "" ? null : Number(v)); setCopies(new Map()); setPicked(new Map()); }} options={branchOpts} className={`${INPUT} flex items-center justify-between`} testId="lb-branch" /></div>
          <div className="w-52"><label className={LABEL}>{t("Label size", "مقاس الملصق")}</label>
            <SearchSelect<string> value={size} onChange={(v) => v && setSize(v as SizeKey)} options={(Object.keys(SIZES) as SizeKey[]).map((k) => ({ value: k, label: lang === "en" ? SIZES[k].en : SIZES[k].ar }))} className={`${INPUT} flex items-center justify-between`} testId="lb-size" /></div>
          <div className="w-44"><label className={LABEL}>{t("Price note", "ملاحظة السعر")}</label>
            <SearchSelect<string> value={suffix} onChange={(v) => setSuffix(String(v))} options={[{ value: "", label: t("None", "بدون") }, { value: t("incl. VAT", "شامل الضريبة"), label: t("incl. VAT", "شامل الضريبة") }, { value: t("excl. VAT", "قبل الضريبة"), label: t("excl. VAT", "قبل الضريبة") }]} className={`${INPUT} flex items-center justify-between`} /></div>
        </div>
        <div className="flex gap-3 flex-wrap text-xs text-slate-200">
          {([[showName, setShowName, t("Name", "الاسم")], [showCode, setShowCode, t("Code text", "نص الكود")], [showPrice, setShowPrice, t("Price", "السعر")], [showShelf, setShowShelf, t("Shelf", "موقع الرف")]] as [boolean, (v: boolean) => void, string][]).map(([v, set, l]) => (
            <label key={l} className="inline-flex items-center gap-1.5"><input type="checkbox" checked={v} onChange={(e) => set(e.target.checked)} />{l}</label>))}
          <button className={`${BTN} !py-1`} onClick={fillQty} data-testid="lb-fill-qty">{t("Copies = stock qty (listed)", "النسخ = الكمية (للمعروض)")}</button>
          <button className={`${BTN} !py-1`} onClick={() => setCopies(new Map())}>{t("Clear", "مسح")}</button>
        </div>
        {(ex.noPrice.length > 0 || ex.noCode.length > 0) && (
          <div className="text-[11px] rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-200 px-3 py-2" data-testid="lb-warn">
            {ex.noPrice.length > 0 && <div>{t(`${ex.noPrice.length} item(s) skipped: no selling price.`, `يُتخطى ${ex.noPrice.length} صنف: بلا سعر بيع.`)}</div>}
            {ex.noCode.length > 0 && <div>{t(`${ex.noCode.length} item(s) skipped: code can't be encoded as a barcode — generate a barcode for them.`, `يُتخطى ${ex.noCode.length} صنف: كوده لا يصلح باركودًا — ولّد له باركودًا.`)}</div>}
          </div>)}
        {loading ? <div className="p-6 text-center text-slate-500 text-sm">{t("Loading…", "جارٍ التحميل…")}</div> : list.length === 0 ? (
          <div className="p-6 text-center text-slate-400 text-sm">{t("No items.", "لا توجد أصناف.")}</div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-800 max-h-[60vh]">
            <table className="w-full text-xs"><thead className="bg-slate-950 sticky top-0"><tr><th className={TH}>{t("Copies", "النسخ")}</th><th className={TH}>{t("Code", "الكود")}</th><th className={TH}>{t("Item", "الصنف")}</th><th className={TH}>{t("Barcode", "الباركود")}</th><th className={TH}>{t("Price", "السعر")}</th><th className={TH}>{t("Stock", "الكمية")}</th></tr></thead>
              <tbody>{list.map((i) => (
                <tr key={i.id} className="border-t border-slate-800">
                  <td className={TD}><input type="number" min={0} max={500} className="w-16 bg-slate-950 border border-slate-700 rounded-lg text-white px-2 py-1 text-xs" value={copies.get(i.id) ?? ""} placeholder="0" onChange={(e) => setCopy(i, Number(e.target.value))} aria-label={i.code} /></td>
                  <td className={`${TD} font-bold`} dir="ltr">{i.code}</td><td className={TD}>{i.name}{i.brand && <span className="text-slate-400"> · {i.brand}</span>}</td>
                  <td className={TD} dir="ltr">{i.barcode || <span className="text-amber-300">{t("none", "لا يوجد")}</span>}</td>
                  <td className={`${TD} tabular-nums`}>{i.price > 0 ? fmt(i.price) : <span className="text-amber-300">—</span>}</td><td className={`${TD} tabular-nums`}>{i.qty}</td></tr>))}</tbody></table>
          </div>)}
      </div>
    </div>
  );
}
