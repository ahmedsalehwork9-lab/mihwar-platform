// =============================================================
// CreateNoteDialog.tsx — إنشاء مذكرة تسليم من فاتورة مرحَّلة: بحث ذكي عن الفاتورة، كميات مبدئية = المتبقي، تسليم جزئي مسموح.
// الكتابة عبر RPC فقط (gl_delivery_note_create) والخادم يعيد التحقق من الكميات والصلاحية.
// =============================================================
import { useEffect, useMemo, useRef, useState } from "react";
import { Search, X, Save, Printer } from "lucide-react";
import { useLang } from "../../../context/LanguageContext";
import { useBackClose } from "../../../components/navGuards";
import DatePicker from "../../../components/ui/DatePicker";
import { createNote, fetchInvoicesByIds, fetchNotesForInvoices, searchPostedInvoices, type InvoiceLite } from "./deliveryApi";
import { checkDraft, deliveryState, prefillDraft, remainingLines, STATE_LABEL, type DraftLine, type RemLine } from "./deliveryLogic";

const INPUT = "w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100 outline-none focus:border-blue-500";
const q3 = (n: number): string => (Math.round(n * 1000) / 1000).toLocaleString("en-US", { maximumFractionDigits: 3 });
const today = (): string => new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10);

type Props = {
  orgId: number; initialInvoiceId: number | null; invLabel: (i: InvoiceLite) => string;
  onClose: () => void; onSaved: (r: { id: number; note_no: number; note_year: number }, print: boolean) => void;
};

