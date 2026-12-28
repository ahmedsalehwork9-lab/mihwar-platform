// =============================================================
// src/pages/inventory/goodsIssue/GoodsIssuePage.tsx
// سند إخراج بضاعة: صرف للصيانة/عينات/استخدام داخلي/تالف. يخصم المخزون ويقيّد آليًا (مدين حساب التحميل، دائن مخزون الفرع).
// ثنائي اللغة RTL/LTR، بحث ذكي، ألوان مقروءة في الوضعين. الكتابة عبر RPC فقط.
// =============================================================
import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronUp, PackageMinus, Plus, Printer, Send, Trash2, Undo2 } from "lucide-react";
import SearchSelect from "../../../components/ui/SearchSelect";
import DatePicker from "../../../components/ui/DatePicker";
import { useAuth } from "../../../context/AuthContext";
import { useLang } from "../../../context/LanguageContext";
import { useOrgConfig } from "../../../context/OrgConfigContext";
import { canTransferAction, type ActionMap } from "../../lib/permModel";
import { confirmAsync, promptAsync } from "../../../components/ConfirmDialog";
import { notify } from "../../../components/Toaster";
import ActivityButton from "../../activity/ActivityButton";
import * as DB from "../../lib/accountingDb";
import { curAr, curEn } from "../../lib/orgConfig";
import { fetchPrintOrg } from "../../sales/salesInvoiceApi";
import { printHTML } from "../../print/printCore";
import * as API from "./issueApi";
import { buildIssueHTML } from "./issuePrint";
import {
  ISSUE_ERROR_TXT, ISSUE_STATUS_TXT, REASONS, buildIssuePayload, issueLabel, issueTotals, lineCost, matchIssue, newIssueKey, parseQty, reasonText, suggestAccount, totalCost, validateIssue,
  type IssueReason, type IssueRow, type IssueStatus, type Line, type StockItem,
} from "./issueLogic";

