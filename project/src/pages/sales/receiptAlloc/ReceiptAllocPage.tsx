// =============================================================
// ReceiptAllocPage.tsx — ربط سندات قبض العميل بفواتيره الآجلة يدويًا (تخصيص) لمعرفة المتبقي على كل فاتورة.
// لا يغيّر القيود ولا إجمالي الفاتورة ولا رصيد العميل؛ يسجّل ربطًا فقط ويمكن إلغاؤه. عربي/إنجليزي، بحث ذكي، وضوح في الوضعين.
// =============================================================
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link2, RefreshCw, Undo2 } from "lucide-react";
import { useAuth } from "../../../context/AuthContext";
import { useLang } from "../../../context/LanguageContext";
import { confirmAsync } from "../../../components/ConfirmDialog";
import { notify } from "../../../components/Toaster";
import SearchSelect from "../../../components/ui/SearchSelect";
import * as DB from "../../lib/accountingDb";
import { canDo } from "../../lib/permModel";
import { smartMatch } from "../../lib/smartSearch";
import InvoiceAgingView from "./InvoiceAgingView";
import { ALLOC_UNSUPPORTED, allocateReceipt, fetchCustomerData, voidAllocation, type CustomerData } from "./allocApi";
import { checkEntered, fillAmount, type Entered } from "./allocLogic";

