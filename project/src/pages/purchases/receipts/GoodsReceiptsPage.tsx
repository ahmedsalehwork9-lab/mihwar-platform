// =============================================================
// src/pages/purchases/receipts/GoodsReceiptsPage.tsx
// سندات استلام البضاعة: ما ينتظر الاستلام من أوامر الشراء + سجل السندات (طباعة/إلغاء/Excel).
// الاستلام وثيقة فقط: المخزون والقيود يبقيان بفاتورة المشتريات. ثنائي اللغة RTL/LTR، بحث ذكي، ألوان مقروءة في الوضعين.
// =============================================================
import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronUp, ClipboardCheck, Download, PackageCheck, Printer, Undo2 } from "lucide-react";
import DatePicker from "../../../components/ui/DatePicker";
import { useAuth } from "../../../context/AuthContext";
import { useLang } from "../../../context/LanguageContext";
import { useOrgConfig } from "../../../context/OrgConfigContext";
import { promptAsync } from "../../../components/ConfirmDialog";
import { notify } from "../../../components/Toaster";
import ActivityButton from "../../activity/ActivityButton";
import * as DB from "../../lib/accountingDb";
import { curAr, curEn } from "../../lib/orgConfig";
import { canDo } from "../../lib/permModel";
import { fetchPrintOrg } from "../../sales/salesInvoiceApi";
import { printHTML } from "../../print/printCore";
import { exportXlsx, type TableSpec } from "../../accounting/journal/exportKit";
import { cancelReceipt } from "../orders/grnApi";
import PoMatchDialog from "../orders/PoMatchDialog";
import { poNumber, type PurchaseOrder } from "../orders/poLogic";
import { GRN_UNSUPPORTED, fetchOpenOrdersWithReceipts, fetchPOsByIds, fetchReceiptsInRange } from "./receiptsApi";
import { buildReceiptHTML } from "./receiptPrint";
import { matchPending, matchReceipt, pendingPOs, receiptLines, receiptTotals, toReceiptRow, type GrnRec, type PendingPO, type ReceiptRow } from "./receiptsLogic";

