// =============================================================
// PurchaseOrderDialog.tsx — أمر شراء من اقتراحات إعادة الطلب: تعديل الكميات، اختيار المورد، Excel / نسخ / واتساب / طباعة.
// لا يكتب في القاعدة. التكلفة لا تُرسل للمورد إلا إن اخترتَ ذلك صراحةً.
// =============================================================
import { useMemo, useState } from "react";
import * as XLSX from "xlsx";
import { Copy, Download, MessageCircle, Printer, Save, Trash2, X } from "lucide-react";
import { useAuth } from "../../../context/AuthContext";
import { PO_UNSUPPORTED, createPO } from "../../purchases/orders/poApi";
import { itemsFromReorder } from "../../purchases/orders/poLogic";
import { notify } from "../../../components/Toaster";
import DatePicker from "../../../components/ui/DatePicker";
import SearchSelect from "../../../components/ui/SearchSelect";
import { useLang } from "../../../context/LanguageContext";
import { whatsappLink } from "../../lib/whatsappLink";
import { printReportDoc } from "../../reports/reportsOut";
import { poRows, poText, poTotals, withQty, type POLine } from "./purchaseOrderLogic";

const INPUT = "w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100";
const BTN = "inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs text-slate-200 hover:bg-slate-700 disabled:opacity-50";
const money = (n: number): string => n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

type Props = {
  lines: POLine[]; branchName: (id: number) => string; orgId: number; shopId: number | null; orgName: string;
  suppliers: { id: number; name: string; phone: string | null }[]; onClose: () => void;
};

