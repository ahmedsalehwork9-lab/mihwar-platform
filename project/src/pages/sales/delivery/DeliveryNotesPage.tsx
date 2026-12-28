// =============================================================
// DeliveryNotesPage.tsx — مذكرات التسليم: قائمة + بحث ذكي + إنشاء من فاتورة مرحَّلة + طباعة + إلغاء (لا حذف).
// مستند متابعة فقط: لا أثر على المخزون ولا القيود. عربي/إنجليزي، RTL، وضوح في الوضعين.
// =============================================================
import { useCallback, useEffect, useMemo, useState } from "react";
import { Plus, Printer, RefreshCw, Search, Ban, X, Eye } from "lucide-react";
import { useAuth } from "../../../context/AuthContext";
import { useLang } from "../../../context/LanguageContext";
import { useBackClose } from "../../../components/navGuards";
import { notify } from "../../../components/Toaster";
import ActivityButton from "../../activity/ActivityButton";
import DatePicker from "../../../components/ui/DatePicker";
import SearchSelect from "../../../components/ui/SearchSelect";
import { resolveOrgBranches } from "../../inventory/quality/orgScope";
import { browserStore, loadPrintPrefs } from "../../branchSettings/printPrefs";
import { invoiceLabelLong } from "../../branchSettings/docNumbers";
import { fetchPrintOrg } from "../salesInvoiceApi";
import { printHTML } from "../salesInvoicePrint";
import { buildDeliveryNoteHTML } from "../../print/deliveryNote";
import { cancelNote, fetchInvoicesByIds, fetchNotes, fetchShelves, type InvoiceLite } from "./deliveryApi";
import CreateNoteDialog from "./CreateNoteDialog";
import { DELIVERY_OPEN_KEY, DELIVERY_PREFILL_KEY, EMPTY_NOTE_FILTER, filterNotes, noteLabel, soleActiveNote, type DeliveryNote, type NoteFilter, type NoteView } from "./deliveryLogic";

const CARD = "rounded-2xl border border-slate-800 bg-slate-900/60";
const INPUT = "w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100";
const q3 = (n: number): string => (Math.round(n * 1000) / 1000).toLocaleString("en-US", { maximumFractionDigits: 3 });

function CancelDialog({ note, onClose, onDone }: { note: NoteView; onClose: () => void; onDone: (reason: string) => Promise<void> }) {
  const { t } = useLang(); useBackClose(onClose);
  const [reason, setReason] = useState(""); const [busy, setBusy] = useState(false);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true">
      <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-900 p-4 text-slate-100 space-y-3">
        <h3 className="font-bold">{t("Cancel delivery note", "إلغاء مذكرة التسليم")} <span dir="ltr" className="text-slate-400">{noteLabel(note)}</span></h3>
        <p className="text-sm text-slate-300">{t("The note stays in the record as cancelled, and its quantities return to the remaining undelivered balance.", "تبقى المذكرة في السجل ملغاة، وتعود كمياتها إلى المتبقي للتسليم.")}</p>
        <input className={INPUT} value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} placeholder={t("Reason (optional)", "السبب (اختياري)")} autoFocus />
        <div className="flex justify-end gap-2">
          <button type="button" className="rounded-lg bg-slate-800 px-3 py-2 text-sm" onClick={onClose}>{t("Back", "رجوع")}</button>
          <button type="button" disabled={busy} className="rounded-lg bg-red-600 px-3 py-2 text-sm font-bold text-white disabled:opacity-50" data-testid="dn-cancel-confirm" onClick={() => { setBusy(true); void onDone(reason.trim()).finally(() => setBusy(false)); }}>{t("Cancel the note", "إلغاء المذكرة")}</button>
        </div>
      </div>
    </div>
  );
}

