// =============================================================
// src/pages/inventory/branchTransfer/BranchTransferPage.tsx
// التحويل المخزني بين الفروع: خطوتان (إرسال ← استلام). منفصل عن «طلبات التحويل».
// ثنائي اللغة RTL/LTR، بحث ذكي، ألوان مقروءة في الوضعين.
// =============================================================
import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import * as XLSX from "xlsx";
import { ArrowLeftRight, Check, Download, ChevronDown, ChevronUp, Plus, Printer, Send, Trash2, Undo2 } from "lucide-react";
import SearchSelect from "../../../components/ui/SearchSelect";
import DatePicker from "../../../components/ui/DatePicker";
import { useAuth } from "../../../context/AuthContext";
import { canTransferAction, type ActionMap } from "../../lib/permModel";
import { useLang } from "../../../context/LanguageContext";
import { confirmAsync } from "../../../components/ConfirmDialog";
import { notify } from "../../../components/Toaster";
import * as DB from "../../lib/accountingDb";
import * as API from "./transferApi";
import { buildTransferHTML } from "./transferPrint";
import { DEFAULT_REPORT_FILTER, filterReport, reportTotals, toReportRows, type RawTransfer, type ReportFilter } from "./transferReport";
import { fetchPrintOrg } from "../../sales/salesInvoiceApi";
import { printHTML } from "../../print/printCore";
import { buildReportHTML } from "./transferReportPrint";
import { useOrgConfig } from "../../../context/OrgConfigContext";
import { curAr, curEn } from "../../lib/orgConfig";
import {
  SEND_ERROR_TXT, STATUS_TXT, buildSendPayload, evalReceived, canCancel, canReceive, lineCost, matchTransfer, newKey, parseQty, totalCost, transferLabel, validateSend,
  type Line, type RecvItem, type StockItem, type TransferRow, type TransferStatus,
} from "./transferLogic";