const CARD = "bg-slate-900 border border-slate-800 rounded-2xl";
const INPUT = "w-full bg-slate-950 border border-slate-700 rounded-xl text-white px-3 py-2 text-sm outline-none focus:border-blue-500 transition-colors";
const LABEL = "text-[10px] text-slate-500 font-bold mb-1 block";
const BTN_BLUE = "inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white font-bold text-xs transition-colors";
const BTN_SOFT = "inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-slate-200 hover:text-white text-[11px] font-bold transition-colors disabled:opacity-50";
const fmt = (n: number): string => (Math.round(n * 100) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const qf = (n: number): string => (Math.round(n * 1000) / 1000).toLocaleString("en-US", { maximumFractionDigits: 3 });
const ymd = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
type View = "pending" | "history";

export default function GoodsReceiptsPage() {
  const { t, lang, isRTL } = useLang();
  const auth = (useAuth() as unknown as { ownedShopId: number | null; branches?: { id: number; name: string }[]; isAdmin?: boolean; readOnly?: boolean; permissions?: string[] | null; actionPermissions?: Record<string, never> | null }) ?? { ownedShopId: null };
  const acc = { pages: auth.permissions ?? null, actions: (auth.actionPermissions ?? null) as never, isAdmin: !!auth.isAdmin, readOnly: !!auth.readOnly };
  const can = (a: "create" | "delete" | "export"): boolean => canDo(acc, "purchase-orders", a);
  const l2 = lang === "en" ? "en" : "ar";
  const { cfg } = useOrgConfig();
  const currency = cfg?.currency_symbol || (isRTL ? curAr() : curEn());
  const [org, setOrg] = useState<{ id: number; name: string } | null>(null);
  const [view, setView] = useState<View>("pending");
  const [from, setFrom] = useState(() => ymd(new Date(Date.now() - 90 * 86400000))); const [to, setTo] = useState(() => ymd(new Date()));
  const [loading, setLoading] = useState(true); const [unsupported, setUnsupported] = useState(false); const [busy, setBusy] = useState(false);
  const [rows, setRows] = useState<ReceiptRow[]>([]); const [allGrns, setAllGrns] = useState<GrnRec[]>([]);
  const [pending, setPending] = useState<PendingPO[]>([]);
  const [q, setQ] = useState(""); const [st, setSt] = useState<"all" | "posted" | "cancelled">("all");
  const [open, setOpen] = useState<number | null>(null);
  const [matchPo, setMatchPo] = useState<PurchaseOrder | null>(null);

  useEffect(() => { let alive = true; (async () => {
    const o = await DB.getOrgForBranch(auth.ownedShopId ?? auth.branches?.[0]?.id ?? null); if (alive && o) setOrg(o);
  })(); return () => { alive = false; }; /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  const load = useCallback(async () => {
    if (!org) return; setLoading(true);
    const [hist, open] = await Promise.all([fetchReceiptsInRange(org.id, from, to), fetchOpenOrdersWithReceipts(org.id)]);
    if (!hist.ok || !open.ok) {
      const e = !hist.ok ? hist.error : !open.ok ? open.error : "";
      if (e === GRN_UNSUPPORTED) setUnsupported(true); else notify(e);
      setRows([]); setPending([]); setAllGrns([]); setLoading(false); return;
    }
    setUnsupported(false);
    const have = new Map(open.data.pos.map((p) => [p.id, p]));
    const need = [...new Set(hist.data.map((g) => g.po_id))].filter((id) => !have.has(id));
    const extra = need.length ? await fetchPOsByIds(org.id, need) : { ok: true as const, data: [] as PurchaseOrder[] };
    if (!extra.ok) notify(extra.error);
    const poById = new Map<number, PurchaseOrder>([...have, ...(extra.ok ? extra.data : []).map((p) => [p.id, p] as [number, PurchaseOrder])]);
    setRows(hist.data.map((g) => toReceiptRow(g, poById.get(g.po_id))));
    const all = [...hist.data, ...open.data.grns.filter((g) => !hist.data.some((h) => h.id === g.id))];
    setAllGrns(all);
    setPending(pendingPOs(open.data.pos, open.data.grns, ymd(new Date())));
    setLoading(false);
  }, [org, from, to]);
  useEffect(() => { void load(); }, [load]);

  const shown = useMemo(() => rows.filter((r) => (st === "all" || r.grn.status === st) && matchReceipt(r, q)), [rows, st, q]);
  const tot = useMemo(() => receiptTotals(shown), [shown]);
  const shownPending = useMemo(() => pending.filter((p) => matchPending(p, q)), [pending, q]);
  const lateCount = pending.filter((p) => p.late).length;

  const printRow = async (r: ReceiptRow) => {
    if (!org) return;
    const info = await fetchPrintOrg(org.id, r.po?.branch_id ?? null);
    printHTML(buildReceiptHTML(r, receiptLines(r.grn, r.po, allGrns), info, currency, l2));
  };
  const cancel = async (r: ReceiptRow) => {
    if (!org || !can("delete")) return;
    const reason = await promptAsync({ title: t("Cancel receipt", "إلغاء الاستلام"), message: t("The quantity becomes available to receive again. Enter the reason.", "تعود الكمية متاحة للاستلام من جديد. اكتب سبب الإلغاء."), placeholder: t("Reason", "السبب"), confirmLabel: t("Cancel receipt", "إلغاء الاستلام") });
    if (reason == null) return;
    if (!reason.trim()) { notify.warn(t("The reason is required.", "سبب الإلغاء مطلوب.")); return; }
    setBusy(true); const x = await cancelReceipt(org.id, r.grn.id, reason); setBusy(false);
    if (!x.ok) { notify.error(x.error === GRN_UNSUPPORTED ? t("Goods receipts are not enabled on the server yet.", "الاستلام غير مفعّل على الخادم بعد.") : x.error); return; }
    notify.success(t("Receipt cancelled.", "أُلغي الاستلام.")); void load();
  };
  const spec = (): TableSpec => ({
    title: t("Goods receipts", "سندات الاستلام"), subtitle: `${from} → ${to}`,
    cols: [{ label: t("Receipt", "السند") }, { label: t("Date", "التاريخ") }, { label: t("Order", "الأمر") }, { label: t("Supplier", "المورد") }, { label: t("Status", "الحالة") }, { label: t("Qty", "الكمية"), num: true }, { label: t("Value", "القيمة"), num: true }],
    rows: shown.map((r) => [r.label, r.grn.date, r.poLabel, r.supplier, r.grn.status === "cancelled" ? t("Cancelled", "ملغى") : t("Posted", "مسجَّل"), r.qty, r.value]),
    totals: [t("Total", "الإجمالي"), "", "", "", "", tot.qty, tot.value],
  });
  const stTxt = (s: "posted" | "cancelled"): string => (s === "posted" ? t("Posted", "مسجَّل") : t("Cancelled", "ملغى"));
  const stTone = (s: "posted" | "cancelled"): string => (s === "posted" ? "bg-emerald-500/15 text-emerald-300" : "bg-slate-700 text-slate-300");

  return (
    <div dir={isRTL ? "rtl" : "ltr"} className="p-4 md:p-6 space-y-4 max-w-6xl mx-auto" data-testid="goods-receipts-page">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <h1 className="text-lg font-black text-white flex items-center gap-2"><ClipboardCheck size={18} />{t("Goods Receipts", "سندات استلام البضاعة")}</h1>
        <div className="flex gap-1.5">
          <button className={view === "pending" ? BTN_BLUE : BTN_SOFT} onClick={() => setView("pending")} data-testid="gr-tab-pending">{t("Awaiting receipt", "بانتظار الاستلام")}{pending.length > 0 && <span className={`ms-1 px-1.5 rounded-full text-[10px] ${lateCount > 0 ? "bg-red-500 text-white" : "bg-amber-500 text-black"}`}>{pending.length}</span>}</button>
          <button className={view === "history" ? BTN_BLUE : BTN_SOFT} onClick={() => setView("history")} data-testid="gr-tab-history">{t("Receipts", "سجل السندات")}</button>
        </div>
      </div>
      <div className="text-[11px] text-slate-400">{t("A receipt records what physically arrived against a purchase order. It does not change stock or accounts — those move with the purchase invoice.", "السند يسجّل ما وصل فعلًا على أمر الشراء. لا يغيّر المخزون ولا الحسابات؛ فهما يتحركان بفاتورة المشتريات.")}</div>
      {unsupported && <div className="text-xs text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-xl px-3 py-2" data-testid="gr-unsupported">{t("Goods receipts are not enabled on the server yet. Ask the platform owner.", "الاستلام غير مفعّل على الخادم بعد. اطلب من صاحب المنصة.")}</div>}

      <div className={`${CARD} p-4 space-y-3`}>
        <div className="flex gap-2 flex-wrap items-end">
          <input className={`${INPUT} md:max-w-xs`} placeholder={t("Search number, order, supplier, item…", "ابحث بالرقم أو الأمر أو المورد أو الصنف…")} value={q} onChange={(e) => setQ(e.target.value)} data-testid="gr-search" />
          {view === "history" && (<>
            <div className="w-40"><label className={LABEL}>{t("From date", "من تاريخ")}</label><DatePicker className={INPUT} value={from} onChange={(e) => setFrom(e.target.value)} /></div>
            <div className="w-40"><label className={LABEL}>{t("To date", "إلى تاريخ")}</label><DatePicker className={INPUT} value={to} onChange={(e) => setTo(e.target.value)} /></div>
            {(["all", "posted", "cancelled"] as const).map((s) => (<button key={s} className={st === s ? BTN_BLUE : BTN_SOFT} onClick={() => setSt(s)}>{s === "all" ? t("All", "الكل") : stTxt(s)}</button>))}
            <button className={BTN_SOFT} disabled={!shown.length || !can("export")} onClick={() => exportXlsx(`goods_receipts_${from}_${to}.xlsx`, spec(), isRTL)} data-testid="gr-export"><Download size={13} />Excel</button>
            <span className="text-[11px] text-slate-400 ms-auto" data-testid="gr-kpi">{t("Receipts", "السندات")}: <b className="text-slate-100">{tot.count}</b> · {t("Qty", "الكمية")}: <b className="text-slate-100 tabular-nums">{qf(tot.qty)}</b> · {t("Value", "القيمة")}: <b className="text-slate-100 tabular-nums">{fmt(tot.value)}</b></span>
          </>)}
        </div>

        {loading ? <div className="p-6 text-center text-slate-500 text-sm">{t("Loading…", "جارٍ التحميل…")}</div> : view === "pending" ? (
          <div className="overflow-x-auto rounded-xl border border-slate-800">
            <table className="w-full text-xs text-slate-200">
              <thead className="bg-slate-800/60 text-slate-400"><tr>
                <th className="p-2 text-start">{t("Order", "الأمر")}</th><th className="p-2 text-start">{t("Supplier", "المورد")}</th><th className="p-2 text-start">{t("Expected", "الموعد المتوقع")}</th>
                <th className="p-2 text-end">{t("Ordered", "المطلوب")}</th><th className="p-2 text-end">{t("Received", "المستلَم")}</th><th className="p-2 text-end">{t("Remaining", "المتبقي")}</th><th className="p-2 text-end">%</th><th className="p-2" /></tr></thead>
              <tbody>
                {shownPending.length === 0 && <tr><td colSpan={8} className="p-6 text-center text-slate-500" data-testid="gr-pending-empty">{unsupported ? "—" : t("No orders awaiting receipt.", "لا توجد أوامر بانتظار الاستلام.")}</td></tr>}
                {shownPending.map((p) => (
                  <tr key={p.po.id} className="border-t border-slate-800" data-testid="gr-pending-row">
                    <td className="p-2 font-mono" dir="ltr">{poNumber(p.po)}</td><td className="p-2">{p.po.supplier_name || "—"}</td>
                    <td className="p-2 tabular-nums" dir="ltr"><span className={p.late ? "text-red-300 font-bold" : ""}>{p.po.expected_date || "—"}</span>{p.late && <span className="ms-1 px-1.5 rounded-full bg-red-500/15 text-red-300 text-[10px]">{t("Late", "متأخر")}</span>}</td>
                    <td className="p-2 text-end tabular-nums">{qf(p.ordered)}</td><td className="p-2 text-end tabular-nums">{qf(p.received)}</td><td className="p-2 text-end tabular-nums font-bold">{qf(p.remaining)}</td>
                    <td className="p-2 text-end tabular-nums">{p.pct}%</td>
                    <td className="p-2"><div className="flex justify-end"><button className={BTN_SOFT} onClick={() => setMatchPo(p.po)} data-testid={`gr-receive-${p.po.id}`}><PackageCheck size={12} />{can("create") ? t("Receive", "استلام") : t("View", "عرض")}</button></div></td>
                  </tr>))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-800">
            <table className="w-full text-xs text-slate-200">
              <thead className="bg-slate-800/60 text-slate-400"><tr>
                <th className="p-2 text-start">{t("Receipt", "السند")}</th><th className="p-2 text-start">{t("Date", "التاريخ")}</th><th className="p-2 text-start">{t("Order", "الأمر")}</th><th className="p-2 text-start">{t("Supplier", "المورد")}</th>
                <th className="p-2 text-end">{t("Qty", "الكمية")}</th><th className="p-2 text-end">{t("Value", "القيمة")}</th><th className="p-2 text-start">{t("Status", "الحالة")}</th><th className="p-2" /></tr></thead>
              <tbody>
                {shown.length === 0 && <tr><td colSpan={8} className="p-6 text-center text-slate-500">{t("No receipts in this period.", "لا توجد سندات في هذه الفترة.")}</td></tr>}
                {shown.map((r) => (
                  <Fragment key={r.grn.id}>
                    <tr className="border-t border-slate-800" data-testid="gr-row">
                      <td className="p-2 font-mono" dir="ltr">{r.label}</td><td className="p-2 tabular-nums" dir="ltr">{r.grn.date}</td><td className="p-2 font-mono" dir="ltr">{r.poLabel}</td><td className="p-2">{r.supplier || "—"}</td>
                      <td className="p-2 text-end tabular-nums">{qf(r.qty)}</td><td className="p-2 text-end tabular-nums">{fmt(r.value)}</td>
                      <td className="p-2"><span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${stTone(r.grn.status)}`}>{stTxt(r.grn.status)}</span></td>
                      <td className="p-2"><div className="flex gap-1 justify-end">
                        {can("delete") && r.grn.status === "posted" && <button className={BTN_SOFT} disabled={busy} onClick={() => void cancel(r)} data-testid={`gr-cancel-${r.grn.id}`}><Undo2 size={12} />{t("Cancel", "إلغاء")}</button>}
                        {r.po && <button className={BTN_SOFT} onClick={() => setMatchPo(r.po!)}>{t("Order", "الأمر")}</button>}
                        {can("export") && <button className={BTN_SOFT} aria-label={t("Print", "طباعة")} onClick={() => void printRow(r)} data-testid={`gr-print-${r.grn.id}`}><Printer size={12} /></button>}
                        {org && <ActivityButton compact orgId={org.id} docType="goods_receipt" docId={r.grn.id} title={r.label} className={BTN_SOFT} />}
                        <button className={BTN_SOFT} aria-label={t("Items", "الأصناف")} onClick={() => setOpen(open === r.grn.id ? null : r.grn.id)}>{open === r.grn.id ? <ChevronUp size={12} /> : <ChevronDown size={12} />}</button>
                      </div></td>
                    </tr>
                    {open === r.grn.id && <tr className="bg-slate-950/60"><td colSpan={8} className="p-3">
                      {(r.grn.notes || r.grn.cancel_reason) && <div className="text-[11px] text-slate-400 mb-2">{r.grn.notes}{r.grn.cancel_reason ? ` — ${t("Cancelled", "ملغى")}: ${r.grn.cancel_reason}` : ""}</div>}
                      <table className="w-full text-[11px]"><tbody>{receiptLines(r.grn, r.po, allGrns).map((l, k) => (
                        <tr key={k}><td className="py-0.5 font-mono" dir="ltr">{l.code}</td><td>{l.name}</td><td className="text-end tabular-nums font-bold">{qf(l.qty)}</td>
                          <td className="text-end tabular-nums text-slate-400">{t("of", "من")} {qf(l.ordered)} · {t("left", "متبقٍ")} {qf(l.remaining)}</td></tr>))}</tbody></table>
                    </td></tr>}
                  </Fragment>))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {matchPo && org && <PoMatchDialog po={matchPo} orgId={org.id} orgName={org.name} canReceive={can("create")} canCancel={can("delete")} onClose={() => setMatchPo(null)} onChanged={() => void load()} />}
    </div>
  );
}
