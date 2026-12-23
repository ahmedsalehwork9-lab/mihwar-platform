// =============================================================
// src/pages/sales/installments/InstallmentsPage.tsx — أقساط الفواتير (متابعة فقط، بلا قيود ولا سندات تلقائية).
// =============================================================
import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import * as XLSX from "xlsx";
import { Ban, ChevronDown, ChevronUp, Download, Plus, Wallet } from "lucide-react";
import DatePicker from "../../../components/ui/DatePicker";
import SearchSelect from "../../../components/ui/SearchSelect";
import { confirmAsync, promptAsync } from "../../../components/ConfirmDialog";
import { notify } from "../../../components/Toaster";
import { useAuth } from "../../../context/AuthContext";
import { useLang } from "../../../context/LanguageContext";
import * as DB from "../../lib/accountingDb";
import { smartMatch } from "../../lib/smartSearch";
import * as API from "./installmentsApi";
import { PAY_ERR_TXT, SCHED_ERR_TXT, STATE_TXT, allocate, buildSchedule, instState, remaining, summarize, validatePayment, type InstState, type Interval, type SchedItem } from "./installmentsLogic";

const CARD = "rounded-2xl border border-slate-800 bg-slate-900/60";
const INPUT = "w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100";
const BTN = "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold bg-slate-800 text-slate-100 hover:bg-slate-700 disabled:opacity-40";
const BTN_BLUE = "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold bg-blue-600 text-white hover:bg-blue-500 disabled:opacity-40";
const m2 = (n: number): string => (Math.round(n * 100) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const ymd = (): string => new Date().toISOString().slice(0, 10);

export default function InstallmentsPage() {
  const { t, lang } = useLang(); const l2 = lang === "en" ? "en" : "ar";
  const auth = useAuth() as unknown as { ownedShopId: number | null; branches?: { id: number }[] };
  const [org, setOrg] = useState<{ id: number; name: string } | null>(null);
  const [rows, setRows] = useState<API.Row[]>([]); const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const [q, setQ] = useState(""); const [flt, setFlt] = useState<"all" | "open" | InstState>("open");
  const [pay, setPay] = useState<{ row: API.Row; amount: string; date: string; note: string; error: string | null } | null>(null);
  const [hist, setHist] = useState<{ id: number; list: API.Payment[] } | null>(null);
  const [nw, setNw] = useState<{ invoices: API.InvoiceOpt[]; inv: number | null; count: string; first: string; interval: Interval; days: string; down: string; total: string; notes: string; items: SchedItem[]; error: string | null } | null>(null);
  const today = ymd();
  const errText = (e: string | null): string | null => (e === "MISSING_TABLES" ? t("Installments tables are not enabled yet (the proposed SQL has not been applied).", "جداول الأقساط غير مفعّلة بعد (لم يُطبَّق ملف SQL المقترح).") : e);

  useEffect(() => { let alive = true; (async () => { const o = await DB.getOrgForBranch(auth.ownedShopId ?? auth.branches?.[0]?.id ?? null); if (alive && o) setOrg(o); })(); return () => { alive = false; }; /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);
  const load = useCallback(async () => { if (!org) return; setBusy(true); const r = await API.fetchRows(org.id); setRows(r.rows); setErr(r.error); setBusy(false); }, [org]);
  useEffect(() => { void load(); }, [load]);

  const sum = useMemo(() => summarize(rows, today), [rows, today]);
  const shown = useMemo(() => rows.filter((r) => { const s = instState(r, today); return (flt === "all" || (flt === "open" ? s !== "paid" : s === flt)) && smartMatch(q, r.plan.customer, r.plan.invoiceLabel, r.due, r.amount); }), [rows, flt, q, today]);

  const openNew = async () => { if (!org) return; const invoices = await API.fetchInvoiceOptions(org.id); setNw({ invoices, inv: null, count: "3", first: today, interval: "monthly", days: "30", down: "", total: "", notes: "", items: [], error: null }); };
  const regen = (n: NonNullable<typeof nw>): NonNullable<typeof nw> => {
    const r = buildSchedule({ total: Number(n.total), count: Number(n.count), first: n.first, interval: n.interval, days: Number(n.days), down: Number(n.down) || 0 });
    return { ...n, items: r.items, error: r.error ? SCHED_ERR_TXT[r.error][l2] : null };
  };
  const upd = (patch: Partial<NonNullable<typeof nw>>) => setNw((c) => (c ? regen({ ...c, ...patch }) : c));
  const pickInvoice = (id: number | null) => { const o = nw?.invoices.find((x) => x.id === id); upd({ inv: id, total: o ? String(o.outstanding) : "" }); };
  const createPlan = async () => {
    if (!org || !nw || nw.inv == null || !nw.items.length || nw.error) return; const o = nw.invoices.find((x) => x.id === nw.inv);
    const ok = await confirmAsync({ title: t("Create installment plan", "إنشاء خطة أقساط"), message: t(`${nw.items.length} installment(s) totalling ${m2(nw.items.reduce((a, x) => a + x.amount, 0))} for ${o?.label}? This is for follow-up only; no journal entry is created.`, `${nw.items.length} قسط بإجمالي ${m2(nw.items.reduce((a, x) => a + x.amount, 0))} للفاتورة ${o?.label}؟ للمتابعة فقط ولا يُنشأ قيد محاسبي.`) }); if (!ok) return;
    setBusy(true); const r = await API.createPlan(org.id, nw.inv, nw.items, nw.notes); setBusy(false); if (!r.ok) { setNw({ ...nw, error: errText(r.error) }); return; } setNw(null); notify(t("Plan created.", "تم إنشاء الخطة.")); await load();
  };
  const submitPay = async () => {
    if (!org || !pay) return; const e = validatePayment(pay.amount, pay.date, pay.row); if (e) { setPay({ ...pay, error: PAY_ERR_TXT[e][l2] }); return; }
    setBusy(true); const r = await API.recordPayment(org.id, pay.row.id, Number(pay.amount), pay.date, pay.note); setBusy(false); if (!r.ok) { setPay({ ...pay, error: errText(r.error) }); return; } setPay(null); notify(t("Payment recorded.", "تم تسجيل السداد.")); await load();
  };
  const payOldest = async (planId: number) => {
    if (!org) return; const list = rows.filter((r) => r.planId === planId); const left = list.reduce((a, r) => a + remaining(r), 0); if (left <= 0) return;
    const v = await promptAsync({ title: t("Pay oldest installments", "سداد الأقدم فالأقدم"), message: t(`Amount to apply to the oldest installments (max ${m2(left)}):`, `المبلغ المراد توزيعه على الأقدم (الحد ${m2(left)}):`), placeholder: "0.00", initial: "", confirmLabel: t("Apply", "توزيع") }); if (v == null) return;
    const n = Number(v); if (!Number.isFinite(n) || n <= 0 || n > left + 0.004) { notify(t("Invalid amount.", "مبلغ غير صالح.")); return; }
    setBusy(true); for (const a of allocate(list, n).allocations) { const r = await API.recordPayment(org.id, a.id, a.amount, today, ""); if (!r.ok) { notify(errText(r.error) || ""); break; } } setBusy(false); await load();
  };
  const cancel = async (planId: number) => { if (!org) return; const ok = await confirmAsync({ title: t("Cancel plan", "إلغاء الخطة"), message: t("Cancel this installment plan? Only possible when nothing was paid.", "إلغاء هذه الخطة؟ ممكن فقط إن لم يُسدَّد شيء.") }); if (!ok) return; const r = await API.cancelPlan(org.id, planId); if (!r.ok) { notify(errText(r.error) || ""); return; } await load(); };
  const showHist = async (id: number) => { if (hist?.id === id) { setHist(null); return; } setHist({ id, list: await API.fetchPayments(id) }); };
  const voidPay = async (p: API.Payment, instId: number) => { if (!org) return; const ok = await confirmAsync({ title: t("Void payment", "إلغاء تسجيل السداد"), message: t("Void this payment record? (It stays in the history as voided.)", "إلغاء تسجيل هذا السداد؟ (يبقى في السجل كملغى.)") }); if (!ok) return; const r = await API.voidPayment(org.id, p.id); if (!r.ok) { notify(errText(r.error) || ""); return; } setHist({ id: instId, list: await API.fetchPayments(instId) }); await load(); };
  const exportXlsx = () => {
    const head = [t("Customer", "العميل"), t("Invoice", "الفاتورة"), t("No.", "القسط"), t("Due", "الاستحقاق"), t("Amount", "المبلغ"), t("Paid", "المسدد"), t("Remaining", "المتبقي"), t("Status", "الحالة")];
    const body = shown.map((r) => [r.plan.customer, r.plan.invoiceLabel, r.seq, r.due, r.amount, r.paid, remaining(r), STATE_TXT[instState(r, today)][l2]]);
    const ws = XLSX.utils.aoa_to_sheet([head, ...body]); const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, t("Installments", "الأقساط")); XLSX.writeFile(wb, `installments-${today}.xlsx`);
  };

  return (
    <div className="space-y-4 p-4 md:p-6" data-testid="installments-page">
      <div><h1 className="text-xl font-black text-slate-100">{t("Installments", "الأقساط")}</h1>
        <p className="text-xs text-slate-400">{t("Schedule an invoice into installments and track what is due and overdue. Follow-up only: recording a payment does not create a receipt voucher or a journal entry — issue the voucher from the treasury as usual.", "جدولة الفاتورة على أقساط ومتابعة المستحق والمتأخر. للمتابعة فقط: تسجيل السداد لا يُنشئ سند قبض ولا قيدًا — أصدر السند من الخزينة كالمعتاد.")}</p></div>
      {err && <div className="text-xs text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-xl px-3 py-2" data-testid="in-error">{errText(err)}</div>}
      <div className={`${CARD} p-4 space-y-3`}>
        <div className="grid grid-cols-2 md:grid-cols-5 gap-2 text-center" data-testid="in-kpis">
          {([[t("Outstanding", "المتبقي"), m2(sum.outstanding)], [t("Overdue", "المتأخر"), `${m2(sum.overdueAmount)} (${sum.overdueCount})`], [t("Due within 7 days", "يستحق خلال 7 أيام"), m2(sum.dueSoonAmount)], [t("Collected", "المحصّل"), m2(sum.collected)], [t("Total scheduled", "إجمالي المجدول"), m2(sum.total)]] as [string, string][]).map(([k, v], i) => (
            <div key={i} className="rounded-xl border border-slate-800 bg-slate-950/50 py-2"><div className="text-[10px] text-slate-500 font-bold">{k}</div><div className={`font-black tabular-nums ${i === 1 && sum.overdueCount > 0 ? "text-red-300" : "text-slate-100"}`}>{v}</div></div>))}
        </div>
        <div className="flex gap-2 flex-wrap items-center">
          <input className={`${INPUT} md:max-w-xs`} placeholder={t("Search customer, invoice, date…", "ابحث بالعميل أو الفاتورة أو التاريخ…")} value={q} onChange={(e) => setQ(e.target.value)} data-testid="in-search" />
          {(["open", "overdue", "soon", "partial", "paid", "all"] as const).map((x) => <button key={x} className={flt === x ? BTN_BLUE : BTN} onClick={() => setFlt(x)}>{x === "all" ? t("All", "الكل") : x === "open" ? t("Open", "غير مسدد") : STATE_TXT[x][l2]}</button>)}
          <button className={BTN_BLUE} onClick={() => void openNew()} data-testid="in-new"><Plus size={13} />{t("New plan", "خطة جديدة")}</button>
          <button className={BTN} onClick={exportXlsx} disabled={!shown.length}><Download size={13} />{t("Export Excel", "تصدير Excel")}</button>
        </div>
        {nw && (
          <div className="rounded-xl border border-slate-700 bg-slate-950/50 p-3 space-y-2" data-testid="in-plan-form">
            <div className="grid grid-cols-2 md:grid-cols-6 gap-2 items-end">
              <div className="col-span-2 md:col-span-3"><label className="text-[11px] text-slate-400 font-bold">{t("Invoice (with outstanding balance)", "الفاتورة (عليها رصيد)")}</label>
                <SearchSelect<number> value={nw.inv ?? ""} onChange={(v) => pickInvoice(v === "" ? null : Number(v))} options={nw.invoices.map((o) => ({ value: o.id, label: `${o.label} · ${o.customer || "—"} · ${m2(o.outstanding)}`, keywords: `${o.customer} ${o.label}` }))} emptyLabel={t("— choose invoice —", "— اختر الفاتورة —")} className={`${INPUT} flex items-center`} /></div>
              <label className="text-[11px] text-slate-400 font-bold">{t("Total", "الإجمالي")}<input inputMode="decimal" className={INPUT} value={nw.total} onChange={(e) => upd({ total: e.target.value })} /></label>
              <label className="text-[11px] text-slate-400 font-bold">{t("Down payment", "دفعة أولى")}<input inputMode="decimal" className={INPUT} value={nw.down} onChange={(e) => upd({ down: e.target.value })} /></label>
              <label className="text-[11px] text-slate-400 font-bold">{t("Installments", "عدد الأقساط")}<input inputMode="numeric" className={INPUT} value={nw.count} onChange={(e) => upd({ count: e.target.value })} /></label>
              <label className="text-[11px] text-slate-400 font-bold">{t("First due", "أول استحقاق")}<DatePicker className={INPUT} value={nw.first} onChange={(e) => upd({ first: e.target.value })} /></label>
              <label className="text-[11px] text-slate-400 font-bold">{t("Every", "كل")}<select className={INPUT} value={nw.interval} onChange={(e) => upd({ interval: e.target.value as Interval })}><option value="monthly">{t("Month", "شهر")}</option><option value="weekly">{t("Week", "أسبوع")}</option><option value="days">{t("N days", "عدد أيام")}</option></select></label>
              {nw.interval === "days" && <label className="text-[11px] text-slate-400 font-bold">{t("Days", "الأيام")}<input inputMode="numeric" className={INPUT} value={nw.days} onChange={(e) => upd({ days: e.target.value })} /></label>}
              <label className="text-[11px] text-slate-400 font-bold col-span-2">{t("Notes", "ملاحظات")}<input className={INPUT} value={nw.notes} onChange={(e) => setNw({ ...nw, notes: e.target.value })} /></label>
            </div>
            {nw.error ? <div className="text-xs text-red-300" data-testid="in-plan-error">{nw.error}</div> : nw.items.length > 0 && <div className="flex flex-wrap gap-1.5 text-[11px]" data-testid="in-preview">{nw.items.map((x) => <span key={x.seq} className="px-2 py-1 rounded-lg bg-slate-800 text-slate-200 tabular-nums">{x.seq}. <span dir="ltr">{x.due}</span> · {m2(x.amount)}</span>)}</div>}
            <div className="flex gap-2"><button className={BTN_BLUE} disabled={busy || nw.inv == null || !nw.items.length || !!nw.error} onClick={() => void createPlan()} data-testid="in-plan-save">{t("Create plan", "إنشاء الخطة")}</button><button className={BTN} onClick={() => setNw(null)}>{t("Cancel", "إلغاء")}</button></div>
          </div>)}
        {pay && (
          <div className="rounded-xl border border-slate-700 bg-slate-950/50 p-3 space-y-2" data-testid="in-pay-form">
            <div className="text-xs text-slate-300">{pay.row.plan.customer || "—"} · {pay.row.plan.invoiceLabel} · #{pay.row.seq} · {t("remaining", "المتبقي")} <b className="tabular-nums">{m2(remaining(pay.row))}</b></div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2 items-end">
              <label className="text-[11px] text-slate-400 font-bold">{t("Amount", "المبلغ")}<input inputMode="decimal" className={INPUT} value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value, error: null })} data-testid="in-pay-amount" /></label>
              <label className="text-[11px] text-slate-400 font-bold">{t("Date", "التاريخ")}<DatePicker className={INPUT} value={pay.date} onChange={(e) => setPay({ ...pay, date: e.target.value })} /></label>
              <label className="text-[11px] text-slate-400 font-bold">{t("Note / voucher no.", "ملاحظة / رقم السند")}<input className={INPUT} value={pay.note} onChange={(e) => setPay({ ...pay, note: e.target.value })} /></label>
              <div className="flex gap-2"><button className={BTN_BLUE} disabled={busy} onClick={() => void submitPay()} data-testid="in-pay-save">{t("Record", "تسجيل")}</button><button className={BTN} onClick={() => setPay(null)}>{t("Cancel", "إلغاء")}</button></div>
            </div>{pay.error && <div className="text-xs text-red-300">{pay.error}</div>}
          </div>)}
        <div className="overflow-x-auto rounded-xl border border-slate-800">
          <table className="w-full text-xs text-slate-200">
            <thead className="bg-slate-800/60 text-slate-400"><tr>{[t("Customer", "العميل"), t("Invoice", "الفاتورة"), "#", t("Due", "الاستحقاق"), t("Amount", "المبلغ"), t("Paid", "المسدد"), t("Remaining", "المتبقي"), t("Status", "الحالة"), ""].map((h, i) => <th key={i} className="p-2 text-start font-bold whitespace-nowrap">{h}</th>)}</tr></thead>
            <tbody>
              {busy && <tr><td colSpan={9} className="p-6 text-center text-slate-500">{t("Loading…", "جارٍ التحميل…")}</td></tr>}
              {!busy && !shown.length && <tr><td colSpan={9} className="p-6 text-center text-slate-500">{t("No installments.", "لا توجد أقساط.")}</td></tr>}
              {shown.slice(0, 500).map((r) => { const st = instState(r, today); const od = st === "overdue" ? ` (${Math.abs(Math.round((new Date(`${today}T00:00:00Z`).getTime() - new Date(`${r.due}T00:00:00Z`).getTime()) / 86400000))}${t("d", "ي")})` : "";
                return (<Fragment key={r.id}>
                  <tr className="border-t border-slate-800">
                    <td className="p-2 font-bold">{r.plan.customer || "—"}</td><td className="p-2 font-mono" dir="ltr">{r.plan.invoiceLabel}</td><td className="p-2 tabular-nums">{r.seq}</td><td className="p-2 tabular-nums" dir="ltr">{r.due}</td>
                    <td className="p-2 tabular-nums">{m2(r.amount)}</td><td className="p-2 tabular-nums">{m2(r.paid)}</td><td className="p-2 tabular-nums font-bold">{m2(remaining(r))}</td>
                    <td className="p-2"><span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${STATE_TXT[st].tone}`}>{STATE_TXT[st][l2]}{od}</span></td>
                    <td className="p-2 whitespace-nowrap">
                      {st !== "paid" && <button className={BTN} onClick={() => setPay({ row: r, amount: String(remaining(r)), date: today, note: "", error: null })} data-testid={`in-pay-${r.id}`}><Wallet size={12} />{t("Pay", "سداد")}</button>}{" "}
                      <button className={BTN} aria-label={t("History", "السجل")} onClick={() => void showHist(r.id)}>{hist?.id === r.id ? <ChevronUp size={12} /> : <ChevronDown size={12} />}</button>{" "}
                      <button className={BTN} aria-label={t("Pay oldest first", "سداد الأقدم أولًا")} title={t("Apply an amount to the oldest installments", "توزيع مبلغ على الأقدم")} onClick={() => void payOldest(r.planId)}>↧</button>{" "}
                      <button className={BTN} aria-label={t("Cancel plan", "إلغاء الخطة")} onClick={() => void cancel(r.planId)}><Ban size={12} /></button></td>
                  </tr>
                  {hist?.id === r.id && <tr className="bg-slate-950/50"><td colSpan={9} className="p-2">{hist.list.length === 0 ? <span className="text-slate-500">{t("No payments yet.", "لا توجد دفعات بعد.")}</span> : hist.list.map((p) => (
                    <div key={p.id} className={`flex items-center gap-3 py-0.5 ${p.voided ? "line-through opacity-50" : ""}`}><span dir="ltr">{p.date}</span><b className="tabular-nums">{m2(p.amount)}</b><span className="text-slate-400">{p.note}</span>{!p.voided && <button className={BTN} onClick={() => void voidPay(p, r.id)}>{t("Void", "إلغاء")}</button>}</div>))}</td></tr>}
                </Fragment>); })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