function ViewDialog({ note, branch, canPrint, canCancel, onClose, onPrint, onCancel }: { note: NoteView; branch: string | null; canPrint: boolean; canCancel: boolean; onClose: () => void; onPrint: () => void; onCancel: () => void }) {
  const { t } = useLang(); useBackClose(onClose);
  const cancelled = note.status === "cancelled";
  const row = (label: string, v: string | null | undefined): JSX.Element | null => (v ? <div className="min-w-0"><div className="text-[11px] text-slate-400">{label}</div><div className="truncate text-sm font-semibold">{v}</div></div> : null);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true" data-testid="dn-view">
      <div className="w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-2xl border border-slate-700 bg-slate-900 p-4 text-slate-100 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-bold"><span dir="ltr">{noteLabel(note)}</span> <span className={`ms-2 rounded-md px-2 py-0.5 text-[11px] font-bold ${cancelled ? "bg-red-500/20 text-red-300" : "bg-emerald-500/20 text-emerald-300"}`}>{cancelled ? t("Cancelled", "ملغاة") : t("Delivered", "مسلَّمة")}</span></h3>
          <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-slate-400 hover:text-white" aria-label={t("Close", "إغلاق")}><X size={16} /></button>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {row(t("Date", "التاريخ"), note.note_date)}{row(t("Invoice", "الفاتورة"), note.invoiceLabel)}{row(t("Customer", "العميل"), note.customer)}{row(t("Branch", "الفرع"), branch)}
          {row(t("Receiver", "المستلم"), note.receiver_name)}{row(t("Phone", "الجوال"), note.receiver_phone)}{row(t("Driver", "السائق"), note.driver_name)}{row(t("Vehicle", "السيارة"), note.vehicle_no)}
        </div>
        {note.notes && <p className="rounded-lg bg-slate-800/60 p-2 text-sm text-slate-300">{note.notes}</p>}
        {cancelled && <p className="rounded-lg border border-red-500/30 bg-red-500/10 p-2 text-sm text-red-300">{t("Cancelled", "ملغاة")}{note.cancel_reason ? `: ${note.cancel_reason}` : ""}</p>}
        <div className="overflow-x-auto rounded-xl border border-slate-800">
          <table className="w-full text-sm min-w-[520px]">
            <thead className="bg-slate-800/60 text-xs text-slate-400"><tr><th className="p-2 text-start">{t("Code", "الكود")}</th><th className="p-2 text-start">{t("Item", "الصنف")}</th><th className="p-2">{t("Invoiced", "بالفاتورة")}</th><th className="p-2">{t("Before", "سُلِّم سابقًا")}</th><th className="p-2">{t("This note", "هذه المذكرة")}</th></tr></thead>
            <tbody>{note.items.map((x, i) => (
              <tr key={`${x.product_id}-${i}`} className="border-t border-slate-800"><td className="p-2" dir="ltr">{x.code || "—"}</td><td className="p-2">{x.description || "—"}</td>
                <td className="p-2 text-center" dir="ltr">{x.invoiced_qty != null ? q3(Number(x.invoiced_qty)) : "—"}</td><td className="p-2 text-center" dir="ltr">{x.delivered_before != null ? q3(Number(x.delivered_before)) : "—"}</td><td className="p-2 text-center font-bold" dir="ltr">{q3(Number(x.qty) || 0)}</td></tr>))}</tbody>
          </table>
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          {canCancel && <button type="button" onClick={onCancel} className="rounded-lg bg-red-600/90 px-3 py-2 text-sm font-bold text-white" data-testid="dn-view-cancel">{t("Cancel the note", "إلغاء المذكرة")}</button>}
          {canPrint && <button type="button" onClick={onPrint} className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-2 text-sm font-bold text-white" data-testid="dn-reprint"><Printer size={15} />{t("Reprint", "إعادة الطباعة")}</button>}
          <button type="button" onClick={onClose} className="rounded-lg bg-slate-800 px-3 py-2 text-sm">{t("Close", "إغلاق")}</button>
        </div>
      </div>
    </div>
  );
}