const CARD = "bg-slate-900 border border-slate-800 rounded-2xl";
const INPUT = "w-full bg-slate-950 border border-slate-700 rounded-xl text-white px-3 py-2 text-sm outline-none focus:border-blue-500 transition-colors";
const LABEL = "text-[10px] text-slate-500 font-bold mb-1 block";
const BTN_BLUE = "inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white font-bold text-xs transition-colors";
const BTN_SOFT = "inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-slate-200 hover:text-white text-[11px] font-bold transition-colors disabled:opacity-50";
const fmt = (n: number): string => (Math.round(n * 100) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const qf = (n: number): string => (Math.round(n * 1000) / 1000).toLocaleString("en-US", { maximumFractionDigits: 3 });
type View = "new" | "history" | "report";
const ymdOf = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export default function BranchTransferPage() {
  const { t, lang, isRTL } = useLang();
  const auth = (useAuth() as unknown as { ownedShopId: number | null; branches?: { id: number; name: string }[]; isAdmin?: boolean; permissions?: string[] | null; actionPermissions?: ActionMap | null; readOnly?: boolean }) ?? { ownedShopId: null };
  const readOnly = !!auth.readOnly;
  const roHide = readOnly ? ({ display: "none" } as const) : undefined;
  const acc = { pages: auth.permissions ?? null, actions: auth.actionPermissions ?? null, isAdmin: !!auth.isAdmin };
  const canSend = canTransferAction(acc, "create"), canRecv = canTransferAction(acc, "approve"), canCanc = canTransferAction(acc, "delete"), canPrint = canTransferAction(acc, "export");
  const branches = useMemo(() => auth.branches ?? [], [auth.branches]);
  const myIds = useMemo(() => branches.map((b) => b.id), [branches]);
  const l2 = lang === "en" ? "en" : "ar";
  const { cfg } = useOrgConfig();
  const currency = cfg?.currency_symbol || (isRTL ? curAr() : curEn());
  const [org, setOrg] = useState<{ id: number; name: string } | null>(null);
  const [allBranches, setAllBranches] = useState<{ id: number; name: string }[]>([]);
  const [view, setView] = useState<View>("new");
  const [from, setFrom] = useState<number | null>(auth.ownedShopId ?? branches[0]?.id ?? null);
  const [to, setTo] = useState<number | null>(null);
  const [items, setItems] = useState<StockItem[]>([]);
  const [lines, setLines] = useState<Line[]>([]);
  const [pick, setPick] = useState<number | "">("");
  const [qtyRaw, setQtyRaw] = useState("1");
  const [notes, setNotes] = useState("");
  const [key, setKey] = useState(newKey());
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [rows, setRows] = useState<TransferRow[]>([]);
  const [q, setQ] = useState(""); const [st, setSt] = useState<"all" | TransferStatus>("all");
  const [open, setOpen] = useState<number | null>(null);
  const [openItems, setOpenItems] = useState<API.TransferItemRow[]>([]);
  const [rFrom, setRFrom] = useState(() => ymdOf(new Date(Date.now() - 30 * 86400000))); const [rTo, setRTo] = useState(() => ymdOf(new Date()));
  const [rRaw, setRRaw] = useState<RawTransfer[]>([]); const [rf, setRf] = useState<ReportFilter>(DEFAULT_REPORT_FILTER); const [rBusy, setRBusy] = useState(false);
  const [recvFor, setRecvFor] = useState<TransferRow | null>(null);
  const [recvItems, setRecvItems] = useState<RecvItem[]>([]);
  const [recvRaw, setRecvRaw] = useState<Record<number, string>>({});

  useEffect(() => { let alive = true; (async () => {
    const o = await DB.getOrgForBranch(from ?? branches[0]?.id ?? null); if (!alive || !o) return; setOrg(o);
    const { supabase } = await import("../../lib/supabase");
    const { data } = await supabase.from("shops").select("id, shop_name").eq("organization_id", o.id).order("shop_name");
    if (alive) setAllBranches(((data as { id: number; shop_name: string }[]) || []).map((s) => ({ id: Number(s.id), name: s.shop_name })));
  })(); return () => { alive = false; }; /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  useEffect(() => { let alive = true; setLines([]); setPick(""); setItems([]); if (from == null) return;
    (async () => { const r = await API.fetchBranchItems(from); if (!alive) return; setItems(r.items); if (r.error) setMsg(r.error); })(); return () => { alive = false; }; }, [from]);

  const names = useMemo(() => new Map(allBranches.map((b) => [b.id, b.name])), [allBranches]);
  const loadHistory = useCallback(async () => { if (!org) return; const r = await API.fetchTransfers(org.id, names); setRows(r.rows); if (r.error) setMsg(r.error); }, [org, names]);
  useEffect(() => { void loadHistory(); }, [loadHistory]);

  const itemOpts = useMemo(() => items.filter((i) => i.qty > 0).map((i) => ({ value: i.id, label: `${i.code ? i.code + " — " : ""}${i.name} (${qf(i.qty)})`, keywords: `${i.code} ${i.name}` })), [items]);
  const err = validateSend(from, to, lines);
  const addLine = () => {
    const it = items.find((i) => i.id === pick); const qn = parseQty(qtyRaw);
    if (!it) return notify.warn(t("Choose an item.", "اختر صنفًا."));
    if (qn == null || qn <= 0) return notify.warn(t("Enter a valid quantity.", "أدخل كمية صحيحة."));
    const already = lines.find((l) => l.item.id === it.id)?.qty ?? 0;
    if (already + qn > it.qty) return notify.warn(t("Quantity exceeds available stock.", "الكمية تتجاوز الرصيد المتاح."));
    setLines((p) => p.some((l) => l.item.id === it.id) ? p.map((l) => l.item.id === it.id ? { ...l, qty: l.qty + qn } : l) : [...p, { item: it, qty: qn }]);
    setPick(""); setQtyRaw("1");
  };
  const send = async () => {
    if (readOnly) return;
    if (!org || from == null || to == null) return;
    const e = validateSend(from, to, lines); if (e) { notify.warn(SEND_ERROR_TXT[e][l2]); return; }
    const ok = await confirmAsync({ title: t("Send transfer", "إرسال التحويل"), message: t(`Send ${lines.length} item(s) worth ${fmt(totalCost(lines))}? Stock leaves the sending branch now and joins the receiving branch on confirmation.`, `إرسال ${lines.length} صنف بقيمة ${fmt(totalCost(lines))}؟ تُخصم الكمية من الفرع المرسِل الآن وتُضاف للمستلِم عند تأكيد الاستلام.`), tone: "primary" });
    if (!ok) return;
    setBusy(true); const r = await API.sendTransfer(org.id, buildSendPayload(from, to, lines, notes, key)); setBusy(false);
    if (!r.ok) { notify.error(r.error ?? t("Send failed", "تعذّر الإرسال")); return; }
    notify.success(t("Transfer sent — in transit.", "تم إرسال التحويل — في الطريق."));
    setLines([]); setNotes(""); setKey(newKey()); setView("history");
    const f = await API.fetchBranchItems(from); setItems(f.items); void loadHistory();
  };
  const openReceive = async (row: TransferRow) => {
    const its = await API.fetchTransferItems(row.id);
    setRecvItems(its.map((i) => ({ id: i.id, name: i.name, code: i.code, sent: i.qty, cost: i.cost }))); setRecvRaw({}); setRecvFor(row);
  };
  const recv = useMemo(() => evalReceived(recvItems, recvRaw), [recvItems, recvRaw]);
  const confirmReceive = async () => {
    if (readOnly) return;
    if (!org || !recvFor || recv.error) return;
    setBusy(true); const r = await API.receiveTransfer(org.id, recvFor.id, recv.hasShortage ? recv.entries : undefined); setBusy(false);
    if (!r.ok) { notify.error(r.error ?? t("Failed", "تعذّر التنفيذ")); return; }
    notify.success(recv.hasShortage ? t("Received — the shortage returned to the sending branch.", "تم الاستلام — النقص عاد للفرع المرسِل.") : t("Received.", "تم الاستلام."));
    setRecvFor(null); void loadHistory(); if (from != null) { const f = await API.fetchBranchItems(from); setItems(f.items); }
  };
  const act = async (row: TransferRow, kind: "receive" | "cancel") => {
    if (kind === "receive") { void openReceive(row); return; }
    if (!org) return;
    const ok = await confirmAsync({ title: t("Cancel transfer", "إلغاء التحويل"), message: t("Quantities return to the sending branch.", "ستعود الكميات للفرع المرسِل."), tone: "danger" });
    if (!ok) return;
    setBusy(true); const r = await API.cancelTransfer(org.id, row.id); setBusy(false);
    if (!r.ok) { notify.error(r.error ?? t("Failed", "تعذّر التنفيذ")); return; }
    notify.success(t("Cancelled.", "تم الإلغاء."));
    void loadHistory(); if (from != null) { const f = await API.fetchBranchItems(from); setItems(f.items); }
  };
  const printRow = async (row: TransferRow) => {
    if (!org) return;
    const [info, its] = await Promise.all([fetchPrintOrg(org.id, row.fromBranch), API.fetchTransferItems(row.id)]);
    printHTML(buildTransferHTML(row, its, info, currency, l2));
  };
  const loadReport = useCallback(async () => {
    if (!org) return; setRBusy(true); const r = await API.fetchTransferReport(org.id, rFrom, rTo, names); setRBusy(false); setRRaw(r.list); if (r.error) setMsg(r.error);
  }, [org, rFrom, rTo, names]);
  useEffect(() => { if (view === "report") void loadReport(); }, [view, loadReport]);
  const rRows = useMemo(() => toReportRows(rRaw), [rRaw]);
  const rShown = useMemo(() => filterReport(rRows, rf), [rRows, rf]);
  const rTot = useMemo(() => reportTotals(rShown), [rShown]);
  const exportReport = () => {
    const head = [t("No.", "الرقم"), t("Date", "التاريخ"), t("From", "من"), t("To", "إلى"), t("Status", "الحالة"), t("Code", "الكود"), t("Item", "الصنف"), t("Sent", "المرسل"), t("Received", "المستلم"), t("Shortage", "النقص"), t("Unit cost", "التكلفة"), t("Sent value", "قيمة المرسل"), t("Received value", "قيمة المستلم")];
    const body = rShown.map((r) => [r.label, r.date, r.fromName, r.toName, STATUS_TXT[r.status][l2], r.code, r.name, r.sent, r.received ?? "", r.shortage, r.unitCost, r.sentValue, r.receivedValue]);
    const ws = XLSX.utils.aoa_to_sheet([head, ...body]); const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, t("Transfers", "التحويلات")); XLSX.writeFile(wb, `branch-transfers-${rFrom}_${rTo}.xlsx`);
  };
  const printReport = () => { if (!org) return; printHTML(buildReportHTML(rShown, rTot, { orgName: org.name, from: rFrom, to: rTo, currency, lang: l2 })); };
  const toggle = async (id: number) => { if (open === id) { setOpen(null); return; } setOpen(id); setOpenItems(await API.fetchTransferItems(id)); };
  const shown = useMemo(() => rows.filter((r) => (st === "all" || r.status === st) && matchTransfer(r, q)), [rows, st, q]);
  const brOpts = (excl: number | null) => allBranches.filter((b) => b.id !== excl).map((b) => ({ value: b.id, label: b.name }));
  const fromOpts = allBranches.filter((b) => myIds.includes(b.id)).map((b) => ({ value: b.id, label: b.name }));
  const pending = canRecv ? rows.filter((r) => canReceive(r, myIds)).length : 0;

  return (
    <div dir={isRTL ? "rtl" : "ltr"} className="p-4 md:p-6 space-y-4 max-w-6xl mx-auto" data-testid="branch-transfer-page">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <h1 className="text-lg font-black text-white flex items-center gap-2"><ArrowLeftRight size={18} />{t("Branch Stock Transfer", "التحويل المخزني بين الفروع")}</h1>
        <div className="flex gap-1.5">
          <button className={view === "new" ? BTN_BLUE : BTN_SOFT} onClick={() => setView("new")} data-testid="bt-tab-new">{t("New transfer", "تحويل جديد")}</button>
          <button className={view === "report" ? BTN_BLUE : BTN_SOFT} onClick={() => setView("report")} data-testid="bt-tab-report">{t("Report", "تقرير")}</button>
          <button className={view === "history" ? BTN_BLUE : BTN_SOFT} onClick={() => setView("history")} data-testid="bt-tab-history">{t("Transfers", "سجل التحويلات")}{pending > 0 && <span className="ms-1 px-1.5 rounded-full bg-amber-500 text-black text-[10px]">{pending}</span>}</button>
        </div>
      </div>
      {msg && <div className="text-xs text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-xl px-3 py-2">{msg}</div>}

      {view === "report" ? (
        <div className={`${CARD} p-4 space-y-3`} data-testid="bt-report">
          <div className="grid grid-cols-2 md:grid-cols-5 gap-2 items-end">
            <div><label className={LABEL}>{t("From date", "من تاريخ")}</label><DatePicker className={INPUT} value={rFrom} onChange={(e) => setRFrom(e.target.value)} /></div>
            <div><label className={LABEL}>{t("To date", "إلى تاريخ")}</label><DatePicker className={INPUT} value={rTo} onChange={(e) => setRTo(e.target.value)} /></div>
            <div className="col-span-2"><label className={LABEL}>{t("Branch (sender or receiver)", "الفرع (مرسِل أو مستلِم)")}</label>
              <SearchSelect<number> value={rf.branch ?? ""} onChange={(v) => setRf({ ...rf, branch: v === "" ? null : Number(v) })} options={allBranches.map((b) => ({ value: b.id, label: b.name }))} emptyLabel={t("All branches", "كل الفروع")} className={`${INPUT} flex items-center justify-between`} testId="bt-r-branch" /></div>
            <button className={BTN_SOFT} onClick={exportReport} disabled={rShown.length === 0} data-testid="bt-r-export"><Download size={13} />{t("Export Excel", "تصدير Excel")}</button>
            {canPrint && <button className={BTN_SOFT} onClick={printReport} disabled={rShown.length === 0} data-testid="bt-r-print"><Printer size={13} />{t("Print", "طباعة")}</button>}
          </div>
          <div className="flex gap-2 flex-wrap items-center">
            <input className={`${INPUT} md:max-w-xs`} placeholder={t("Search number, item, branch…", "ابحث بالرقم أو الصنف أو الفرع…")} value={rf.q} onChange={(e) => setRf({ ...rf, q: e.target.value })} data-testid="bt-r-search" />
            {(["all", "sent", "received", "cancelled"] as const).map((x) => (<button key={x} className={rf.status === x ? BTN_BLUE : BTN_SOFT} onClick={() => setRf({ ...rf, status: x })}>{x === "all" ? t("All", "الكل") : STATUS_TXT[x][l2]}</button>))}
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-300"><input type="checkbox" checked={rf.onlyShort} onChange={(e) => setRf({ ...rf, onlyShort: e.target.checked })} />{t("Shortages only", "ذات النقص فقط")}</label>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-2 text-center" data-testid="bt-r-kpis">
            {([[t("Lines", "السطور"), String(rTot.lines)], [t("Sent qty", "المرسل"), qf(rTot.sent)], [t("Received qty", "المستلم"), qf(rTot.received)], [t("Shortage", "النقص"), qf(rTot.shortage)], [t("Shortage value", "قيمة النقص"), fmt(rTot.shortageValue)]] as [string, string][]).map(([k, v], i) => (
              <div key={i} className="rounded-xl border border-slate-800 bg-slate-950/50 py-2"><div className="text-[10px] text-slate-500 font-bold">{k}</div><div className={`font-black tabular-nums ${i === 3 && rTot.shortage > 0 ? "text-amber-300" : "text-slate-100"}`} dir="ltr">{v}</div></div>))}
          </div>
          <div className="overflow-x-auto rounded-xl border border-slate-800">
            <table className="w-full text-xs text-slate-200">
              <thead className="bg-slate-800/60 text-slate-400"><tr>{[t("No.", "الرقم"), t("Date", "التاريخ"), t("From", "من"), t("To", "إلى"), t("Status", "الحالة"), t("Item", "الصنف"), t("Sent", "المرسل"), t("Received", "المستلم"), t("Shortage", "النقص"), t("Sent value", "قيمة المرسل")].map((h, i) => <th key={i} className="p-2 text-start">{h}</th>)}</tr></thead>
              <tbody>
                {rBusy && <tr><td colSpan={10} className="p-6 text-center text-slate-500">{t("Loading…", "جارٍ التحميل…")}</td></tr>}
                {!rBusy && rShown.length === 0 && <tr><td colSpan={10} className="p-6 text-center text-slate-500">{t("No transfers in this period.", "لا توجد تحويلات في هذه الفترة.")}</td></tr>}
                {rShown.slice(0, 500).map((r, i) => (
                  <tr key={`${r.transferId}-${i}`} className="border-t border-slate-800">
                    <td className="p-2 font-mono" dir="ltr">{r.label}</td><td className="p-2 tabular-nums" dir="ltr">{r.date}</td><td className="p-2">{r.fromName}</td><td className="p-2">{r.toName}</td>
                    <td className="p-2"><span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${STATUS_TXT[r.status].tone}`}>{STATUS_TXT[r.status][l2]}</span></td>
                    <td className="p-2"><span className="font-mono text-slate-400" dir="ltr">{r.code}</span> {r.name}</td>
                    <td className="p-2 tabular-nums">{qf(r.sent)}</td><td className="p-2 tabular-nums">{r.received == null ? "—" : qf(r.received)}</td>
                    <td className={`p-2 tabular-nums font-bold ${r.shortage > 0 ? "text-amber-300" : "text-slate-500"}`}>{r.shortage > 0 ? qf(r.shortage) : "—"}</td><td className="p-2 tabular-nums">{fmt(r.sentValue)}</td>
                  </tr>))}
              </tbody>
            </table>
          </div>
          {rShown.length > 500 && <div className="text-[11px] text-slate-500">{t("Showing the first 500 rows — export Excel for all.", "تُعرض أول 500 سطر — صدّر Excel لكل السطور.")}</div>}
        </div>
      ) : view === "new" ? (
        <div className={`${CARD} p-4 space-y-4`}>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div><label className={LABEL}>{t("From branch", "من فرع (المرسِل)")}</label>
              <SearchSelect<number> value={from ?? ""} onChange={(v) => setFrom(v === "" ? null : Number(v))} options={fromOpts} className={`${INPUT} flex items-center justify-between`} testId="bt-from" /></div>
            <div><label className={LABEL}>{t("To branch", "إلى فرع (المستلِم)")}</label>
              <SearchSelect<number> value={to ?? ""} onChange={(v) => setTo(v === "" ? null : Number(v))} options={brOpts(from)} emptyLabel={t("— choose —", "— اختر —")} className={`${INPUT} flex items-center justify-between`} testId="bt-to" /></div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-[1fr_120px_auto] gap-2 items-end">
            <div><label className={LABEL}>{t("Item (search by code or name)", "الصنف (ابحث بالكود أو الاسم)")}</label>
              <SearchSelect<number> value={pick} onChange={setPick} options={itemOpts} emptyLabel={t("— choose item —", "— اختر صنفًا —")} className={`${INPUT} flex items-center justify-between`} testId="bt-item" /></div>
            <div><label className={LABEL}>{t("Quantity", "الكمية")}</label>
              <input className={INPUT} dir="ltr" inputMode="decimal" value={qtyRaw} onChange={(e) => setQtyRaw(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") addLine(); }} data-testid="bt-qty" /></div>
            <button className={BTN_BLUE} onClick={addLine} data-testid="bt-add"><Plus size={14} />{t("Add", "إضافة")}</button>
          </div>
          <div className="overflow-x-auto rounded-xl border border-slate-800">
            <table className="w-full text-xs text-slate-200">
              <thead className="bg-slate-800/60 text-slate-400"><tr>
                <th className="p-2 text-start">{t("Code", "الكود")}</th><th className="p-2 text-start">{t("Item", "الصنف")}</th><th className="p-2 text-end">{t("Available", "المتاح")}</th>
                <th className="p-2 text-end">{t("Qty", "الكمية")}</th><th className="p-2 text-end">{t("Unit cost", "التكلفة")}</th><th className="p-2 text-end">{t("Value", "القيمة")}</th><th className="p-2" /></tr></thead>
              <tbody>
                {lines.length === 0 && <tr><td colSpan={7} className="p-6 text-center text-slate-500">{t("No items yet.", "لم تُضَف أصناف بعد.")}</td></tr>}
                {lines.map((l) => (
                  <tr key={l.item.id} className="border-t border-slate-800">
                    <td className="p-2 font-mono" dir="ltr">{l.item.code}</td><td className="p-2">{l.item.name}</td>
                    <td className="p-2 text-end tabular-nums">{qf(l.item.qty)}</td>
                    <td className="p-2 text-end"><input className="w-20 bg-slate-950 border border-slate-700 rounded-lg text-white px-2 py-1 text-end tabular-nums" dir="ltr" value={l.qty}
                      onChange={(e) => { const n = parseQty(e.target.value); setLines((p) => p.map((x) => x.item.id === l.item.id ? { ...x, qty: n ?? 0 } : x)); }} /></td>
                    <td className="p-2 text-end tabular-nums">{fmt(l.item.cost)}</td><td className="p-2 text-end tabular-nums font-bold">{fmt(lineCost(l))}</td>
                    <td className="p-2"><button aria-label={t("Remove", "حذف")} className="text-red-400 hover:text-red-300" onClick={() => setLines((p) => p.filter((x) => x.item.id !== l.item.id))}><Trash2 size={14} /></button></td>
                  </tr>))}
              </tbody>
              {lines.length > 0 && <tfoot><tr className="border-t border-slate-700 font-black"><td colSpan={5} className="p-2 text-end">{t("Total at cost", "الإجمالي بالتكلفة")}</td><td className="p-2 text-end tabular-nums">{fmt(totalCost(lines))}</td><td /></tr></tfoot>}
            </table>
          </div>
          <div><label className={LABEL}>{t("Notes", "ملاحظات")}</label><textarea className={INPUT} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <span className="text-[11px] text-slate-400">{!canSend ? t("You do not have permission to send transfers.", "ليست لديك صلاحية إرسال التحويلات.") : lines.length > 0 && err ? SEND_ERROR_TXT[err][l2] : t("Two steps: send now, then the receiving branch confirms.", "خطوتان: إرسال الآن ثم يؤكد الفرع المستلِم الاستلام.")}</span>
            <button style={roHide} className={BTN_BLUE} disabled={busy || !!err || !canSend} onClick={() => void send()} data-testid="bt-send"><Send size={14} />{t("Send transfer", "إرسال التحويل")}</button>
          </div>
        </div>
      ) : (
        <div className={`${CARD} p-4 space-y-3`}>
          <div className="flex gap-2 flex-wrap">
            <input className={`${INPUT} md:max-w-xs`} placeholder={t("Search number, branch, notes…", "ابحث بالرقم أو الفرع أو الملاحظات…")} value={q} onChange={(e) => setQ(e.target.value)} data-testid="bt-search" />
            {(["all", "sent", "received", "cancelled"] as const).map((s) => (
              <button key={s} className={st === s ? BTN_BLUE : BTN_SOFT} onClick={() => setSt(s)}>{s === "all" ? t("All", "الكل") : STATUS_TXT[s][l2]}</button>))}
          </div>
          <div className="overflow-x-auto rounded-xl border border-slate-800">
            <table className="w-full text-xs text-slate-200">
              <thead className="bg-slate-800/60 text-slate-400"><tr>
                <th className="p-2 text-start">{t("No.", "الرقم")}</th><th className="p-2 text-start">{t("From", "من")}</th><th className="p-2 text-start">{t("To", "إلى")}</th>
                <th className="p-2 text-end">{t("Value", "القيمة")}</th><th className="p-2 text-start">{t("Status", "الحالة")}</th><th className="p-2 text-start">{t("Date", "التاريخ")}</th><th className="p-2" /></tr></thead>
              <tbody>
                {shown.length === 0 && <tr><td colSpan={7} className="p-6 text-center text-slate-500">{t("No transfers.", "لا توجد تحويلات.")}</td></tr>}
                {shown.map((r) => (
                  <Fragment key={r.id}>
                    <tr className="border-t border-slate-800">
                      <td className="p-2 font-mono" dir="ltr">{transferLabel(r.no, r.year)}</td><td className="p-2">{r.fromName}</td><td className="p-2">{r.toName}</td>
                      <td className="p-2 text-end tabular-nums">{fmt(r.total)}</td>
                      <td className="p-2"><span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${STATUS_TXT[r.status].tone}`}>{STATUS_TXT[r.status][l2]}</span></td>
                      <td className="p-2 tabular-nums" dir="ltr">{r.sentAt.slice(0, 10)}</td>
                      <td className="p-2"><div className="flex gap-1 justify-end">
                        {canRecv && canReceive(r, myIds) && <button className={BTN_SOFT} disabled={busy} onClick={() => void act(r, "receive")} data-testid={`bt-receive-${r.id}`}><Check size={12} />{t("Receive", "استلام")}</button>}
                        {canCanc && canCancel(r, myIds) && <button className={BTN_SOFT} disabled={busy} onClick={() => void act(r, "cancel")}><Undo2 size={12} />{t("Cancel", "إلغاء")}</button>}
                        {canPrint && <button className={BTN_SOFT} aria-label={t("Print", "طباعة")} onClick={() => void printRow(r)} data-testid={`bt-print-${r.id}`}><Printer size={12} /></button>}
                        <button className={BTN_SOFT} aria-label={t("Items", "الأصناف")} onClick={() => void toggle(r.id)}>{open === r.id ? <ChevronUp size={12} /> : <ChevronDown size={12} />}</button>
                      </div></td>
                    </tr>
                    {open === r.id && <tr className="bg-slate-950/60"><td colSpan={7} className="p-3">
                      {r.notes && <div className="text-[11px] text-slate-400 mb-2">{r.notes}</div>}
                      <table className="w-full text-[11px]"><tbody>{openItems.map((i, k) => (
                        <tr key={k}><td className="py-0.5 font-mono" dir="ltr">{i.code}</td><td>{i.name}</td><td className="text-end tabular-nums">{qf(i.qty)}{i.received != null && i.received !== i.qty ? <span className="text-amber-300"> → {qf(i.received)}</span> : null}</td><td className="text-end tabular-nums">{fmt((i.received ?? i.qty) * i.cost)}</td></tr>))}</tbody></table>
                    </td></tr>}
                  </Fragment>))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {recvFor && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4" onClick={() => setRecvFor(null)} data-testid="bt-recv-dialog">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-2xl max-h-[88vh] overflow-auto p-4 space-y-3" onClick={(e) => e.stopPropagation()} dir={isRTL ? "rtl" : "ltr"}>
            <h2 className="text-sm font-black text-white">{t("Confirm received quantities", "تأكيد الكميات المستلمة")} — <span dir="ltr">{transferLabel(recvFor.no, recvFor.year)}</span></h2>
            <p className="text-[11px] text-slate-400">{t("Enter what actually arrived. Any shortage returns to the sending branch's stock.", "أدخل ما وصل فعليًا. أي نقص يعود إلى رصيد الفرع المرسِل.")}</p>
            <table className="w-full text-xs text-slate-200">
              <thead className="bg-slate-800/60 text-slate-400"><tr><th className="p-2 text-start">{t("Item", "الصنف")}</th><th className="p-2 text-end">{t("Sent", "المرسل")}</th><th className="p-2 text-end">{t("Received", "المستلم فعليًا")}</th><th className="p-2 text-end">{t("Shortage", "النقص")}</th></tr></thead>
              <tbody>{recvItems.map((i) => {
                const sh = recv.shortages.find((x) => x.id === i.id);
                return (
                  <tr key={i.id} className="border-t border-slate-800">
                    <td className="p-2"><span className="font-mono text-slate-400" dir="ltr">{i.code}</span> {i.name}</td>
                    <td className="p-2 text-end tabular-nums">{qf(i.sent)}</td>
                    <td className="p-2 text-end"><input className="w-20 bg-slate-950 border border-slate-700 rounded-lg text-white px-2 py-1 text-end tabular-nums" dir="ltr" inputMode="decimal" placeholder={String(i.sent)} value={recvRaw[i.id] ?? ""} onChange={(e) => setRecvRaw((p) => ({ ...p, [i.id]: e.target.value }))} data-testid={`bt-recv-${i.id}`} /></td>
                    <td className={`p-2 text-end tabular-nums font-bold ${sh ? "text-amber-300" : "text-slate-500"}`}>{sh ? qf(sh.short) : "—"}</td>
                  </tr>);
              })}</tbody>
            </table>
            {recv.error && <div className="text-xs text-red-300">{recv.error === "over-sent" ? t("Received cannot exceed the sent quantity.", "المستلم لا يتجاوز المرسل.") : t("Enter valid quantities.", "أدخل كميات صحيحة.")}</div>}
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-[11px] text-slate-400">{t("Cost entry value:", "قيمة القيد بالتكلفة:")} <b className="text-slate-100 tabular-nums">{fmt(recv.receivedValue)}</b></span>
              <div className="flex gap-2"><button className={BTN_SOFT} onClick={() => setRecvFor(null)}>{t("Close", "إغلاق")}</button>
                <button style={roHide} className={BTN_BLUE} disabled={busy || !!recv.error} onClick={() => void confirmReceive()} data-testid="bt-recv-confirm"><Check size={14} />{recv.hasShortage ? t("Receive partially", "استلام جزئي") : t("Confirm receipt", "تأكيد الاستلام")}</button></div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
