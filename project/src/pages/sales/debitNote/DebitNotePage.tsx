// =============================================================
// DebitNotePage.tsx — إشعار مدين للمبيعات: يزيد قيمة فاتورة صادرة (تصحيح سعر/كمية أو رسوم إضافية) بقيد وضريبة بنسبة الفاتورة الأصلية.
// الإنشاء ذرّي في الخادم (post_sales_debit_note)؛ لا حذف ولا تعديل بعد الإصدار. عربي/إنجليزي، بحث ذكي، DatePicker المشترك.
// =============================================================
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FilePlus2, Plus, Printer, RefreshCw, Trash2 } from "lucide-react";
import { useAuth } from "../../../context/AuthContext";
import { useLang } from "../../../context/LanguageContext";
import { notify } from "../../../components/Toaster";
import SearchSelect from "../../../components/ui/SearchSelect";
import DatePicker from "../../../components/ui/DatePicker";
import * as DB from "../../lib/accountingDb";
import { canDo } from "../../lib/permModel";
import { cashBankOptions } from "../../lib/cashAccounts";
import { smartMatch } from "../../lib/smartSearch";
import { checkIssue, issueMessage } from "../../print/issueReadiness";
import { printHTML } from "../../print/printCore";
import { fetchPrintOrg, newIdempotencyKey } from "../salesInvoiceApi";
import { defaultRevenueAccountId, revenueOptionsForUser } from "../../lib/branchAccounts";
import { DEBIT_UNSUPPORTED, fetchDebitNotes, fetchInvoicesForDebit, postDebitNote, type DebitNote, type InvoiceLite } from "./debitApi";
import { buildDebitNoteHTML } from "./debitNotePrint";
import { ensureZatcaQr } from "../../lib/zatcaClient";
import { browserStore, loadPrintPrefs } from "../../branchSettings/printPrefs";
import { computeDebit, debitLabel, lineAmount, validateDebit, type DebitLine } from "./debitLogic";