export default function PurchaseOrderDialog({ lines: init, branchName, orgId, shopId, orgName, suppliers, onClose }: Props): JSX.Element {
  const { t, lang } = useLang(); const L = (lang === "en" ? "en" : "ar") as "ar" | "en";
  const { readOnly } = useAuth() as unknown as { readOnly?: boolean };
  const [saving, setSaving] = useState(false);
  const [lines, setLines] = useState<POLine[]>(init);
  const [supId, setSupId] = useState<number | "">("");
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [notes, setNotes] = useState(""); const [prices, setPrices] = useState(false);
  const sup = useMemo(() => suppliers.find((s) => s.id === supId) ?? null, [suppliers, supId]);
  const tot = useMemo(() => poTotals(lines), [lines]);
  const head = { supplier: sup?.name ?? "", date, orgName, notes };
  const text = useMemo(() => poText(lines, head, L, prices), [lines, sup, date, notes, prices, L]); // eslint-disable-line react-hooks/exhaustive-deps

  const setQty = (i: number, v: string): void => setLines((p) => { const n = withQty(p[i], v); return n ? p.map((x, k) => (k === i ? n : x)) : p; });
  const drop = (i: number): void => setLines((p) => p.filter((_, k) => k !== i));
  const xlsx = (): void => {
    const ws = XLSX.utils.aoa_to_sheet(poRows(lines, branchName, L)); const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, t("Purchase order", "أمر شراء"));
    XLSX.writeFile(wb, `purchase-order-${date}.xlsx`);
  };
  const copy = async (): Promise<void> => { try { await navigator.clipboard.writeText(text); notify(t("Copied.", "تم النسخ.")); } catch { notify(t("Could not copy.", "تعذّر النسخ.")); } };
  const wa = (): void => { const base = whatsappLink(sup?.phone, "966") ?? "https://wa.me/"; window.open(`${base}${base.includes("?") ? "&" : "?"}text=${encodeURIComponent(text)}`, "_blank", "noopener"); };
  /** حفظ الأمر في «أوامر الشراء» كمسودة (يمكن تعديله وإرساله من هناك). */
  const saveAsOrder = async (): Promise<void> => {
    if (readOnly || saving || !lines.length) return; setSaving(true);
    const r = await createPO(orgId, { branch_id: shopId, date, expected_date: null, party_id: sup?.id ?? null, supplier_name: sup?.name ?? null, items: itemsFromReorder(lines), discount: 0, tax_rate: 15, notes });
    setSaving(false);
    if (!r.ok) { notify(r.error === PO_UNSUPPORTED ? t("Purchase orders are not enabled on the server yet.", "أوامر الشراء غير مفعّلة على الخادم بعد.") : r.error); return; }
    notify(t("Saved as a draft purchase order (Purchases → Purchase Orders).", "تم الحفظ كمسودة أمر شراء (المشتريات ← أوامر الشراء)."));
  };
  const print = (): void => {
    void printReportDoc({
      title: t("Purchase order", "أمر شراء"), subtitle: `${sup?.name ?? ""}${sup ? " — " : ""}${date}`,
      cols: [{ label: t("#", "#") }, { label: t("Code", "الكود") }, { label: t("Item", "الصنف") }, { label: t("Qty", "الكمية"), num: true }, ...(prices ? [{ label: t("Est. cost", "التكلفة"), num: true }, { label: t("Value", "القيمة"), num: true }] : [])],
      rows: lines.map((l, i) => [String(i + 1), l.code, l.name, String(l.qty), ...(prices ? [money(l.cost), money(l.value)] : [])]), note: notes.trim() || null,
    }, { orgId, shopId, orgName, lang: L });
  };

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true" data-testid="po-dialog">
      <div className="w-full max-w-3xl max-h-[92vh] flex flex-col rounded-2xl border border-slate-700 bg-slate-900 p-4 text-slate-100 shadow-2xl space-y-3">
        <div className="flex items-center justify-between"><h3 className="font-bold">{t("Purchase order from reorder suggestions", "أمر شراء من اقتراحات إعادة الطلب")}</h3><button className={BTN} onClick={onClose} aria-label={t("Close", "إغلاق")}><X size={14} /></button></div>
        <div className="grid gap-2 sm:grid-cols-2">
          <div><label className="block text-[11px] font-bold text-slate-400 mb-1">{t("Supplier (optional)", "المورد (اختياري)")}</label>
            <SearchSelect<number> value={supId} onChange={(v) => setSupId(v === "" ? "" : Number(v))} options={suppliers.map((s) => ({ value: s.id, label: s.name }))} emptyLabel={t("— Not specified —", "— غير محدد —")} className={INPUT} testId="po-supplier" /></div>
          <div><label className="block text-[11px] font-bold text-slate-400 mb-1">{t("Date", "التاريخ")}</label><DatePicker value={date} onChange={(e) => e.target.value && setDate(e.target.value)} className={INPUT} /></div>
        </div>
        <div className="overflow-y-auto flex-1 rounded-xl border border-slate-700">
          <table className="w-full text-xs"><thead className="bg-slate-800/70 text-slate-400"><tr><th className="p-2 text-start">{t("Item", "الصنف")}</th><th className="p-2 w-24">{t("Qty", "الكمية")}</th><th className="p-2 text-end">{t("Est. cost", "التكلفة")}</th><th className="p-2 text-end">{t("Value", "القيمة")}</th><th className="p-2 w-8" /></tr></thead>
            <tbody>{lines.map((l, i) => (
              <tr key={`${l.code}-${i}`} className="border-t border-slate-800" data-testid="po-row">
                <td className="p-2"><span className="font-mono text-slate-400" dir="ltr">{l.code}</span> {l.name}<div className="text-[10px] text-slate-400">{l.branches.map((b) => `${branchName(b.branchId)}: ${b.qty}`).join(" · ")}</div></td>
                <td className="p-2"><input type="number" min={0} step="any" defaultValue={l.qty} onBlur={(e) => setQty(i, e.target.value)} className={`${INPUT} text-center`} dir="ltr" data-testid="po-qty" /></td>
                <td className="p-2 text-end tabular-nums" dir="ltr">{money(l.cost)}</td><td className="p-2 text-end tabular-nums font-bold" dir="ltr">{money(l.value)}</td>
                <td className="p-2"><button className="text-red-300" onClick={() => drop(i)} aria-label={t("Remove", "حذف")}><Trash2 size={13} /></button></td>
              </tr>))}
              {lines.length === 0 && <tr><td colSpan={5} className="p-6 text-center text-slate-400">{t("No items.", "لا توجد أصناف.")}</td></tr>}</tbody></table>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-300"><span data-testid="po-totals">{tot.items} {t("items", "صنف")} · {t("Qty", "الكمية")} {tot.qty} · {t("Est. total", "الإجمالي التقديري")} <b className="tabular-nums" dir="ltr">{money(tot.value)}</b></span>
          <label className="flex items-center gap-1.5"><input type="checkbox" className="accent-blue-500" checked={prices} onChange={(e) => setPrices(e.target.checked)} />{t("Include my cost estimates in the text/print", "تضمين تكلفتي التقديرية في النص والطباعة")}</label></div>
        <textarea className={INPUT} rows={2} placeholder={t("Notes for the supplier…", "ملاحظات للمورد…")} value={notes} onChange={(e) => setNotes(e.target.value)} />
        <div className="flex flex-wrap gap-2 justify-end">
          <button className={BTN} onClick={xlsx} disabled={!lines.length} data-testid="po-xlsx"><Download size={13} />Excel</button>
          <button className={BTN} onClick={() => void copy()} disabled={!lines.length} data-testid="po-copy"><Copy size={13} />{t("Copy text", "نسخ النص")}</button>
          <button className={BTN} onClick={wa} disabled={!lines.length} data-testid="po-wa"><MessageCircle size={13} />{t("WhatsApp", "واتساب")}</button>
          {!readOnly && <button className={`${BTN} !border-blue-500/50 !text-blue-100`} onClick={() => void saveAsOrder()} disabled={!lines.length || saving} data-testid="po-save-order"><Save size={13} />{saving ? "…" : t("Save as purchase order", "حفظ كأمر شراء")}</button>}
          <button className={BTN} onClick={print} disabled={!lines.length} data-testid="po-print"><Printer size={13} />{t("Print", "طباعة")}</button>
        </div>
      </div>
    </div>
  );
}