export default function CreateNoteDialog({ orgId, initialInvoiceId, invLabel, onClose, onSaved }: Props) {
  const { t } = useLang();
  useBackClose(onClose);
  const [q, setQ] = useState(""); const [results, setResults] = useState<InvoiceLite[]>([]); const [busy, setBusy] = useState(false);
  const [stateOf, setStateOf] = useState<Map<number, ReturnType<typeof deliveryState>>>(new Map());
  const [inv, setInv] = useState<InvoiceLite | null>(null); const [rem, setRem] = useState<RemLine[]>([]); const [draft, setDraft] = useState<DraftLine[]>([]);
  const [date, setDate] = useState(today()); const [receiver, setReceiver] = useState(""); const [phone, setPhone] = useState(""); const [driver, setDriver] = useState(""); const [vehicle, setVehicle] = useState(""); const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false); const [err, setErr] = useState<string | null>(null); const seq = useRef(0);

  const choose = async (i: InvoiceLite): Promise<void> => {
    setErr(null); setInv(i);
    const n = await fetchNotesForInvoices(orgId, [i.id]);
    const notesRows = n.ok ? n.data : [];
    if (!n.ok && !n.missing) setErr(n.error);
    const r = remainingLines(i.items, notesRows); setRem(r); setDraft(prefillDraft(r)); if (!receiver) setReceiver(i.customer_name ?? "");
  };
  // تحميل الفاتورة المسبقة (من قائمة الفواتير)
  useEffect(() => {
    if (initialInvoiceId == null) return;
    void fetchInvoicesByIds(orgId, [initialInvoiceId]).then((r) => { if (r.ok && r.data[0]) void choose(r.data[0]); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orgId, initialInvoiceId]);
  // بحث الفواتير (بدون اختيار فاتورة)
  useEffect(() => {
    if (inv) return; const my = ++seq.current; setBusy(true);
    const h = window.setTimeout(() => {
      void searchPostedInvoices(orgId, q).then(async (r) => {
        if (my !== seq.current) return;
        if (!r.ok) { setErr(r.error); setResults([]); setBusy(false); return; }
        setErr(null); setResults(r.data);
        const n = await fetchNotesForInvoices(orgId, r.data.map((x) => x.id));
        if (my !== seq.current) return;
        const m = new Map<number, ReturnType<typeof deliveryState>>();
        for (const x of r.data) m.set(x.id, deliveryState(remainingLines(x.items, n.ok ? n.data.filter((d) => d.invoice_id === x.id) : [])));
        setStateOf(m); setBusy(false);
      });
    }, 280);
    return () => window.clearTimeout(h);
  }, [q, inv, orgId]);

  const chk = useMemo(() => checkDraft(draft), [draft]);
  const setQty = (pid: number, v: string): void => setDraft((cur) => cur.map((d) => (d.productId === pid ? { ...d, qty: v } : d)));
  const save = async (print: boolean): Promise<void> => {
    if (!inv || !chk.ok || saving) return; setSaving(true); setErr(null);
    const r = await createNote({ orgId, invoiceId: inv.id, date, items: chk.payload, receiver, phone, driver, vehicle, notes });
    setSaving(false);
    if (!r.ok) { setErr(r.missing ? t("Delivery notes are not enabled yet (database upgrade pending).", "مذكرات التسليم غير مفعّلة بعد (بانتظار ترقية قاعدة البيانات).") : r.error); return; }
    onSaved(r.data, print);
  };
  const label = "block text-xs text-slate-400 mb-1";

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/60 p-3 sm:p-6" role="dialog" aria-modal="true" data-testid="dn-dialog">
      <div className="w-full max-w-4xl rounded-2xl border border-slate-700 bg-slate-900 text-slate-100 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
          <h3 className="font-bold">{t("New delivery note", "مذكرة تسليم جديدة")}{inv ? <span className="ms-2 text-slate-400 font-normal" dir="ltr">{invLabel(inv)}</span> : null}</h3>
          <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-slate-400 hover:text-white" aria-label={t("Close", "إغلاق")}><X size={18} /></button>
        </div>
        <div className="space-y-4 p-4">
          {!inv && (
            <div>
              <label className={label}>{t("Posted sales invoice", "فاتورة مبيعات مرحَّلة")}</label>
              <div className="relative"><Search size={15} className="pointer-events-none absolute top-1/2 -translate-y-1/2 start-3 text-slate-500" />
                <input autoFocus className={`${INPUT} ps-9`} value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Invoice number or customer name…", "رقم الفاتورة أو اسم العميل…")} data-testid="dn-inv-search" /></div>
              <div className="mt-2 max-h-72 overflow-y-auto rounded-xl border border-slate-800 divide-y divide-slate-800">
                {busy && <div className="p-4 text-center text-xs text-slate-500">{t("Loading…", "جارٍ التحميل…")}</div>}
                {!busy && !results.length && <div className="p-4 text-center text-xs text-slate-500">{t("No posted invoices match.", "لا فواتير مرحَّلة مطابقة.")}</div>}
                {results.map((r) => { const st = STATE_LABEL[stateOf.get(r.id) ?? "none"]; return (
                  <button key={r.id} type="button" onClick={() => void choose(r)} className="flex w-full items-center justify-between gap-3 px-3 py-2 text-start hover:bg-white/5" data-testid="dn-inv-row">
                    <span className="min-w-0"><b dir="ltr">{invLabel(r)}</b> <span className="text-slate-400" dir="ltr">· {r.date}</span><div className="truncate text-sm">{r.customer_name || t("Cash customer", "عميل نقدي")}</div></span>
                    <span className={`shrink-0 rounded-md px-2 py-0.5 text-[11px] font-bold ${st.tone}`}>{t(st.en, st.ar)}</span>
                  </button>); })}
              </div>
            </div>
          )}
          {inv && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm"><div><span className="text-slate-400">{t("Customer", "العميل")}: </span><b>{inv.customer_name || t("Cash customer", "عميل نقدي")}</b></div>
                <button type="button" className="text-xs text-blue-400" onClick={() => { setInv(null); setRem([]); setDraft([]); setErr(null); }}>{t("Change invoice", "تغيير الفاتورة")}</button></div>
              {!rem.length ? <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-200">{t("This invoice has no stock items to deliver.", "هذه الفاتورة بلا أصناف مخزنية للتسليم.")}</div> : (
                <div className="overflow-x-auto rounded-xl border border-slate-800">
                  <table className="w-full min-w-[640px] text-sm"><thead className="bg-slate-800/60 text-xs text-slate-400"><tr>
                    <th className="p-2 text-start">{t("Code", "الكود")}</th><th className="p-2 text-start">{t("Item", "الصنف")}</th><th className="p-2">{t("Invoiced", "المفوتر")}</th><th className="p-2">{t("Delivered", "مسلَّم")}</th><th className="p-2">{t("Remaining", "المتبقي")}</th><th className="p-2 w-32">{t("Deliver now", "يُسلَّم الآن")}</th></tr></thead>
                    <tbody>{rem.map((l) => { const d = draft.find((x) => x.productId === l.productId); const e = chk.errors[l.productId]; return (
                      <tr key={l.productId} className="border-t border-slate-800">
                        <td className="p-2" dir="ltr">{l.code || "—"}</td><td className="p-2">{l.description || "—"}</td>
                        <td className="p-2 text-center" dir="ltr">{q3(l.invoiced)}</td><td className="p-2 text-center" dir="ltr">{q3(l.delivered)}</td>
                        <td className={`p-2 text-center font-semibold ${l.remaining <= 0 ? "text-slate-500" : "text-emerald-300"}`} dir="ltr">{q3(l.remaining)}</td>
                        <td className="p-2"><input type="number" min={0} step="any" dir="ltr" disabled={l.remaining <= 0} value={d?.qty ?? ""} onChange={(ev) => setQty(l.productId, ev.target.value)} className={`${INPUT} text-center ${e ? "!border-red-500" : ""}`} data-testid="dn-qty" aria-invalid={!!e} />
                          {e && <div className="mt-0.5 text-[11px] text-red-400">{e === "over" ? t("More than remaining", "أكبر من المتبقي") : t("Invalid quantity", "كمية غير صالحة")}</div>}</td></tr>); })}</tbody></table>
                </div>)}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div><label className={label}>{t("Delivery date", "تاريخ التسليم")}</label><DatePicker className={INPUT} value={date} onChange={(e) => setDate(e.target.value)} max={today()} required /></div>
                <div><label className={label}>{t("Receiver name", "اسم المستلم")}</label><input className={INPUT} value={receiver} maxLength={120} onChange={(e) => setReceiver(e.target.value)} /></div>
                <div><label className={label}>{t("Receiver phone", "جوال المستلم")}</label><input className={INPUT} dir="ltr" value={phone} maxLength={40} onChange={(e) => setPhone(e.target.value)} /></div>
                <div><label className={label}>{t("Driver", "السائق")}</label><input className={INPUT} value={driver} maxLength={120} onChange={(e) => setDriver(e.target.value)} /></div>
                <div><label className={label}>{t("Vehicle no.", "رقم السيارة")}</label><input className={INPUT} dir="ltr" value={vehicle} maxLength={40} onChange={(e) => setVehicle(e.target.value)} /></div>
                <div className="sm:col-span-2 lg:col-span-3"><label className={label}>{t("Notes", "ملاحظات")}</label><input className={INPUT} value={notes} maxLength={500} onChange={(e) => setNotes(e.target.value)} /></div>
              </div>
            </>
          )}
          {err && <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300" role="alert" data-testid="dn-error">{err}</div>}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 px-4 py-3">
          <div className="text-sm text-slate-400">{inv && rem.length ? <>{t("Total to deliver", "إجمالي التسليم")}: <b className="text-slate-100" dir="ltr">{q3(chk.total)}</b></> : null}</div>
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="rounded-lg bg-slate-800 px-3 py-2 text-sm text-slate-200 hover:bg-slate-700">{t("Cancel", "إلغاء")}</button>
            <button type="button" disabled={!inv || !chk.ok || saving} onClick={() => void save(false)} className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-2 text-sm font-bold text-white disabled:opacity-40" data-testid="dn-save"><Save size={15} />{saving ? t("Saving…", "جارٍ الحفظ…") : t("Save", "حفظ")}</button>
            <button type="button" disabled={!inv || !chk.ok || saving} onClick={() => void save(true)} className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-sm font-bold text-white disabled:opacity-40"><Printer size={15} />{t("Save & print", "حفظ وطباعة")}</button>
          </div>
        </div>
      </div>
    </div>
  );
}