const INPUT = "w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100";
const BTN = "inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-bold text-slate-200 hover:bg-slate-700 disabled:opacity-40";
const CARD = "rounded-2xl border border-slate-800 bg-slate-900/60 p-3";
const fmt = (n: number): string => (Number(n) || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const today = (): string => new Date().toISOString().slice(0, 10);
const newLine = (): DebitLine => ({ key: Math.random().toString(36).slice(2), description: "", qty: 1, unit_price: 0 });

export default function DebitNotePage() {
  const { t, isRTL } = useLang(); const dir = isRTL ? "rtl" : "ltr";
  const auth = useAuth() as unknown as { ownedShopId: number | null; branchLocked?: boolean; isAdmin?: boolean; readOnly?: boolean; permissions?: string[] | null; actionPermissions?: Record<string, never> | null };
  const acc = { pages: auth.permissions ?? null, actions: (auth.actionPermissions ?? null) as never, isAdmin: !!auth.isAdmin, readOnly: !!auth.readOnly };
  const canWrite = canDo(acc, "sales-invoice", "create") || canDo(acc, "accounting", "create");
  const roHide = auth.readOnly ? ({ display: "none" } as const) : undefined;

  const [org, setOrg] = useState<{ id: number; name: string } | null>(null);
  const [invoices, setInvoices] = useState<InvoiceLite[]>([]);
  const [parties, setParties] = useState<DB.GLParty[]>([]);
  const [accounts, setAccounts] = useState<DB.GLAccount[]>([]);
  const [treasuries, setTreasuries] = useState<DB.GLTreasury[]>([]);
  const [notes, setNotes] = useState<DebitNote[]>([]);
  const [unsupported, setUnsupported] = useState(false); const [loading, setLoading] = useState(false); const [saving, setSaving] = useState(false); const [err, setErr] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const dl = (no: number, year: number, branch: number | null | undefined): string => debitLabel(no, year, loadPrintPrefs(browserStore(), branch ?? null).invPrefix);

  const [invoiceId, setInvoiceId] = useState<number | "">(""); const [date, setDate] = useState(today()); const [reason, setReason] = useState("");
  const [lines, setLines] = useState<DebitLine[]>([newLine()]); const [mode, setMode] = useState<"cash" | "credit">("credit");
  const [cashAcc, setCashAcc] = useState<number | "">(""); const [revAcc, setRevAcc] = useState<number | "">("");
  const key = useRef(newIdempotencyKey());

  const load = useCallback(async (o: { id: number; name: string }) => {
    setLoading(true); setErr(null);
    const br = auth.ownedShopId ?? null;
    const [inv, pp, ac, tr, nt] = await Promise.all([fetchInvoicesForDebit(o.id, br), DB.fetchParties(o.id, "customer"), DB.fetchAccounts(o.id), DB.fetchTreasuries(o.id), fetchDebitNotes(o.id, br)]);
    setInvoices(inv); setParties(pp); setAccounts(ac); setTreasuries(tr);
    if (nt.ok) { setNotes(nt.data); setUnsupported(false); } else if (nt.error === DEBIT_UNSUPPORTED) { setUnsupported(true); setNotes([]); } else setErr(nt.error);
    setLoading(false);
  }, [auth.ownedShopId]);
  useEffect(() => { let on = true; void (async () => { const o = await DB.getOrgForBranch(auth.ownedShopId ?? null); if (!on || !o) return; setOrg(o); await load(o); })(); return () => { on = false; }; }, [auth.ownedShopId, load]);

  const inv = useMemo(() => invoices.find((i) => i.id === invoiceId) ?? null, [invoices, invoiceId]);
  const party = useMemo(() => (inv?.party_id == null ? null : parties.find((p) => p.id === inv.party_id) ?? null), [inv, parties]);
  // حساب إيراد فرع الفاتورة تلقائيًا (القائمة تبقى كاملة للمحاسب)
  useEffect(() => { if (inv && revAcc === "") { const id = defaultRevenueAccountId(accounts, [], inv.branch_id ?? null); if (id != null) setRevAcc(id); } }, [inv, accounts, revAcc]);
  const revOptions = useMemo(() => revenueOptionsForUser(accounts, inv?.branch_id ?? auth.ownedShopId ?? null, !!auth.branchLocked), [accounts, inv, auth.ownedShopId, auth.branchLocked]);
  const cashOptions = useMemo(() => cashBankOptions(accounts, treasuries.filter((x) => x.branch_id == null || x.branch_id === auth.ownedShopId), "all", { branchOnly: auth.ownedShopId != null }), [accounts, treasuries, auth.ownedShopId]);
  const rate = Number(inv?.tax_rate ?? 0); const totals = computeDebit(lines, rate);
  const issues = validateDebit({ invoiceId, invoiceDate: inv?.date ?? null, date, reason, lines, mode, cashAccount: cashAcc, revenueAccount: revAcc, hasReceivable: !!party?.account_id });

  const setLine = (k: string, patch: Partial<DebitLine>): void => setLines((ls) => ls.map((l) => (l.key === k ? { ...l, ...patch } : l)));

  const save = async (): Promise<void> => {
    if (!org || !inv || saving) return;
    if (issues.length) { setErr(issues.map((i) => (isRTL ? i.ar : i.en)).join(" • ")); return; }
    setSaving(true); setErr(null);
    try {
      // بوابة الإصدار (ZATCA م1): بيانات البائع والمشتري الإلزامية
      const so = await fetchPrintOrg(org.id, inv.branch_id).catch(() => null);
      if (!so) { setErr(t("Could not read the seller data.", "تعذّر قراءة بيانات البائع.")); return; }
      const bAddr = party ? ((party.address ?? "").trim() || [party.street_name, party.building_number, party.district, party.city].filter((x) => (x ?? "").toString().trim()).join("، ")) : "";
      const chk = checkIssue({ channel: "invoice", seller: { name: so.name, taxNumber: so.tax_number, country: so.country, address: so.address }, buyer: party ? { name: party.name, taxNumber: party.tax_number, address: bAddr } : null, lines: lines.map((l) => ({ description: l.description, qty: l.qty, line_total: lineAmount(l) })), total: totals.total });
      if (chk.errors.length) { setErr(issueMessage(chk, isRTL)); return; }
      const r = await postDebitNote(org.id, { idempotency_key: key.current, original_invoice_id: inv.id, date, reason: reason.trim(), mode, cash_account_id: mode === "cash" ? Number(cashAcc) : null, revenue_account_id: Number(revAcc), items: lines.filter((l) => l.description.trim()).map((l) => ({ description: l.description.trim(), qty: Number(l.qty), unit_price: Number(l.unit_price) })) });
      if (!r.ok) { setErr(r.error === DEBIT_UNSUPPORTED ? t("Debit notes are not enabled on the database yet.", "إشعارات المدين غير مفعّلة في قاعدة البيانات بعد.") : r.error); return; }
      void ensureZatcaQr(inv.branch_id, r.id, "gl_sales_debit_notes");
      notify(t(`Debit note ${dl(r.debitNo, r.debitYear, inv.branch_id)} issued.`, `صدر إشعار المدين ${dl(r.debitNo, r.debitYear, inv.branch_id)}.`));
      key.current = newIdempotencyKey(); setInvoiceId(""); setReason(""); setLines([newLine()]);
      await load(org);
    } finally { setSaving(false); }
  };

  const print = async (n: DebitNote): Promise<void> => {
    if (!org) return;
    const so = await fetchPrintOrg(org.id, n.branch_id).catch(() => null); if (!so) { notify(t("Could not read the seller data.", "تعذّر قراءة بيانات البائع.")); return; }
    const zq = await ensureZatcaQr(n.branch_id, n.id, "gl_sales_debit_notes");
    printHTML(buildDebitNoteHTML(n, so, "SAR", isRTL ? "ar" : "en", zq.state === "ok" ? { qr: zq.qr } : zq.state === "failed" ? { failed: true } : undefined));
  };

  const shown = useMemo(() => notes.filter((n) => smartMatch(`${dl(n.debit_no, n.debit_year, n.branch_id)} ${n.customer_name ?? ""} ${n.original_invoice_no} ${n.reason}`, q)), [notes, q]);

  return (
    <div dir={dir} className="space-y-4 p-4 text-slate-100">
      <div className="flex items-center justify-between gap-2">
        <h1 className="flex items-center gap-2 text-lg font-extrabold"><FilePlus2 size={20} />{t("Debit Notes", "إشعارات المدين")}</h1>
        <button type="button" className={BTN} onClick={() => org && void load(org)} disabled={loading}><RefreshCw size={14} />{t("Refresh", "تحديث")}</button>
      </div>
      {unsupported && <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-200">{t("Debit notes are not enabled on the database yet (SQL proposal 20261219_sales_debit_notes.sql).", "إشعارات المدين غير مفعّلة في قاعدة البيانات بعد (مقترح SQL: 20261219_sales_debit_notes.sql).")}</div>}
      {err && <div role="alert" className="rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-200">{err}</div>}

      <div className={CARD} style={roHide}>
        <div className="grid gap-3 md:grid-cols-3">
          <div className="md:col-span-2"><label className="mb-1 block text-xs text-slate-400">{t("Original invoice", "الفاتورة الأصلية")} *</label>
            <SearchSelect<number> value={invoiceId} onChange={(v) => setInvoiceId(v === "" ? "" : Number(v))} options={invoices.map((i) => ({ value: i.id, label: `${i.invoice_no}/${i.invoice_year} — ${i.customer_name ?? t("Cash customer", "عميل نقدي")}`, hint: `${i.date} · ${fmt(i.total)}` }))} emptyLabel={t("— Select invoice —", "— اختر الفاتورة —")} searchPlaceholder={t("Search invoice no. or customer…", "ابحث برقم الفاتورة أو العميل…")} className={INPUT} />
          </div>
          <div><label className="mb-1 block text-xs text-slate-400">{t("Date", "التاريخ")} *</label><DatePicker className={INPUT} value={date} onChange={(e) => setDate(e.target.value)} /></div>
          <div className="md:col-span-3"><label className="mb-1 block text-xs text-slate-400">{t("Reason (required)", "السبب (إلزامي)")} *</label><input className={INPUT} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} /></div>
          <div><label className="mb-1 block text-xs text-slate-400">{t("Revenue account", "حساب الإيراد")} *</label>
            <SearchSelect<number> value={revAcc} onChange={(v) => setRevAcc(v === "" ? "" : Number(v))} options={revOptions.map((a) => ({ value: a.id, label: `${a.code} ${a.name}` }))} emptyLabel={t("— Select account —", "— اختر الحساب —")} searchPlaceholder={t("Search account…", "ابحث عن حساب…")} className={INPUT} /></div>
          <div><label className="mb-1 block text-xs text-slate-400">{t("Settlement", "التسوية")}</label>
            <select className={INPUT} value={mode} onChange={(e) => setMode(e.target.value as "cash" | "credit")}><option value="credit">{t("On customer account", "على حساب العميل")}</option><option value="cash">{t("Collect cash now", "تحصيل نقدي الآن")}</option></select></div>
          {mode === "cash" && <div><label className="mb-1 block text-xs text-slate-400">{t("Cash / bank", "الخزنة / البنك")} *</label>
            <SearchSelect<number> value={cashAcc} onChange={(v) => setCashAcc(v === "" ? "" : Number(v))} options={cashOptions.map((o) => ({ value: o.id, label: o.name }))} emptyLabel={t("— Select —", "— اختر —")} searchPlaceholder={t("Search…", "بحث…")} className={INPUT} /></div>}
        </div>

        <div className="mt-3 overflow-x-auto"><table className="w-full text-sm"><thead><tr className="text-xs text-slate-400"><th className="p-1.5 text-start">{t("Description", "الوصف")}</th><th className="w-24 p-1.5 text-start">{t("Qty", "الكمية")}</th><th className="w-32 p-1.5 text-start">{t("Unit price (excl. VAT)", "سعر الوحدة (قبل الضريبة)")}</th><th className="w-28 p-1.5 text-end">{t("Amount", "المبلغ")}</th><th className="w-10" /></tr></thead><tbody>
          {lines.map((l) => (<tr key={l.key} className="border-t border-slate-800">
            <td className="p-1.5"><input className={INPUT} value={l.description} onChange={(e) => setLine(l.key, { description: e.target.value })} /></td>
            <td className="p-1.5"><input className={INPUT} type="number" min={0} step="any" dir="ltr" value={l.qty} onChange={(e) => setLine(l.key, { qty: Number(e.target.value) })} /></td>
            <td className="p-1.5"><input className={INPUT} type="number" min={0} step="any" dir="ltr" value={l.unit_price} onChange={(e) => setLine(l.key, { unit_price: Number(e.target.value) })} /></td>
            <td className="p-1.5 text-end font-mono" dir="ltr">{fmt(lineAmount(l))}</td>
            <td className="p-1.5"><button type="button" className={BTN} aria-label={t("Remove line", "حذف البند")} disabled={lines.length === 1} onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}><Trash2 size={13} /></button></td></tr>))}
        </tbody></table></div>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
          <button type="button" className={BTN} onClick={() => setLines((ls) => [...ls, newLine()])}><Plus size={14} />{t("Add line", "إضافة بند")}</button>
          <div className="text-sm" dir="ltr"><span className="text-slate-400">{t("Subtotal", "قبل الضريبة")}: </span><b className="font-mono">{fmt(totals.subtotal)}</b> <span className="text-slate-400">· {t("VAT", "الضريبة")} {rate}%: </span><b className="font-mono">{fmt(totals.tax)}</b> <span className="text-slate-400">· {t("Total", "الإجمالي")}: </span><b className="font-mono text-emerald-300">{fmt(totals.total)}</b></div>
        </div>
        <div className="mt-3 flex items-center gap-3">
          <button type="button" className={BTN + " !bg-emerald-600 !text-white hover:!bg-emerald-500"} disabled={!canWrite || saving || issues.length > 0 || unsupported} onClick={() => void save()} data-testid="debit-issue">{t("Issue debit note", "إصدار إشعار المدين")}</button>
          {issues.length > 0 && invoiceId !== "" && <span className="text-xs text-amber-300">{isRTL ? issues[0].ar : issues[0].en}</span>}
        </div>
      </div>

      <div className={CARD}>
        <div className="mb-2 flex items-center gap-2"><input className={INPUT + " max-w-xs"} value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Search debit notes…", "بحث في الإشعارات…")} /><span className="text-xs text-slate-400">{shown.length}</span></div>
        <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="text-xs text-slate-400"><th className="p-1.5 text-start">{t("No.", "الرقم")}</th><th className="p-1.5 text-start">{t("Date", "التاريخ")}</th><th className="p-1.5 text-start">{t("Customer", "العميل")}</th><th className="p-1.5 text-start">{t("Invoice", "الفاتورة")}</th><th className="p-1.5 text-end">{t("Total", "الإجمالي")}</th><th className="w-10" /></tr></thead><tbody>
          {shown.map((n) => (<tr key={n.id} className="border-t border-slate-800" data-testid="debit-row"><td className="p-1.5 font-mono" dir="ltr">{dl(n.debit_no, n.debit_year, n.branch_id)}</td><td className="p-1.5" dir="ltr">{n.date}</td><td className="p-1.5">{n.customer_name ?? "—"}</td><td className="p-1.5 font-mono" dir="ltr">{n.original_invoice_no}/{n.original_invoice_year}</td><td className="p-1.5 text-end font-mono" dir="ltr">{fmt(n.total)}</td>
            <td className="p-1.5"><button type="button" className={BTN} aria-label={t("Print", "طباعة")} onClick={() => void print(n)}><Printer size={13} /></button></td></tr>))}
          {!shown.length && <tr><td colSpan={6} className="p-4 text-center text-slate-400">{t("No debit notes.", "لا توجد إشعارات مدين.")}</td></tr>}
        </tbody></table></div>
      </div>
    </div>
  );
}
