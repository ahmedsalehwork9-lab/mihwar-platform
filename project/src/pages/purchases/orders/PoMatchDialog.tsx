// =============================================================
// PoMatchDialog.tsx — استلام البضاعة ومطابقة أمر الشراء ↔ الاستلام ↔ فاتورة المورد.
// الاستلام وثيقة فقط (لا يغيّر المخزون ولا الأرصدة). RTL/LTR، بحث، Excel وطباعة.
// =============================================================
import { useCallback, useEffect, useMemo, useState } from "react";
import { Download, PackageCheck, Printer, Search, X } from "lucide-react";
import { useLang } from "../../../context/LanguageContext";
import { notify } from "../../../components/Toaster";
import DatePicker from "../../../components/ui/DatePicker";
import { smartMatch } from "../../lib/smartSearch";
import { exportXlsx, printTable, type TableSpec } from "../../accounting/journal/exportKit";
import { GRN_UNSUPPORTED, cancelReceipt, createReceipt, fetchInvoiceItems, fetchReceipts } from "./grnApi";
import { FLAG_TXT, STATUS_TXT, buildMatch, grnNumber, matchStatus, parseReceiptInput, parseTol, remainingByLine, tolKey, type Grn, type InvItem } from "./matchLogic";
import { poNumber, type PurchaseOrder } from "./poLogic";