const CARD = "bg-slate-900 border border-slate-800 rounded-2xl";
const INPUT = "w-full bg-slate-950 border border-slate-700 rounded-xl text-white px-3 py-2 text-sm outline-none focus:border-blue-500 transition-colors";
const LABEL = "text-[10px] text-slate-500 font-bold mb-1 block";
const BTN_BLUE = "inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white font-bold text-xs transition-colors";
const BTN_SOFT = "inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-slate-200 hover:text-white text-[11px] font-bold transition-colors disabled:opacity-50";
const fmt = (n: number): string => (Math.round(n * 100) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const qf = (n: number): string => (Math.round(n * 1000) / 1000).toLocaleString("en-US", { maximumFractionDigits: 3 });
const today = (): string => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
type View = "new" | "history";
const memKey = (orgId: number, reason: string): string => `mihwar.goodsIssue.acc.${orgId}.${reason}`;

export default function GoodsIssuePage() {
  const { t, lang, isRTL } = useLang();
  const auth = (useAuth() as unknown as { ownedShopId: number | null; branches?: { id: number; name: string }[]; isAdmin?: boolean; permissions?: string[] | null; actionPermissions?: ActionMap | null; readOnly?: boolean }) ?? { ownedShopId: null };
  const readOnly = !!auth.readOnly;
  const roHide = readOnly ? ({ display: "none" } as const) : undefined;
  const acc = { pages: auth.permissions ?? null, actions: auth.actionPermissions ?? null, isAdmin: !!auth.isAdmin };
  const canCreate = canTransferAction(acc, "create"), canCancel = canTransferAction(acc, "delete"), canPrint = canTransferAction(acc, "export");
  const branches = useMemo(() => auth.branches ?? [], [auth.branches]);
  const myIds = useMemo(() => branches.map((b) => b.id), [branches]);
  const l2 = lang === "en" ? "en" : "ar";
  const { cfg } = useOrgConfig();
  const currency = cfg?.currency_symbol || (isRTL ? curAr() : curEn());
  const [org, setOrg] = useState<{ id: number; name: string } | null>(null);
  const [allBranches, setAllBranches] = useState<{ id: number; name: string }[]>([]);
  const [accounts, setAccounts] = useState<DB.GLAccount[]>([]);
  const [view, setView] = useState<View>("new");
  const [branch, setBranch] = useState<number | null>(auth.ownedShopId ?? branches[0]?.id ?? null);
  const [reason, setReason] = useState<IssueReason | "">("");
  const [account, setAccount] = useState<number | null>(null);
  const [date, setDate] = useState(today());
  const [recipient, setRecipient] = useState(""); const [notes, setNotes] = useState("");
  const [items, setItems] = useState<StockItem[]>([]);
  const [lines, setLines] = useState<Line[]>([]);
  const [pick, setPick] = useState<number | "">(""); const [qtyRaw, setQtyRaw] = useState("1");
  const [key, setKey] = useState(newIssueKey());
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState<string | null>(null);
  const [rows, setRows] = useState<IssueRow[]>([]);
  const [q, setQ] = useState(""); const [st, setSt] = useState<"all" | IssueStatus>("all");
  const [open, setOpen] = useState<number | null>(null); const [openItems, setOpenItems] = useState<API.IssueItemRow[]>([]);

  useEffect(() => { let alive = true; (async () => {
    const o = await DB.getOrgForBranch(branch ?? branches[0]?.id ?? null); if (!alive || !o) return; setOrg(o);
    const { supabase } = await import("../../lib/supabase");
    const [{ data }, accs] = await Promise.all([supabase.from("shops").select("id, shop_name").eq("organization_id", o.id).order("shop_name"), DB.fetchAccounts(o.id)]);
    if (!alive) return;
    setAllBranches(((data as { id: number; shop_name: string }[]) || []).map((s) => ({ id: Number(s.id), name: s.shop_name }))); setAccounts(accs);
  })(); return () => { alive = false; }; /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  useEffect(() => { let alive = true; setLines([]); setPick(""); setItems([]); if (branch == null) return;
    (async () => { const r = await API.fetchBranchItems(branch); if (!alive) return; setItems(r.items); if (r.error) setMsg(r.error); })(); return () => { alive = false; }; }, [branch]);

  const names = useMemo(() => new Map(allBranches.map((b) => [b.id, b.name])), [allBranches]);
  const loadHistory = useCallback(async () => { if (!org) return; const r = await API.fetchIssues(org.id, names); setRows(r.rows); if (r.error) setMsg(r.error); }, [org, names]);
  useEffect(() => { void loadHistory(); }, [loadHistory]);

  const chargeable = useMemo(() => accounts.filter((a) => !a.is_group && a.is_active !== false && a.type === "expense").sort((x, y) => x.code.localeCompare(y.code, "en", { numeric: true })), [accounts]);
  const accOpts = useMemo(() => chargeable.map((a) => ({ value: a.id, label: `${a.code} — ${lang === "en" && a.name_en ? a.name_en : a.name}`, keywords: `${a.code} ${a.name} ${a.name_en ?? ""}` })), [chargeable, lang]);
  const accById = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);
  const accLabel = (id: number): string => { const a = accById.get(id); return a ? `${a.code} ${lang === "en" && a.name_en ? a.name_en : a.name}` : `#${id}`; };

  const onReason = (r: IssueReason | "") => {
    setReason(r); if (!r || !org) return;
    let remembered: number | null = null;
    try { const v = window.localStorage.getItem(memKey(org.id, r)); remembered = v ? Number(v) : null; } catch { /* التخزين غير متاح */ }
    const pickAcc = remembered && chargeable.some((a) => a.id === remembered) ? remembered : suggestAccount(r, chargeable);
    setAccount(pickAcc);
  };
  const onAccount = (id: number | null) => { setAccount(id); if (id != null && reason && org) { try { window.localStorage.setItem(memKey(org.id, reason), String(id)); } catch { /* التخزين غير متاح */ } } };

  const itemOpts = useMemo(() => items.filter((i) => i.qty > 0).map((i) => ({ value: i.id, label: `${i.code ? i.code + " — " : ""}${i.name} (${qf(i.qty)})`, keywords: `${i.code} ${i.name}` })), [items]);
  const err = validateIssue({ branch, reason, account, date, lines });
  const addLine = () => {
    const it = items.find((i) => i.id === pick); const qn = parseQty(qtyRaw);
    if (!it) return notify.warn(t("Choose an item.", "اختر صنفًا."));
    if (qn == null || qn <= 0) return notify.warn(t("Enter a valid quantity.", "أدخل كمية صحيحة."));
    const already = lines.find((l) => l.item.id === it.id)?.qty ?? 0;
    if (already + qn > it.qty) return notify.warn(t("Quantity exceeds available stock.", "الكمية تتجاوز الرصيد المتاح."));
    setLines((p) => p.some((l) => l.item.id === it.id) ? p.map((l) => l.item.id === it.id ? { ...l, qty: l.qty + qn } : l) : [...p, { item: it, qty: qn }]);
    setPick(""); setQtyRaw("1");
  };
  const submit = async () => {
    if (readOnly || !org || branch == null || reason === "" || account == null) return;
    const e = validateIssue({ branch, reason, account, date, lines }); if (e) { notify.warn(ISSUE_ERROR_TXT[e][l2]); return; }
    const ok = await confirmAsync({ title: t("Issue goods", "إخراج البضاعة"), message: t(`Issue ${lines.length} item(s) worth ${fmt(totalCost(lines))} at cost? Stock is deducted now and an accounting entry is posted.`, `إخراج ${lines.length} صنف بقيمة ${fmt(totalCost(lines))} بالتكلفة؟ تُخصم الكميات الآن ويُسجَّل قيد محاسبي.`), tone: "warn" });
    if (!ok) return;
    setBusy(true); const r = await API.createIssue(org.id, buildIssuePayload({ branch, reason, account, date, lines }, recipient, notes, key)); setBusy(false);
    if (!r.ok) { notify.error(r.error ?? t("Issue failed", "تعذّر الإخراج")); return; }
    notify.success(t("Goods issued and posted.", "تم إخراج البضاعة وترحيل القيد."));
    setLines([]); setNotes(""); setRecipient(""); setKey(newIssueKey()); setView("history");
    const f = await API.fetchBranchItems(branch); setItems(f.items); void loadHistory();
  };
  const cancel = async (row: IssueRow) => {
    if (!org || readOnly) return;
    const reasonTxt = await promptAsync({ title: t("Cancel issue voucher", "إلغاء سند الإخراج"), message: t("Quantities return to stock and a reversing entry is posted. Enter the reason.", "تعود الكميات للمخزون ويُسجَّل قيد عكسي. اكتب سبب الإلغاء."), placeholder: t("Reason", "السبب"), confirmLabel: t("Cancel voucher", "إلغاء السند") });
    if (reasonTxt == null) return;
    if (!reasonTxt.trim()) { notify.warn(t("The reason is required.", "سبب الإلغاء مطلوب.")); return; }
    setBusy(true); const r = await API.cancelIssue(org.id, row.id, reasonTxt.trim()); setBusy(false);
    if (!r.ok) { notify.error(r.error ?? t("Failed", "تعذّر التنفيذ")); return; }
    notify.success(t("Cancelled.", "تم الإلغاء."));
    void loadHistory(); if (branch != null) { const f = await API.fetchBranchItems(branch); setItems(f.items); }
  };
  const printRow = async (row: IssueRow) => {
    if (!org) return;
    const [info, its] = await Promise.all([fetchPrintOrg(org.id, row.branchId), API.fetchIssueItems(row.id)]);
    printHTML(buildIssueHTML(row, its, info, currency, l2, accLabel(row.debitAccountId)));
  };
  const toggle = async (id: number) => { if (open === id) { setOpen(null); return; } setOpen(id); setOpenItems(await API.fetchIssueItems(id)); };
  const shown = useMemo(() => rows.filter((r) => (st === "all" || r.status === st) && matchIssue(r, q)), [rows, st, q]);
  const tot = useMemo(() => issueTotals(shown), [shown]);
  const branchOpts = allBranches.filter((b) => myIds.includes(b.id)).map((b) => ({ value: b.id, label: b.name }));
  const reasonOpts = REASONS.map((r) => ({ value: r.id, label: l2 === "en" ? r.en : r.ar, keywords: `${r.en} ${r.ar}` }));
  const canCancelRow = (r: IssueRow): boolean => canCancel && r.status === "posted" && myIds.includes(r.branchId);

  return (
    <div dir={isRTL ? "rtl" : "ltr"} className="p-4 md:p-6 space-y-4 max-w-6xl mx-auto" data-testid="goods-issue-page">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <h1 className="text-lg font-black text-white flex items-center gap-2"><PackageMinus size={18} />{t("Goods Issue Vouchers", "سندات إخراج البضاعة")}</h1>
        <div className="flex gap-1.5">
          <button className={view === "new" ? BTN_BLUE : BTN_SOFT} onClick={() => setView("new")} data-testid="gi-tab-new">{t("New voucher", "سند جديد")}</button>
          <button className={view === "history" ? BTN_BLUE : BTN_SOFT} onClick={() => setView("history")} data-testid="gi-tab-history">{t("Vouchers", "سجل السندات")}</button>
        </div>
      </div>
      {msg && <div className="text-xs text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-xl px-3 py-2">{msg}</div>}

      {view === "new" ? (
        <div className={`${CARD} p-4 space-y-4`}>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <div><label className={LABEL}>{t("Branch", "الفرع")}</label>
              <SearchSelect<number> value={branch ?? ""} onChange={(v) => setBranch(v === "" ? null : Number(v))} options={branchOpts} className={`${INPUT} flex items-center justify-between`} testId="gi-branch" /></div>
            <div><label className={LABEL}>{t("Reason", "سبب الإخراج")}</label>
              <SearchSelect<string> value={reason} onChange={(v) => onReason(v === "" ? "" : (String(v) as IssueReason))} options={reasonOpts} emptyLabel={t("— choose —", "— اختر —")} className={`${INPUT} flex items-center justify-between`} testId="gi-reason" /></div>
            <div className="md:col-span-2"><label className={LABEL}>{t("Charge to account (expense)", "حساب التحميل (مصروف)")}</label>
              <SearchSelect<number> value={account ?? ""} onChange={(v) => onAccount(v === "" ? null : Number(v))} options={accOpts} emptyLabel={t("— choose account —", "— اختر الحساب —")} className={`${INPUT} flex items-center justify-between`} testId="gi-account" /></div>
            <div><label className={LABEL}>{t("Date", "التاريخ")}</label><DatePicker className={INPUT} value={date} onChange={(e) => setDate(e.target.value)} /></div>
            <div className="md:col-span-3"><label className={LABEL}>{t("Recipient (person / department)", "المستلِم (شخص / قسم)")}</label>
              <input className={INPUT} value={recipient} onChange={(e) => setRecipient(e.target.value)} data-testid="gi-recipient" /></div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-[1fr_120px_auto] gap-2 items-end">
            <div><label className={LABEL}>{t("Item (search by code or name)", "الصنف (ابحث بالكود أو الاسم)")}</label>
              <SearchSelect<number> value={pick} onChange={setPick} options={itemOpts} emptyLabel={t("— choose item —", "— اختر صنفًا —")} className={`${INPUT} flex items-center justify-between`} testId="gi-item" /></div>
            <div><label className={LABEL}>{t("Quantity", "الكمية")}</label>
              <input className={INPUT} dir="ltr" inputMode="decimal" value={qtyRaw} onChange={(e) => setQtyRaw(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") addLine(); }} data-testid="gi-qty" /></div>
            <button className={BTN_BLUE} onClick={addLine} data-testid="gi-add"><Plus size={14} />{t("Add", "إضافة")}</button>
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
              {lines.length > 0 && <tfoot><tr className="border-t border-slate-700 font-black"><td colSpan={5} className="p-2 text-end">{t("Total at cost", "الإجمالي بالتكلفة")}</td><td className="p-2 text-end tabular-nums" data-testid="gi-total">{fmt(totalCost(lines))}</td><td /></tr></tfoot>}
            </table>
          </div>
          <div><label className={LABEL}>{t("Notes", "ملاحظات")}</label><textarea className={INPUT} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <span className="text-[11px] text-slate-400">{!canCreate ? t("You do not have permission to issue goods.", "ليست لديك صلاحية إخراج البضاعة.") : err && (lines.length > 0 || reason !== "") ? ISSUE_ERROR_TXT[err][l2] : t("Stock is deducted at average cost and an entry is posted: Dr the charged account, Cr branch inventory.", "تُخصم الكمية بمتوسط التكلفة ويُسجَّل قيد: مدين حساب التحميل، دائن مخزون الفرع.")}</span>
            <button style={roHide} className={BTN_BLUE} disabled={busy || !!err || !canCreate} onClick={() => void submit()} data-testid="gi-submit"><Send size={14} />{t("Issue goods", "إخراج البضاعة")}</button>
          </div>
        </div>
      ) : (
        <div className={`${CARD} p-4 space-y-3`}>
          <div className="flex gap-2 flex-wrap items-center">
            <input className={`${INPUT} md:max-w-xs`} placeholder={t("Search number, branch, recipient, reason…", "ابحث بالرقم أو الفرع أو المستلِم أو السبب…")} value={q} onChange={(e) => setQ(e.target.value)} data-testid="gi-search" />
            {(["all", "posted", "cancelled"] as const).map((s) => (<button key={s} className={st === s ? BTN_BLUE : BTN_SOFT} onClick={() => setSt(s)}>{s === "all" ? t("All", "الكل") : ISSUE_STATUS_TXT[s][l2]}</button>))}
            <span className="text-[11px] text-slate-400 ms-auto" data-testid="gi-kpi">{t("Vouchers", "السندات")}: <b className="text-slate-100">{tot.count}</b> · {t("Value", "القيمة")}: <b className="text-slate-100 tabular-nums">{fmt(tot.value)}</b></span>
          </div>
          <div className="overflow-x-auto rounded-xl border border-slate-800">
            <table className="w-full text-xs text-slate-200">
              <thead className="bg-slate-800/60 text-slate-400"><tr>
                <th className="p-2 text-start">{t("No.", "الرقم")}</th><th className="p-2 text-start">{t("Date", "التاريخ")}</th><th className="p-2 text-start">{t("Branch", "الفرع")}</th><th className="p-2 text-start">{t("Reason", "السبب")}</th>
                <th className="p-2 text-start">{t("Recipient", "المستلِم")}</th><th className="p-2 text-end">{t("Value", "القيمة")}</th><th className="p-2 text-start">{t("Status", "الحالة")}</th><th className="p-2" /></tr></thead>
              <tbody>
                {shown.length === 0 && <tr><td colSpan={8} className="p-6 text-center text-slate-500">{t("No vouchers.", "لا توجد سندات.")}</td></tr>}
                {shown.map((r) => (
                  <Fragment key={r.id}>
                    <tr className="border-t border-slate-800">
                      <td className="p-2 font-mono" dir="ltr">{issueLabel(r.no, r.year)}</td><td className="p-2 tabular-nums" dir="ltr">{r.date}</td><td className="p-2">{r.branchName}</td>
                      <td className="p-2">{reasonText(r.reason, l2)}</td><td className="p-2">{r.recipient || "—"}</td><td className="p-2 text-end tabular-nums">{fmt(r.total)}</td>
                      <td className="p-2"><span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${ISSUE_STATUS_TXT[r.status].tone}`}>{ISSUE_STATUS_TXT[r.status][l2]}</span></td>
                      <td className="p-2"><div className="flex gap-1 justify-end">
                        {canCancelRow(r) && <button style={roHide} className={BTN_SOFT} disabled={busy} onClick={() => void cancel(r)} data-testid={`gi-cancel-${r.id}`}><Undo2 size={12} />{t("Cancel", "إلغاء")}</button>}
                        {canPrint && <button className={BTN_SOFT} aria-label={t("Print", "طباعة")} onClick={() => void printRow(r)} data-testid={`gi-print-${r.id}`}><Printer size={12} /></button>}
                        {org && <ActivityButton compact orgId={org.id} docType="goods_issue" docId={r.id} title={issueLabel(r.no, r.year)} className={BTN_SOFT} />}
                        <button className={BTN_SOFT} aria-label={t("Items", "الأصناف")} onClick={() => void toggle(r.id)}>{open === r.id ? <ChevronUp size={12} /> : <ChevronDown size={12} />}</button>
                      </div></td>
                    </tr>
                    {open === r.id && <tr className="bg-slate-950/60"><td colSpan={8} className="p-3">
                      <div className="text-[11px] text-slate-400 mb-2">{t("Charged to", "يُحمَّل على")}: {accLabel(r.debitAccountId)}{r.notes ? ` — ${r.notes}` : ""}{r.status === "cancelled" && r.cancelReason ? ` — ${t("Cancelled", "ملغي")}: ${r.cancelReason}` : ""}</div>
                      <table className="w-full text-[11px]"><tbody>{openItems.map((i) => (
                        <tr key={i.id}><td className="py-0.5 font-mono" dir="ltr">{i.code}</td><td>{i.name}</td><td className="text-end tabular-nums">{qf(i.qty)}</td><td className="text-end tabular-nums">{fmt(i.qty * i.cost)}</td></tr>))}</tbody></table>
                    </td></tr>}
                  </Fragment>))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
