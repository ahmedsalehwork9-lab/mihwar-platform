// =============================================================
// QtyUpdateDialog.tsx — تحديث كميات فرع واحد من Excel/CSV بمعاينة قبل الحفظ. لا يغيّر الاسم/السعر ولا ينشئ قيودًا.
// عربي/إنجليزي، بحث ذكي في المعاينة، وضوح في الوضعين.
// =============================================================
import { useMemo, useRef, useState } from "react";
import { Download, Upload, X } from "lucide-react";
import { confirmAsync } from "../../../components/ConfirmDialog";
import { notify } from "../../../components/Toaster";
import { useLang } from "../../../context/LanguageContext";
import { smartMatch } from "../../lib/smartSearch";
import { applyQtyPlan } from "./qtyUpdateApi";
import { STATUS_TXT, parseQtyFile, planQtyUpdate, type QtyFileRow, type QtyItem, type QtyStatus } from "./qtyUpdateLogic";

const INPUT = "rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100";
const BTN = "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold bg-slate-800 text-slate-100 hover:bg-slate-700 disabled:opacity-40";
const BTN_BLUE = "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold bg-blue-600 text-white hover:bg-blue-500 disabled:opacity-40";
const n2 = (n: number): string => (Math.round(n * 100) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const q3 = (n: number | null): string => (n == null ? "—" : (Math.round(n * 1000) / 1000).toLocaleString("en-US", { maximumFractionDigits: 3 }));
const SHOW_MAX = 300;

export default function QtyUpdateDialog({ items, branchLabel, onClose, onDone }: { items: QtyItem[]; branchLabel: string; onClose: () => void; onDone: () => void }) {
  const { t, lang } = useLang(); const l2 = lang === "en" ? "en" : "ar";
  const shops = useMemo(() => [...new Set(items.map((i) => i.shop_id))], [items]);
  const shopId = shops.length === 1 ? shops[0] : null;
  const fileRef = useRef<HTMLInputElement>(null);
  const [fileRows, setFileRows] = useState<QtyFileRow[] | null>(null); const [blank, setBlank] = useState(0); const [fileName, setFileName] = useState("");
  const [q, setQ] = useState(""); const [flt, setFlt] = useState<"all" | QtyStatus>("all"); const [busy, setBusy] = useState(false);
  const result = useMemo(() => (fileRows ? planQtyUpdate(items, fileRows, blank) : null), [fileRows, items, blank]);
  const shown = useMemo(() => (result ? result.plan.filter((p) => (flt === "all" || p.status === flt) && smartMatch(q, p.code, p.name)) : []), [result, flt, q]);

  const downloadTemplate = async (): Promise<void> => {
    const XLSX = await import("xlsx");
    const aoa: (string | number)[][] = [[t("Fill only the 'quantity' column. Leave it empty to skip an item.", "املأ عمود quantity فقط. اتركه فارغًا لتجاهل الصنف.")], ["product_code", "product_name", t("Current quantity", "الكمية الحالية"), "quantity"], ...items.map((i) => [i.code, i.name, i.qty, ""])];
    const ws = XLSX.utils.aoa_to_sheet(aoa); ws["!cols"] = [{ wch: 22 }, { wch: 44 }, { wch: 14 }, { wch: 14 }];
    items.forEach((_, k) => { const c = ws[XLSX.utils.encode_cell({ r: k + 2, c: 0 })]; if (c) c.t = "s"; }); // الكود نصًّا كي لا تضيع الأصفار البادئة
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "quantities");
    XLSX.writeFile(wb, `quantities_${branchLabel.replace(/[^\w\u0600-\u06FF-]+/g, "_")}.xlsx`);
  };

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = e.target.files?.[0]; e.target.value = ""; if (!file) return;
    try {
      let all: string[][];
      if (/\.(xlsx|xls)$/i.test(file.name)) {
        const XLSX = await import("xlsx"); const wb = XLSX.read(await file.arrayBuffer(), { type: "array" }); const ws = wb.Sheets[wb.SheetNames[0]];
        all = ws ? (XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: "", blankrows: false }) as unknown[][]).map((r) => r.map((c) => String(c ?? "").trim())) : [];
      } else all = (await file.text()).split(/\r?\n/).filter((l) => l.trim()).map((l) => l.split(",").map((c) => c.replace(/^"|"$/g, "").trim()));
      const r = parseQtyFile(all);
      if (r.error === "NO_HEADER") { notify.error(t("Could not find the 'product_code' and 'quantity' columns.", "لم أجد عمودي product_code وquantity في الملف.")); return; }
      if (r.error) { notify.error(t("The file has no data rows.", "الملف بلا صفوف بيانات.")); return; }
      setFileName(file.name); setFileRows(r.rows); setBlank(r.blank); setFlt("all"); setQ("");
    } catch { notify.error(t("Could not read the file.", "تعذّرت قراءة الملف.")); }
  };

  const apply = async (): Promise<void> => {
    if (!result || shopId == null || busy) return; const n = result.summary.update; if (!n) return;
    const ok = await confirmAsync({ message: t(`Update the quantity of ${n} item(s) in ${branchLabel}? Names, prices and accounting entries are not changed. Inventory value: ${n2(result.summary.valueBefore)} → ${n2(result.summary.valueAfter)}.`, `تحديث كمية ${n} صنف في ${branchLabel}؟ لا تتغير الأسماء ولا الأسعار ولا القيود المحاسبية. قيمة المخزون: ${n2(result.summary.valueBefore)} ← ${n2(result.summary.valueAfter)}.`) });
    if (!ok) return;
    setBusy(true); const r = await applyQtyPlan(shopId, result.plan); setBusy(false);
    if (r.failed === 0) notify.success(t(`Updated ${r.done} item(s)`, `تم تحديث ${r.done} صنف ✓`)); else notify.error(t(`Updated ${r.done}, failed ${r.failed} (you may lack permission)`, `تم ${r.done} وفشل ${r.failed} (ربما لا تملك الصلاحية)`));
    onDone();
  };

  const s = result?.summary;
  const chip = (label: string, v: number, tone: string): JSX.Element => <span className={`rounded-full border border-slate-700 px-2.5 py-1 text-[11px] font-bold ${tone}`}>{label}: <b dir="ltr">{v}</b></span>;
  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/60 p-3" dir={l2 === "ar" ? "rtl" : "ltr"} data-testid="qty-dialog" role="dialog" aria-modal="true">
      <div className="w-full max-w-4xl max-h-[92vh] overflow-y-auto rounded-2xl border border-slate-700 bg-slate-900 p-4 space-y-3 text-slate-100">
        <div className="flex items-center justify-between gap-2"><div><h2 className="text-base font-extrabold">{t("Update quantities from Excel", "تحديث الكميات من Excel")}</h2><p className="text-xs text-slate-400">{branchLabel}</p></div><button className={BTN} onClick={onClose} aria-label={t("Close", "إغلاق")} data-testid="qty-close"><X size={14} /></button></div>
        {shopId == null ? (
          <div role="alert" className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-100" data-testid="qty-multi">{t("The list shows more than one branch. Turn off “All branches” and pick a single branch first, so quantities are never written to the wrong branch.", "القائمة تعرض أكثر من فرع. ألغِ «كل الفروع» واختر فرعًا واحدًا أولًا، حتى لا تُكتب الكميات في فرع خاطئ.")}</div>
        ) : (<>
          <div className="rounded-xl border border-slate-700 bg-slate-950/60 p-3 text-xs text-slate-300 space-y-1">
            <p>{t("1) Download the branch items file. 2) Fill only the “quantity” column (leave it empty to skip). 3) Upload it and review the preview before saving.", "1) نزّل ملف أصناف الفرع. 2) املأ عمود «quantity» فقط (اتركه فارغًا لتجاهل الصنف). 3) ارفع الملف وراجع المعاينة قبل الحفظ.")}</p>
            <p className="text-slate-400">{t("Only the quantity changes. No accounting entry is created, so this does not double-count the opening inventory already in the ledger.", "تتغير الكمية فقط. لا يُنشأ أي قيد محاسبي، فلا يتكرر رصيد المخزون الافتتاحي الموجود في الدفتر.")}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button className={BTN} onClick={() => void downloadTemplate()} data-testid="qty-template"><Download size={13} />{t(`Download items file (${items.length})`, `تنزيل ملف الأصناف (${items.length})`)}</button>
            <button className={BTN_BLUE} onClick={() => fileRef.current?.click()} data-testid="qty-upload"><Upload size={13} />{t("Upload filled file", "رفع الملف المعبّأ")}</button>
            <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={(e) => void onFile(e)} data-testid="qty-file" />
            {fileName && <span className="self-center text-xs text-slate-400" dir="ltr">{fileName}</span>}
          </div>
        </>)}
        {s && result && (<>
          <div className="flex flex-wrap gap-2" data-testid="qty-summary">
            {chip(t("Will update", "سيُحدَّث"), s.update, "text-emerald-300")}{chip(t("Same", "نفس الكمية"), s.same, "text-slate-300")}{chip(t("Empty (skipped)", "فارغ (يُتجاهل)"), s.blank, "text-slate-300")}
            {chip(t("Not found", "غير موجود"), s.not_found, "text-amber-300")}{chip(t("Repeated", "مكرر"), s.dup_file + s.ambiguous, "text-amber-300")}{chip(t("Invalid", "غير صالح"), s.invalid, "text-red-300")}
          </div>
          <div className="rounded-xl border border-slate-700 p-2.5 text-xs" data-testid="qty-value">{t("Branch inventory value (cost × quantity):", "قيمة مخزون الفرع (التكلفة × الكمية):")} <b className="font-mono" dir="ltr">{n2(s.valueBefore)} → {n2(s.valueAfter)}</b></div>
          <div className="flex flex-wrap gap-2">
            <input className={`${INPUT} flex-1 min-w-[12rem]`} value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Search code or name…", "ابحث بالكود أو الاسم…")} data-testid="qty-q" />
            <select className={INPUT} value={flt} onChange={(e) => setFlt(e.target.value as "all" | QtyStatus)} aria-label={t("Status", "الحالة")}><option value="all">{t("All", "الكل")}</option>{(Object.keys(STATUS_TXT) as QtyStatus[]).map((k) => <option key={k} value={k}>{t(STATUS_TXT[k].en, STATUS_TXT[k].ar)}</option>)}</select>
          </div>
          <div className="overflow-x-auto rounded-xl border border-slate-800"><table className="w-full text-xs" style={{ minWidth: 620 }} data-testid="qty-table">
            <thead className="bg-slate-950 text-slate-400"><tr><th className="p-2 text-start">{t("Row", "السطر")}</th><th className="p-2 text-start">{t("Code", "الكود")}</th><th className="p-2 text-start">{t("Item", "الصنف")}</th><th className="p-2 text-end">{t("Current", "الحالية")}</th><th className="p-2 text-end">{t("New", "الجديدة")}</th><th className="p-2 text-start">{t("Status", "الحالة")}</th></tr></thead>
            <tbody>{shown.slice(0, SHOW_MAX).map((p) => (<tr key={`${p.line}-${p.code}`} className="border-t border-slate-800" data-testid="qty-row"><td className="p-2 font-mono text-slate-500" dir="ltr">{p.line}</td><td className="p-2 font-mono" dir="ltr">{p.code}</td><td className="p-2">{p.name || "—"}</td><td className="p-2 text-end font-mono" dir="ltr">{q3(p.oldQty)}</td><td className="p-2 text-end font-mono font-bold" dir="ltr">{q3(p.newQty)}</td><td className={`p-2 font-bold ${STATUS_TXT[p.status].tone}`}>{t(STATUS_TXT[p.status].en, STATUS_TXT[p.status].ar)}</td></tr>))}</tbody></table></div>
          {shown.length > SHOW_MAX && <p className="text-[11px] text-slate-400">{t(`Showing the first ${SHOW_MAX} of ${shown.length}. Use search or the status filter.`, `يعرض أول ${SHOW_MAX} من ${shown.length}. استعمل البحث أو تصفية الحالة.`)}</p>}
          <div className="flex justify-end"><button className={BTN_BLUE} disabled={busy || !s.update} onClick={() => void apply()} data-testid="qty-apply">{t(`Update ${s.update} item(s)`, `تحديث ${s.update} صنف`)}</button></div>
        </>)}
      </div>
    </div>
  );
}