const INPUT = "w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-sm text-slate-100";
const BTN = "inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-bold text-slate-200 hover:bg-slate-700 disabled:opacity-40";
const today = (): string => new Date().toISOString().slice(0, 10);
const qf = (n: number): string => (Math.round(n * 1000) / 1000).toLocaleString("en-US", { maximumFractionDigits: 3 });
const mf = (n: number): string => (Math.round(n * 100) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export type PoMatchProps = { po: PurchaseOrder; orgId: number; orgName: string; canReceive: boolean; canCancel: boolean; onClose: () => void; onChanged: () => void };

export default function PoMatchDialog({ po, orgId, orgName, canReceive, canCancel, onClose, onChanged }: PoMatchProps): JSX.Element {
  const { t, isRTL } = useLang(); const dir = isRTL ? "rtl" : "ltr";
  const [grns, setGrns] = useState<Grn[]>([]); const [inv, setInv] = useState<InvItem[] | null>(null); const [invErr, setInvErr] = useState(false);
  const [loading, setLoading] = useState(true); const [unsupported, setUnsupported] = useState(false);
  const [raw, setRaw] = useState<Record<number, string>>({}); const [date, setDate] = useState(today()); const [notes, setNotes] = useState(""); const [busy, setBusy] = useState(false);
  const [tolTxt, setTolTxt] = useState<string>(() => { try { return String(parseTol(window.localStorage.getItem(tolKey(orgId)))); } catch { return String(parseTol(null)); } });
  const tol = parseTol(tolTxt);
  const changeTol = (v: string): void => { setTolTxt(v); try { window.localStorage.setItem(tolKey(orgId), String(parseTol(v))); } catch { /* ممتلئ */ } };
  const [q, setQ] = useState(""); const [cancelId, setCancelId] = useState<number | null>(null); const [reason, setReason] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    const r = await fetchReceipts(orgId, [po.id]);
    if (r.ok) { setGrns(r.data); setUnsupported(false); } else if (r.error === GRN_UNSUPPORTED) setUnsupported(true); else notify(r.error);
    if (po.purchase_invoice_id != null) { const v = await fetchInvoiceItems(po.purchase_invoice_id); if (v.ok) { setInv(v.data); setInvErr(false); } else { setInv(null); setInvErr(true); } } else { setInv(null); setInvErr(false); }
    setLoading(false);
  }, [orgId, po.id, po.purchase_invoice_id]);
  useEffect(() => { void load(); }, [load]);

  const rows = useMemo(() => buildMatch(po.items, grns, inv, tol), [po.items, grns, inv, tol]);
  const status = useMemo(() => matchStatus(rows, inv != null), [rows, inv]);
  const remaining = useMemo(() => remainingByLine(po.items, grns), [po.items, grns]);
  const shown = useMemo(() => rows.filter((r) => !q.trim() || smartMatch(q.trim().toLowerCase(), r.code, r.name)), [rows, q]);
  const st = STATUS_TXT[status]; const hasInv = inv != null;
  const flagTxt = (f: keyof typeof FLAG_TXT): string => t(FLAG_TXT[f].en, FLAG_TXT[f].ar);

  const receiveAll = (): void => setRaw(Object.fromEntries(remaining.map((r, i) => [i, r > 0 ? String(r) : ""])));
  const save = async (): Promise<void> => {
    if (busy) return; const p = parseReceiptInput(raw, remaining);
    if (p.error === "empty") { notify(t("Enter at least one received quantity.", "أدخل كمية مستلَمة لصنف واحد على الأقل.")); return; }
    if (p.error) { notify(p.error === "exceeds" ? t("A received quantity is more than what is left on the order.", "كمية مستلَمة أكبر من المتبقي على الأمر.") : t("A quantity is invalid.", "كمية غير صالحة.")); return; }
    setBusy(true); const r = await createReceipt(orgId, po.id, date, p.lines, notes); setBusy(false);
    if (!r.ok) { notify(r.error === GRN_UNSUPPORTED ? t("Goods receipts are not enabled on the server yet. Ask the platform owner.", "الاستلام غير مفعّل على الخادم بعد. اطلب من صاحب المنصة.") : r.error); return; }
    notify(t(`Receipt ${grnNumber({ grn_year: r.data.grn_year, grn_no: r.data.grn_no })} recorded.`, `سُجّل الاستلام ${grnNumber({ grn_year: r.data.grn_year, grn_no: r.data.grn_no })}.`));
    setRaw({}); setNotes(""); await load(); onChanged();
  };
  const doCancel = async (): Promise<void> => {
    if (cancelId == null || busy) return; if (!reason.trim()) { notify(t("Write the cancellation reason.", "اكتب سبب الإلغاء.")); return; }
    setBusy(true); const r = await cancelReceipt(orgId, cancelId, reason); setBusy(false);
    if (!r.ok) { notify(r.error); return; } notify(t("Receipt cancelled.", "أُلغي الاستلام.")); setCancelId(null); setReason(""); await load(); onChanged();
  };

  const spec = (): TableSpec => ({ title: `${t("Receiving & matching", "الاستلام والمطابقة")} ${poNumber(po)}`, subtitle: `${po.supplier_name ?? ""} — ${t(st.en, st.ar)}`,
    cols: [{ label: t("Code", "الكود") }, { label: t("Item", "الصنف") }, { label: t("Ordered", "المطلوب"), num: true }, { label: t("Received", "المستلَم"), num: true }, { label: t("Invoiced", "المفوتَر"), num: true }, { label: t("PO cost", "تكلفة الأمر"), num: true }, { label: t("Invoice cost", "تكلفة الفاتورة"), num: true }, { label: t("Notes", "ملاحظات") }],
    rows: rows.map((r) => [r.code, r.name, r.ordered, r.received, r.invoiced ?? "", r.poCost, r.invCost ?? "", r.flags.map(flagTxt).join("، ")]) });
  const doPrint = (): void => { if (!printTable(spec(), { orgName, taxNumber: null, logoUrl: null, address: null, dir, lang: isRTL ? "ar" : "en" })) notify(t("Allow pop-ups to print", "اسمح بالنوافذ المنبثقة للطباعة")); };

  const th = "p-2 text-xs font-bold text-slate-400 bg-slate-950 border-b border-slate-700 whitespace-nowrap";
  const td = "p-2 text-xs border-b border-slate-800";
  return (
    <div className="fixed inset-0 z-[85] flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true" dir={dir} data-testid="match-dialog">
      <div className="w-full max-w-6xl max-h-[92vh] overflow-y-auto rounded-2xl border border-slate-700 bg-slate-900 p-4 text-slate-100 shadow-2xl space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div><h2 className="font-bold flex items-center gap-2"><PackageCheck size={16} /> {t("Receiving & matching", "الاستلام والمطابقة")} — <span dir="ltr">{poNumber(po)}</span></h2>
            <p className="text-xs text-slate-400">{po.supplier_name || "—"} · {t("Receipts are documents only; stock and accounts post with the purchase invoice.", "الاستلام وثيقة فقط؛ المخزون والمحاسبة يُرحَّلان بفاتورة المشتريات.")}</p></div>
          <div className="flex items-center gap-2"><span className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${st.tone}`} data-testid="match-status">{t(st.en, st.ar)}</span>
            <button type="button" className={BTN} onClick={() => exportXlsx(`match_${poNumber(po)}.xlsx`, spec(), isRTL)} aria-label="Excel"><Download size={13} /></button>
            <button type="button" className={BTN} onClick={doPrint} aria-label={t("Print", "طباعة")}><Printer size={13} /></button>
            <button type="button" className={BTN} onClick={onClose} aria-label={t("Close", "إغلاق")} data-testid="match-close"><X size={14} /></button></div>
        </div>
        {unsupported && <div role="alert" className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-100" data-testid="match-unsupported">{t("Goods receipts are not enabled on the server yet. Ask the platform owner to apply the update.", "استلام البضاعة غير مفعّل على الخادم بعد. اطلب من صاحب المنصة تطبيق التحديث.")}</div>}
        {!hasInv && !loading && <div className="rounded-xl border border-slate-700 bg-slate-950/60 p-2.5 text-xs text-slate-300" data-testid="match-no-invoice">{invErr ? t("Could not read the linked invoice.", "تعذّرت قراءة الفاتورة المرتبطة.") : t("No purchase invoice is linked to this order yet. Matching against the invoice starts once the invoice is created from the order.", "لا توجد فاتورة مشتريات مرتبطة بهذا الأمر بعد. تبدأ المطابقة مع الفاتورة عند إنشائها من الأمر.")}</div>}
        <div className="relative max-w-sm"><Search size={14} className="absolute top-3 start-3 text-slate-500" /><input className={`${INPUT} ps-9`} value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Search item or code…", "ابحث بالصنف أو الكود…")} data-testid="match-q" /></div>
        <label className="flex items-center gap-2 text-xs text-slate-300">{t("Price variance tolerance %", "سماح فرق السعر %")}
          <input type="number" min={0} max={50} step={0.5} value={tolTxt} onChange={(e) => changeTol(e.target.value)} className={`${INPUT} !w-20`} dir="ltr" data-testid="match-tol" />
          <span className="text-[11px] text-slate-500">{t("Saved on this device for this company.", "يُحفظ على هذا الجهاز لهذه الشركة.")}</span></label>
        {loading ? <p className="text-sm text-slate-400">{t("Loading…", "جارٍ التحميل…")}</p> : (
          <div className="overflow-x-auto rounded-xl border border-slate-800"><table className="w-full border-collapse" style={{ minWidth: 860 }} data-testid="match-table">
            <thead><tr><th className={`${th} text-start`}>{t("Item", "الصنف")}</th><th className={`${th} text-end`}>{t("Ordered", "المطلوب")}</th><th className={`${th} text-end`}>{t("Received", "المستلَم")}</th><th className={`${th} text-end`}>{t("Left", "المتبقي")}</th>
              {canReceive && !unsupported && <th className={`${th} text-end`} style={{ width: 120 }}>{t("Receive now", "استلام الآن")}</th>}
              <th className={`${th} text-end`}>{t("Invoiced", "المفوتَر")}</th><th className={`${th} text-end`}>{t("PO cost", "تكلفة الأمر")}</th><th className={`${th} text-end`}>{t("Invoice cost", "تكلفة الفاتورة")}</th><th className={`${th} text-start`}>{t("Notes", "ملاحظات")}</th></tr></thead>
            <tbody>{shown.map((r, k) => (
              <tr key={`${r.line ?? "x"}-${k}`} className="hover:bg-white/[0.03]" data-testid="match-row">
                <td className={`${td} text-slate-100`}>{r.name}{r.code ? <span className="ms-2 font-mono text-slate-500" dir="ltr">{r.code}</span> : null}</td>
                <td className={`${td} text-end font-mono`} dir="ltr">{qf(r.ordered)}</td><td className={`${td} text-end font-mono text-emerald-300`} dir="ltr">{qf(r.received)}</td><td className={`${td} text-end font-mono`} dir="ltr">{qf(r.remaining)}</td>
                {canReceive && !unsupported && <td className={td}>{r.line != null && r.remaining > 0 ? <input value={raw[r.line] ?? ""} inputMode="decimal" dir="ltr" onChange={(e) => setRaw((x) => ({ ...x, [r.line as number]: e.target.value }))} aria-label={`${t("Receive", "استلام")} ${r.name}`} data-testid="match-input" className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-end font-mono text-sm text-white" /> : <span className="text-slate-600">—</span>}</td>}
                <td className={`${td} text-end font-mono`} dir="ltr">{r.invoiced == null ? "—" : qf(r.invoiced)}</td><td className={`${td} text-end font-mono`} dir="ltr">{mf(r.poCost)}</td>
                <td className={`${td} text-end font-mono ${r.flags.includes("price_var") ? "text-red-300" : ""}`} dir="ltr">{r.invCost == null ? "—" : `${mf(r.invCost)}${r.priceVarPct != null && r.priceVarPct !== 0 ? ` (${r.priceVarPct > 0 ? "+" : ""}${r.priceVarPct}%)` : ""}`}</td>
                <td className={td}><div className="flex flex-wrap gap-1">{r.flags.map((f) => <span key={f} className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${f === "short_received" ? "border-amber-500/40 text-amber-300" : "border-red-500/40 text-red-300"}`} data-testid="match-flag">{flagTxt(f)}</span>)}</div></td></tr>))}</tbody></table></div>)}
        {canReceive && !unsupported && !loading && (
          <div className="grid gap-2 sm:grid-cols-4 items-end rounded-xl border border-slate-800 p-3">
            <div><label className="text-[10px] font-bold text-slate-500 block mb-1">{t("Receipt date", "تاريخ الاستلام")}</label><DatePicker value={date} onChange={(e) => e.target.value && setDate(e.target.value)} className={INPUT} /></div>
            <div className="sm:col-span-2"><label className="text-[10px] font-bold text-slate-500 block mb-1">{t("Notes", "ملاحظات")}</label><input className={INPUT} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={t("Delivery note no., driver…", "رقم إشعار التسليم، السائق…")} /></div>
            <div className="flex gap-2"><button type="button" className={BTN} onClick={receiveAll} data-testid="match-all">{t("Fill remaining", "تعبئة المتبقي")}</button>
              <button type="button" disabled={busy} onClick={() => void save()} className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-40 px-4 py-2 text-xs font-black text-white" data-testid="match-save">{t("Record receipt", "تسجيل الاستلام")}</button></div>
          </div>)}
        {grns.length > 0 && (
          <div className="rounded-xl border border-slate-800" data-testid="match-grns"><div className="p-2.5 text-xs font-bold text-slate-300">{t("Receipts", "سجل الاستلام")}</div>
            {grns.map((g) => (
              <div key={g.id} className="flex flex-wrap items-center gap-3 border-t border-slate-800 p-2.5 text-xs" data-testid="match-grn">
                <b className="font-mono" dir="ltr">{grnNumber(g)}</b><span className="font-mono text-slate-400" dir="ltr">{g.date}</span>
                <span className="text-slate-300">{g.items.map((i) => `${po.items[i.line]?.name ?? `#${i.line + 1}`} × ${qf(i.qty)}`).join(" · ")}</span>
                {g.notes && <span className="text-slate-500">{g.notes}</span>}
                {g.status === "cancelled" ? <span className="ms-auto rounded-full border border-slate-500/40 px-2 py-0.5 text-[10px] text-slate-400">{t("Cancelled", "ملغى")}{g.cancel_reason ? ` — ${g.cancel_reason}` : ""}</span>
                  : canCancel && (cancelId === g.id
                    ? <span className="ms-auto flex items-center gap-1.5"><input className={`${INPUT} !w-56 !py-1`} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t("Cancellation reason", "سبب الإلغاء")} data-testid="match-cancel-reason" /><button type="button" className={BTN} disabled={busy} onClick={() => void doCancel()} data-testid="match-cancel-ok">{t("Confirm", "تأكيد")}</button><button type="button" className={BTN} onClick={() => { setCancelId(null); setReason(""); }}>{t("Back", "رجوع")}</button></span>
                    : <button type="button" className={`${BTN} ms-auto text-red-300`} onClick={() => { setCancelId(g.id); setReason(""); }} data-testid="match-cancel">{t("Cancel receipt", "إلغاء الاستلام")}</button>)}
              </div>))}
          </div>)}
      </div>
    </div>
  );
}