const INPUT = "w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100";
const BTN = "inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-bold text-slate-200 hover:bg-slate-700 disabled:opacity-40";
const CARD = "rounded-2xl border border-slate-800 bg-slate-900/60 p-3";
const fmt = (n: number): string => (Number(n) || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function ReceiptAllocPage() {
  const { t, isRTL } = useLang(); const dir = isRTL ? "rtl" : "ltr";
  const auth = useAuth() as unknown as { ownedShopId: number | null; isAdmin?: boolean; readOnly?: boolean; permissions?: string[] | null; actionPermissions?: Record<string, never> | null };
  const acc = { pages: auth.permissions ?? null, actions: (auth.actionPermissions ?? null) as never, isAdmin: !!auth.isAdmin, readOnly: !!auth.readOnly };
  const canWrite = canDo(acc, "sales-invoice", "create") || canDo(acc, "accounting", "create");
  const roHide = auth.readOnly ? ({ display: "none" } as const) : undefined;

  const [org, setOrg] = useState<{ id: number; name: string } | null>(null);
  const [customers, setCustomers] = useState<DB.GLParty[]>([]);
  const [cust, setCust] = useState<number | "">("");
  const [data, setData] = useState<CustomerData | null>(null);
  const [busy, setBusy] = useState(false); const [saving, setSaving] = useState(false); const [unsupported, setUnsupported] = useState(false); const [err, setErr] = useState<string | null>(null);
  const [view, setView] = useState<"link" | "aging">("link"); const [rc, setRc] = useState<number | null>(null); const [entered, setEntered] = useState<Entered>(new Map()); const [q, setQ] = useState(""); const [onlyOpen, setOnlyOpen] = useState(true);

  useEffect(() => { let on = true; void (async () => {
    const o = await DB.getOrgForBranch(auth.ownedShopId ?? null); if (!on) return; setOrg(o);
    if (o) { const p = await DB.fetchParties(o.id, "customer"); if (on) setCustomers(p.filter((x) => x.is_active !== false)); }
  })(); return () => { on = false; }; }, [auth.ownedShopId]);

  const partyMap = useMemo(() => new Map(customers.map((c) => [c.id, { name: c.name, creditDays: Number(c.credit_days) || 0 }] as const)), [customers]);
  const party = useMemo(() => customers.find((c) => c.id === cust) ?? null, [customers, cust]);
  const load = useCallback(async () => {
    if (!org || !party) { setData(null); return; }
    if (!party.account_id) { setErr(t("This customer has no linked account.", "هذا العميل بلا حساب مرتبط.")); setData(null); return; }
    setBusy(true); setErr(null); setUnsupported(false);
    const r = await fetchCustomerData(org.id, party.id, party.account_id); setBusy(false);
    if (!r.ok) { if (r.error === ALLOC_UNSUPPORTED) setUnsupported(true); else setErr(r.error); setData(null); return; }
    setData(r.data); setEntered(new Map()); setRc((cur) => (cur != null && r.data.receipts.some((x) => x.entryId === cur && x.left > 0) ? cur : null));
  }, [org, party, t]);
  useEffect(() => { void load(); }, [load]);

  const receipts = useMemo(() => (data?.receipts ?? []).filter((x) => !onlyOpen || x.left > 0.005), [data, onlyOpen]);
  const sel = useMemo(() => data?.receipts.find((x) => x.entryId === rc) ?? null, [data, rc]);
  const openInv = useMemo(() => (data?.invoices ?? []).filter((i) => i.outstanding > 0.005), [data]);
  const shownInv = useMemo(() => openInv.filter((i) => smartMatch(q, i.no, i.date, i.dueDate ?? "")), [openInv, q]);
  const chk = useMemo(() => checkEntered(sel?.left ?? 0, openInv, entered), [sel, openInv, entered]);
  const totalOutstanding = useMemo(() => Math.round(openInv.reduce((s, i) => s + i.outstanding, 0) * 100) / 100, [openInv]);

  const setAmt = (id: number, v: string): void => setEntered(new Map(entered).set(id, v));
  const fill = (id: number, outstanding: number): void => { const others = chk.total - (chk.rows.find((r) => r.invoiceId === id)?.amount ?? 0); const v = fillAmount(sel?.left ?? 0, others, outstanding); setAmt(id, v > 0 ? String(v) : ""); };

  const save = async (): Promise<void> => {
    if (!org || !sel || saving || !canWrite || auth.readOnly || !chk.canSave) return; setSaving(true); let ok = 0; let bad: string | null = null;
    for (const r of chk.rows) { const x = await allocateReceipt(org.id, sel.entryId, r.invoiceId, r.amount); if (x.ok) ok++; else { bad = x.error === ALLOC_UNSUPPORTED ? t("Allocation is not enabled on the server yet. Ask the platform owner.", "الربط غير مفعّل على الخادم بعد. اطلب من صاحب المنصة.") : x.error; break; } }
    setSaving(false); notify(bad ? `${t("Linked", "رُبط")} ${ok} — ${bad}` : t(`${ok} invoice(s) linked.`, `رُبطت ${ok} فاتورة.`)); void load();
  };
  const undo = async (id: number): Promise<void> => {
    if (!canWrite || auth.readOnly) return; if (!await confirmAsync({ message: t("Cancel this link? The receipt amount becomes unallocated again.", "إلغاء هذا الربط؟ يعود مبلغ السند غير مخصَّص.") })) return;
    const r = await voidAllocation(id); notify(r.ok ? t("Link cancelled.", "أُلغي الربط.") : r.error); void load();
  };

  return (
    <div className="space-y-4 p-4 md:p-6" dir={dir} data-testid="alloc-page">
      <div><h1 className="text-xl font-black text-slate-100">{t("Link receipts to invoices", "ربط سندات القبض بالفواتير")}</h1>
        <p className="text-xs text-slate-400">{t("Pick a customer, choose a receipt, then enter how much of it settles each credit invoice. This does not change the ledger or the customer balance.", "اختر العميل ثم سند القبض، وأدخل كم يسدّد من كل فاتورة آجلة. لا يغيّر القيود ولا رصيد العميل.")}</p></div>
      <div className="flex gap-1.5" role="tablist">{(["link", "aging"] as const).map((v) => <button key={v} type="button" role="tab" aria-selected={view === v} onClick={() => setView(v)} className={`rounded-full border px-3 py-1 text-xs font-bold ${view === v ? "border-blue-500 bg-blue-500/15 text-blue-200" : "border-slate-700 text-slate-300 hover:bg-slate-800"}`}>{v === "link" ? t("Link receipts", "ربط السندات") : t("Invoice aging", "أعمار الفواتير")}</button>)}</div>
      {view === "aging" ? (org ? <InvoiceAgingView org={org} shopId={auth.ownedShopId} parties={partyMap} dir={dir} /> : null) : <>
      {unsupported && <div role="alert" className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-100">{t("Receipt linking is not enabled on the server yet. Ask the platform owner.", "ربط السندات غير مفعّل على الخادم بعد. اطلب من صاحب المنصة.")}</div>}
      {err && <div role="alert" className="rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-100">{err}</div>}
      <div className="grid gap-2 sm:grid-cols-3 items-end">
        <div className="sm:col-span-2"><label className="block text-[11px] font-bold text-slate-400 mb-1">{t("Customer", "العميل")}</label>
          <SearchSelect<number> value={cust} onChange={(v) => { setCust(v === "" ? "" : Number(v)); setRc(null); }} options={customers.map((c) => ({ value: c.id, label: c.name, hint: c.phone ?? undefined }))} emptyLabel={t("— Select a customer —", "— اختر عميلًا —")} searchPlaceholder={t("Search customers…", "ابحث في العملاء…")} ariaLabel={t("Customer", "العميل")} testId="alloc-customer" /></div>
        <button type="button" className={BTN} onClick={() => void load()} disabled={!party || busy}><RefreshCw size={13} className={busy ? "animate-spin" : ""} /> {t("Refresh", "تحديث")}</button>
      </div>
      {!party ? <p className="text-sm text-slate-400 py-8 text-center">{t("Select a customer to begin.", "اختر عميلًا للبدء.")}</p> : busy && !data ? <p className="text-sm text-slate-400 py-8 text-center">{t("Loading…", "جارٍ التحميل…")}</p> : data && (
        <div className="grid gap-3 lg:grid-cols-2">
          <section className={CARD} data-testid="alloc-receipts">
            <div className="flex items-center justify-between mb-2"><h2 className="font-bold text-sm">{t("Receipts", "سندات القبض")}</h2>
              <label className="flex items-center gap-1.5 text-xs text-slate-300"><input type="checkbox" checked={onlyOpen} onChange={(e) => setOnlyOpen(e.target.checked)} /> {t("Only with unallocated amount", "ذات مبلغ غير مخصَّص فقط")}</label></div>
            {!receipts.length ? <p className="text-xs text-slate-400 py-4 text-center">{t("No receipts.", "لا توجد سندات.")}</p> : (
              <div className="space-y-1.5 max-h-[50vh] overflow-y-auto">{receipts.map((r) => (
                <button key={r.entryId} type="button" onClick={() => { setRc(r.entryId); setEntered(new Map()); }} aria-pressed={rc === r.entryId}
                  className={`w-full text-start rounded-xl border px-3 py-2 text-sm ${rc === r.entryId ? "border-blue-500 bg-blue-500/10" : "border-slate-800 hover:bg-slate-800/60"}`}>
                  <div className="flex justify-between gap-2"><b className="tabular-nums">{r.no}</b><span className="text-xs text-slate-400">{r.date}</span></div>
                  <div className="text-xs text-slate-400 truncate">{r.description}</div>
                  <div className="flex justify-between text-xs mt-0.5 tabular-nums"><span>{t("Amount", "المبلغ")}: {fmt(r.amount)}</span><span className={r.left > 0.005 ? "text-emerald-300 font-bold" : "text-slate-400"}>{t("Unallocated", "غير مخصَّص")}: {fmt(r.left)}</span></div>
                </button>))}</div>)}
          </section>
          <section className={CARD} data-testid="alloc-invoices">
            <div className="flex items-center justify-between gap-2 mb-2"><h2 className="font-bold text-sm">{t("Open credit invoices", "الفواتير الآجلة المفتوحة")}</h2><span className="text-xs text-slate-300 tabular-nums">{openInv.length} — {fmt(totalOutstanding)}</span></div>
            <input className={`${INPUT} mb-2`} value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Smart search: invoice no., date…", "بحث ذكي: رقم الفاتورة، التاريخ…")} />
            {!openInv.length ? <p className="text-xs text-slate-400 py-4 text-center">{t("No open credit invoices.", "لا توجد فواتير آجلة مفتوحة.")}</p> : (
              <div className="space-y-1.5 max-h-[50vh] overflow-y-auto">{shownInv.map((i) => { const e = chk.errors.get(i.id); return (
                <div key={i.id} className="grid grid-cols-[1fr_110px_auto] items-center gap-2 rounded-xl border border-slate-800 px-3 py-2 text-sm">
                  <div className="min-w-0"><b className="tabular-nums">{i.no}</b> <span className="text-xs text-slate-400">{i.date}{i.dueDate ? ` → ${i.dueDate}` : ""}</span>
                    <div className="text-xs tabular-nums text-slate-300">{t("Total", "الإجمالي")} {fmt(i.total)} · {t("Outstanding", "المتبقي")} <b className="text-amber-300">{fmt(i.outstanding)}</b></div></div>
                  <div><input className={`${INPUT} ${e ? "!border-red-500" : ""}`} inputMode="decimal" disabled={!sel || !canWrite || !!auth.readOnly} value={entered.get(i.id) ?? ""} onChange={(ev) => setAmt(i.id, ev.target.value)} aria-label={t("Amount", "المبلغ")} aria-invalid={!!e} />
                    {e && <span role="alert" className="text-[10px] text-red-300">{e === "over_invoice" ? t("More than outstanding", "أكبر من المتبقي") : t("Invalid amount", "مبلغ غير صالح")}</span>}</div>
                  <button type="button" className={BTN} style={roHide} disabled={!sel || !canWrite} onClick={() => fill(i.id, i.outstanding)}>{t("Fill", "تعبئة")}</button>
                </div>); })}</div>)}
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 pt-2 text-xs">
              <span className="tabular-nums">{sel ? <>{t("Receipt left", "المتبقي من السند")}: <b className={chk.overReceipt ? "text-red-300" : "text-emerald-300"}>{fmt(chk.left)}</b> · {t("Entered", "المُدخل")}: <b>{fmt(chk.total)}</b></> : t("Choose a receipt first.", "اختر سندًا أولًا.")}</span>
              {chk.overReceipt && <span role="alert" className="text-red-300">{t("Entered more than the receipt's unallocated amount.", "المُدخل أكبر من غير المخصَّص من السند.")}</span>}
              <button type="button" style={roHide} className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-40 px-4 py-2 text-xs font-black text-white" disabled={!chk.canSave || saving || !canWrite} onClick={() => void save()} data-testid="alloc-save"><Link2 size={14} /> {saving ? t("Linking…", "جارٍ الربط…") : t("Link", "ربط")}</button>
            </div>
          </section>
          <section className={`${CARD} lg:col-span-2`} data-testid="alloc-list">
            <h2 className="font-bold text-sm mb-2">{t("Existing links", "الروابط الحالية")} ({data.allocs.length})</h2>
            {!data.allocs.length ? <p className="text-xs text-slate-400 py-3 text-center">{t("No links yet.", "لا توجد روابط بعد.")}</p> : (
              <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="text-xs text-slate-400"><th className="text-start p-1.5">{t("Receipt", "السند")}</th><th className="text-start p-1.5">{t("Invoice", "الفاتورة")}</th><th className="text-end p-1.5">{t("Amount", "المبلغ")}</th><th className="p-1.5" /></tr></thead>
                <tbody>{data.allocs.map((a) => <tr key={a.id} className="border-t border-slate-800"><td className="p-1.5 tabular-nums">{a.receiptNo}</td><td className="p-1.5 tabular-nums">{a.invoiceNo}</td><td className="p-1.5 text-end tabular-nums">{fmt(a.amount)}</td>
                  <td className="p-1.5 text-end"><button type="button" className={BTN} style={roHide} disabled={!canWrite} onClick={() => void undo(a.id)} aria-label={t("Cancel link", "إلغاء الربط")}><Undo2 size={13} /></button></td></tr>)}</tbody></table></div>)}
          </section>
        </div>)}
      </>}
    </div>
  );
}