export default function DeliveryNotesPage({ onNavigate }: { onNavigate?: (p: string) => void }) {
  const { t, lang } = useLang(); const ui = lang === "en" ? "en" : "ar";
  const auth = useAuth() as unknown as { ownedShopId: number | null; can: (page: string, action: "create" | "delete" | "export") => boolean; readOnly?: boolean };
  const canCreate = auth.can("delivery-notes", "create") && !auth.readOnly; const canCancelAny = auth.can("delivery-notes", "delete") || canCreate; const canPrint = auth.can("delivery-notes", "export");
  const [orgId, setOrgId] = useState(0); const [branches, setBranches] = useState<Map<number, string>>(new Map());
  const [notes, setNotes] = useState<DeliveryNote[]>([]); const [invs, setInvs] = useState<Map<number, InvoiceLite>>(new Map());
  const [busy, setBusy] = useState(true); const [msg, setMsg] = useState<string | null>(null); const [missing, setMissing] = useState(false);
  const [flt, setFlt] = useState<NoteFilter>(EMPTY_NOTE_FILTER);
  const [printAfter, setPrintAfter] = useState<number | null>(null);
  const [creating, setCreating] = useState<{ invoiceId: number | null } | null>(null); const [cancelling, setCancelling] = useState<NoteView | null>(null);
  const [viewing, setViewing] = useState<NoteView | null>(null); const [pendingOpen, setPendingOpen] = useState<number | null>(null);

  const invLabel = useCallback((i: InvoiceLite): string => invoiceLabelLong(Number(i.invoice_no), Number(i.invoice_year) || Number(String(i.date).slice(0, 4)), loadPrintPrefs(browserStore(), i.branch_id ?? null).invPrefix), []);

  const load = useCallback(async () => {
    setBusy(true); setMsg(null);
    const sc = await resolveOrgBranches(auth.ownedShopId);
    if (sc.error || !sc.orgId) { setBusy(false); setNotes([]); setMsg(t("Pick an active branch of your company first.", "اختر أولًا فرعًا نشطًا من منشأتك.")); return; }
    setOrgId(sc.orgId); setBranches(new Map(sc.branches.map((b) => [b.id, b.name])));
    const r = await fetchNotes(sc.orgId);
    if (!r.ok) { setNotes([]); setMissing(!!r.missing); setMsg(r.missing ? null : r.error); setBusy(false); return; }
    setMissing(false); setNotes(r.data);
    const ids = [...new Set(r.data.map((n) => n.invoice_id))];
    const iv = await fetchInvoicesByIds(sc.orgId, ids); setInvs(new Map((iv.ok ? iv.data : []).map((x) => [x.id, x] as const)));
    setBusy(false);
  }, [auth.ownedShopId, t]);
  useEffect(() => { void load(); }, [load]);

  // قفزة من قائمة الفواتير: افتح نافذة الإنشاء بفاتورة محددة
  useEffect(() => {
    if (!orgId || !canCreate) return;
    try { const v = sessionStorage.getItem(DELIVERY_PREFILL_KEY); if (v) { sessionStorage.removeItem(DELIVERY_PREFILL_KEY); const id = Number(v); if (Number.isInteger(id) && id > 0) setCreating({ invoiceId: id }); } } catch { /* لا تخزين */ }
  }, [orgId, canCreate]);

  // قفزة من سجل الفواتير: صفِّ على الفاتورة، وإن كانت لها مذكرة فعّالة واحدة فافتح معاينتها
  useEffect(() => {
    try { const v = sessionStorage.getItem(DELIVERY_OPEN_KEY); if (v) { sessionStorage.removeItem(DELIVERY_OPEN_KEY); const id = Number(v); if (Number.isInteger(id) && id > 0) setPendingOpen(id); } } catch { /* لا تخزين */ }
  }, []);
  const views = useMemo<NoteView[]>(() => notes.map((n) => { const i = invs.get(n.invoice_id); return { ...n, invoiceLabel: i ? invLabel(i) : `#${n.invoice_id}`, customer: i?.customer_name || t("Cash customer", "عميل نقدي") }; }), [notes, invs, invLabel, t]);
  const shown = useMemo(() => filterNotes(views, flt), [views, flt]);
  useEffect(() => {
    if (pendingOpen == null || busy) return;
    setFlt((f) => ({ ...f, invoiceId: pendingOpen }));
    const one = soleActiveNote(views, pendingOpen); if (one) setViewing(one);
    setPendingOpen(null);
  }, [pendingOpen, busy, views]);
  const filterInvLabel = flt.invoiceId != null ? (views.find((v) => v.invoice_id === flt.invoiceId)?.invoiceLabel ?? `#${flt.invoiceId}`) : null;

  const print = async (n: NoteView): Promise<void> => {
    const [org, shelves] = await Promise.all([fetchPrintOrg(orgId, n.branch_id), fetchShelves(n.items.map((x) => Number(x.product_id)))]); const i = invs.get(n.invoice_id);
    printHTML(buildDeliveryNoteHTML({
      number: noteLabel(n), date: n.note_date, invoiceNo: n.invoiceLabel, invoiceDate: i?.date ?? null, customer: n.customer, branchLabel: branches.get(n.branch_id) ?? null,
      receiver: n.receiver_name, receiverPhone: n.receiver_phone, driver: n.driver_name, vehicle: n.vehicle_no, notes: n.notes, cancelled: n.status === "cancelled", branchId: n.branch_id,
      items: n.items.map((x) => ({ code: x.code, description: x.description, unit: x.unit, qty: Number(x.qty) || 0, invoiced: x.invoiced_qty ?? null, before: x.delivered_before ?? null, shelf: shelves.get(Number(x.product_id)) ?? null })),
    }, org, ui));
  };
  useEffect(() => { if (printAfter == null) return; const v = views.find((x) => x.id === printAfter); if (v) { setPrintAfter(null); void print(v); } }, [printAfter, views]); // eslint-disable-line react-hooks/exhaustive-deps
  const statusOpts = [{ value: "all", label: t("All statuses", "كل الحالات") }, { value: "delivered", label: t("Delivered", "مسلَّمة") }, { value: "cancelled", label: t("Cancelled", "ملغاة") }];
  const canCancel = (n: NoteView): boolean => n.status === "delivered" && canCancelAny && !auth.readOnly;

  return (
    <div className="space-y-4 p-4 lg:p-6 text-slate-100" data-testid="delivery-notes-page">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h1 className="text-xl font-bold">{t("Delivery notes", "مذكرات التسليم")}</h1>
          <p className="text-xs text-slate-400">{t("Proof of delivery against posted sales invoices. No effect on stock or accounting.", "إثبات تسليم البضاعة لفواتير مبيعات مرحَّلة. لا أثر على المخزون ولا المحاسبة.")}</p></div>
        <div className="flex gap-2">
          <button type="button" onClick={() => void load()} className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800 px-3 py-2 text-sm hover:bg-slate-700"><RefreshCw size={15} className={busy ? "animate-spin" : ""} />{t("Refresh", "تحديث")}</button>
          {canCreate && !missing && <button type="button" onClick={() => setCreating({ invoiceId: null })} className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-2 text-sm font-bold text-white" data-testid="dn-new"><Plus size={15} />{t("New delivery note", "مذكرة تسليم جديدة")}</button>}
          {onNavigate && <button type="button" onClick={() => onNavigate("sales-invoice")} className="rounded-lg bg-slate-800 px-3 py-2 text-sm hover:bg-slate-700">{t("Sales invoices", "فواتير المبيعات")}</button>}
        </div>
      </div>

      {missing && <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-200" data-testid="dn-missing">{t("Delivery notes are not enabled yet: the database upgrade has not been applied.", "مذكرات التسليم غير مفعّلة بعد: لم تُطبَّق ترقية قاعدة البيانات.")}</div>}
      {msg && <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300" role="alert">{msg}</div>}

      <div className={`${CARD} p-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4`}>
        <div className="relative lg:col-span-2"><Search size={15} className="pointer-events-none absolute top-1/2 -translate-y-1/2 start-3 text-slate-500" />
          <input className={`${INPUT} ps-9`} value={flt.q} onChange={(e) => setFlt({ ...flt, q: e.target.value })} placeholder={t("Search: note, invoice, customer, receiver, item…", "بحث: المذكرة، الفاتورة، العميل، المستلم، الصنف…")} data-testid="dn-search" /></div>
        <SearchSelect<string> value={flt.status} onChange={(v) => setFlt({ ...flt, status: (v === "" ? "all" : v) as NoteFilter["status"] })} options={statusOpts} className={INPUT} />
        <div className="flex items-center gap-2"><DatePicker className={INPUT} value={flt.from} onChange={(e) => setFlt({ ...flt, from: e.target.value })} aria-label={t("From", "من")} /><span className="text-slate-500">–</span><DatePicker className={INPUT} value={flt.to} onChange={(e) => setFlt({ ...flt, to: e.target.value })} aria-label={t("To", "إلى")} />
          {(flt.q || flt.from || flt.to || flt.status !== "all" || flt.invoiceId != null) && <button type="button" onClick={() => setFlt(EMPTY_NOTE_FILTER)} className="rounded-lg p-1.5 text-slate-400 hover:text-white" aria-label={t("Clear filters", "مسح التصفية")}><X size={16} /></button>}</div>
      </div>

      {filterInvLabel && <div className="flex items-center justify-between gap-2 rounded-xl border border-sky-500/30 bg-sky-500/10 px-3 py-2 text-sm text-sky-200" data-testid="dn-inv-filter"><span>{t("Showing the notes of invoice", "مذكرات الفاتورة")} <b dir="ltr">{filterInvLabel}</b></span><button type="button" onClick={() => setFlt({ ...flt, invoiceId: null })} className="rounded-lg bg-slate-800 px-2.5 py-1 text-xs text-slate-200 hover:bg-slate-700">{t("Show all notes", "عرض كل المذكرات")}</button></div>}

      <div className={`${CARD} overflow-x-auto`}>
        <table className="w-full min-w-[820px] text-sm" data-testid="dn-table">
          <thead className="bg-slate-800/60 text-xs text-slate-400"><tr>
            <th className="p-2 text-start">{t("Note", "المذكرة")}</th><th className="p-2 text-start">{t("Date", "التاريخ")}</th><th className="p-2 text-start">{t("Invoice", "الفاتورة")}</th><th className="p-2 text-start">{t("Customer", "العميل")}</th>
            <th className="p-2 text-start">{t("Receiver", "المستلم")}</th><th className="p-2">{t("Items", "البنود")}</th><th className="p-2">{t("Qty", "الكمية")}</th><th className="p-2">{t("Status", "الحالة")}</th><th className="p-2" /></tr></thead>
          <tbody>
            {busy && <tr><td colSpan={9} className="p-6 text-center text-slate-500">{t("Loading…", "جارٍ التحميل…")}</td></tr>}
            {!busy && !shown.length && !missing && <tr><td colSpan={9} className="p-6 text-center text-slate-500">{notes.length ? t("No notes match the filters.", "لا مذكرات مطابقة للتصفية.") : t("No delivery notes yet.", "لا مذكرات تسليم بعد.")}</td></tr>}
            {shown.map((n) => (
              <tr key={n.id} className="border-t border-slate-800 cursor-pointer hover:bg-white/5" data-testid="dn-row" onClick={() => setViewing(n)}>
                <td className="p-2 font-semibold" dir="ltr">{noteLabel(n)}</td><td className="p-2" dir="ltr">{n.note_date}</td><td className="p-2" dir="ltr">{n.invoiceLabel}</td><td className="p-2">{n.customer}</td>
                <td className="p-2">{n.receiver_name || "—"}</td><td className="p-2 text-center">{n.items_count}</td><td className="p-2 text-center" dir="ltr">{q3(n.total_qty)}</td>
                <td className="p-2 text-center"><span className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${n.status === "delivered" ? "bg-emerald-500/20 text-emerald-300" : "bg-red-500/20 text-red-300"}`} title={n.cancel_reason ?? undefined}>{n.status === "delivered" ? t("Delivered", "مسلَّمة") : t("Cancelled", "ملغاة")}</span></td>
                <td className="p-2 whitespace-nowrap text-end" onClick={(e) => e.stopPropagation()}>
                  <button type="button" onClick={() => setViewing(n)} className="rounded-lg p-1.5 text-sky-400 hover:bg-white/5" aria-label={t("Open", "فتح")} title={t("Open", "فتح")} data-testid="dn-open"><Eye size={16} /></button>
                  {canPrint && <button type="button" onClick={() => void print(n)} className="rounded-lg p-1.5 text-blue-400 hover:bg-white/5" aria-label={t("Print", "طباعة")} title={t("Print", "طباعة")}><Printer size={16} /></button>}
                  {orgId > 0 && <ActivityButton compact orgId={orgId} docType="delivery_note" docId={n.id} title={noteLabel(n)} className="rounded-lg p-1.5 text-slate-300 hover:bg-white/5" />}
                  {canCancel(n) && <button type="button" onClick={() => setCancelling(n)} className="rounded-lg p-1.5 text-red-400 hover:bg-white/5" aria-label={t("Cancel note", "إلغاء المذكرة")} title={t("Cancel note", "إلغاء المذكرة")} data-testid="dn-cancel"><Ban size={16} /></button>}
                </td></tr>))}
          </tbody>
        </table>
      </div>

      {creating && orgId > 0 && <CreateNoteDialog orgId={orgId} initialInvoiceId={creating.invoiceId} invLabel={invLabel} onClose={() => setCreating(null)}
        onSaved={(r, doPrint) => { setCreating(null); notify.success?.(t(`Delivery note DN-${r.note_year}-${String(r.note_no).padStart(4, "0")} saved`, `تم حفظ مذكرة التسليم DN-${r.note_year}-${String(r.note_no).padStart(4, "0")}`)); void load().then(() => { if (doPrint) setPrintAfter(r.id); }); }} />}
      {viewing && <ViewDialog note={viewing} branch={branches.get(viewing.branch_id) ?? null} canPrint={canPrint} canCancel={canCancel(viewing)} onClose={() => setViewing(null)} onPrint={() => void print(viewing)} onCancel={() => { const n = viewing; setViewing(null); setCancelling(n); }} />}
      {cancelling && <CancelDialog note={cancelling} onClose={() => setCancelling(null)} onDone={async (reason) => {
        const r = await cancelNote(orgId, cancelling.id, reason);
        if (r.ok) { setCancelling(null); notify.success?.(t("Delivery note cancelled", "تم إلغاء مذكرة التسليم")); await load(); } else notify.error?.(r.error);
      }} />}
    </div>
  );
}
