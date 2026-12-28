// =============================================================
// StockInPage.tsx — سند إدخال مخزون: مرتجع داخلي / زيادة جرد / عينة أو هدية / أخرى. يضيف الكمية، ويحدّث متوسط التكلفة كفاتورة المشتريات،
// ويقيّد آليًا (مدين مخزون الفرع، دائن حساب يختاره المستخدم). ثنائي اللغة RTL/LTR، بحث ذكي، ألوان مقروءة في الوضعين. الكتابة عبر RPC فقط.
// =============================================================
import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronUp, PackagePlus, Plus, Printer, Send, Trash2, Undo2 } from "lucide-react";
import SearchSelect from "../../../components/ui/SearchSelect";
import DatePicker from "../../../components/ui/DatePicker";
import { useAuth } from "../../../context/AuthContext";
import { useLang } from "../../../context/LanguageContext";
import { useOrgConfig } from "../../../context/OrgConfigContext";
import { canTransferAction, type ActionMap } from "../../lib/permModel";
import { confirmAsync, promptAsync } from "../../../components/ConfirmDialog";
import { notify } from "../../../components/Toaster";
import * as DB from "../../lib/accountingDb";
import { curAr, curEn } from "../../lib/orgConfig";
import { fetchPrintOrg } from "../../sales/salesInvoiceApi";
import { printHTML } from "../../print/printCore";
import * as API from "./stockInApi";
import { buildStockInHTML } from "./stockInPrint";
import {
  IN_ERROR_TXT, IN_STATUS_TXT, REASONS, buildStockInPayload, inLabel, inTotals, lineValue, matchStockIn, newAvgCost, newInKey, parseCost, parseWhole, reasonText, suggestCredit, totalValue, validateStockIn,
  type InLine, type InReason, type InRow, type InStatus, type StockItem,
} from "./stockInLogic";

const CARD = "bg-slate-900 border border-slate-800 rounded-2xl";
const INPUT = "w-full bg-slate-950 border border-slate-700 rounded-xl text-white px-3 py-2 text-sm outline-none focus:border-blue-500 transition-colors";
const LABEL = "text-[10px] text-slate-500 font-bold mb-1 block";
const CELL = "w-24 bg-slate-950 border border-slate-700 rounded-lg text-white px-2 py-1 text-end tabular-nums";
const BTN_BLUE = "inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white font-bold text-xs transition-colors";
const BTN_SOFT = "inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-slate-200 hover:text-white text-[11px] font-bold transition-colors disabled:opacity-50";
const fmt = (n: number): string => (Math.round(n * 100) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const qf = (n: number): string => (Math.round(n * 1000) / 1000).toLocaleString("en-US", { maximumFractionDigits: 3 });
const today = (): string => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
type View = "new" | "history";
const memKey = (orgId: number, reason: string): string => `mihwar.stockIn.acc.${orgId}.${reason}`;

export default function StockInPage() {
  const { t, lang, isRTL } = useLang();
  const auth = (useAuth() as unknown as { ownedShopId: number | null; branches?: { id: number; name: string }[]; isAdmin?: boolean; permissions?: string[] | null; actionPermissions?: ActionMap | null; readOnly?: boolean }) ?? { ownedShopId: null };
  const readOnly = !!auth.readOnly;
  const roHide = readOnly ? ({ display: "none" } as const) : undefined;
  const acc = { pages: auth.permissions ?? null, actions: auth.actionPermissions ?? null, isAdmin: !!auth.isAdmin };
  const canCreate = canTransferAction(acc, "create"), canCancel = canTransferAction(acc, "delete"), canPrint = canTransferAction(acc, "export");
  const branches = useMemo(() => auth.branches ?? [], [auth.branches]);
  const myIds = useMemo(() => branches.map((b) => b.id), [branches]);
  const l2: "ar" | "en" = lang === "en" ? "en" : "ar";
  const { cfg } = useOrgConfig();
  const currency = cfg?.currency_symbol || (isRTL ? curAr() : curEn());
  const [org, setOrg] = useState<{ id: number; name: string } | null>(null);
  const [allBranches, setAllBranches] = useState<{ id: number; name: string }[]>([]);
  const [accounts, setAccounts] = useState<DB.GLAccount[]>([]);
  const [view, setView] = useState<View>("new");
  const [branch, setBranch] = useState<number | null>(auth.ownedShopId ?? branches[0]?.id ?? null);
  const [reason, setReason] = useState<InReason | "">("");
  const [account, setAccount] = useState<number | null>(null);
  const [date, setDate] = useState(today());
  const [source, setSource] = useState(""); const [notes, setNotes] = useState("");
  const [items, setItems] = useState<StockItem[]>([]);
  const [lines, setLines] = useState<InLine[]>([]);
  const [pick, setPick] = useState<number | "">(""); const [qtyRaw, setQtyRaw] = useState("1"); const [costRaw, setCostRaw] = useState("");
  const [key, setKey] = useState(newInKey());
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState<string | null>(null); const [missing, setMissing] = useState(false);
  const [rows, setRows] = useState<InRow[]>([]);
  const [q, setQ] = useState(""); const [st, setSt] = useState<"all" | InStatus>("all");
  const [open, setOpen] = useState<number | null>(null); const [openItems, setOpenItems] = useState<API.InItemRow[]>([]);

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
  const loadHistory = useCallback(async () => {
    if (!org) return; const r = await API.fetchStockIns(org.id, names);
    if (r.error === "MISSING") { setMissing(true); setRows([]); return; } setMissing(false); setRows(r.rows); if (r.error) setMsg(r.error);
  }, [org, names]);
  useEffect(() => { void loadHistory(); }, [loadHistory]);

  const creditable = useMemo(() => accounts.filter((a) => !a.is_group && a.is_active !== false).sort((x, y) => x.code.localeCompare(y.code, "en", { numeric: true })), [accounts]);
  const accOpts = useMemo(() => creditable.map((a) => ({ value: a.id, label: `${a.code} — ${lang === "en" && a.name_en ? a.name_en : a.name}`, keywords: `${a.code} ${a.name} ${a.name_en ?? ""}` })), [creditable, lang]);
  const accById = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);
  const accLabel = (id: number): string => { const a = accById.get(id); return a ? `${a.code} ${lang === "en" && a.name_en ? a.name_en : a.name}` : `#${id}`; };

  const onReason = (r: InReason | "") => {
    setReason(r); if (!r || !org) return;
    let remembered: number | null = null;
    try { const v = window.localStorage.getItem(memKey(org.id, r)); remembered = v ? Number(v) : null; } catch { /* التخزين غير متاح */ }
    setAccount(remembered && creditable.some((a) => a.id === remembered) ? remembered : suggestCredit(r, creditable));
  };
  const onAccount = (id: number | null) => { setAccount(id); if (id != null && reason && org) { try { window.localStorage.setItem(memKey(org.id, reason), String(id)); } catch { /* التخزين غير متاح */ } } };

  const itemOpts = useMemo(() => items.map((i) => ({ value: i.id, label: `${i.code ? i.code + " — " : ""}${i.name} (${qf(i.qty)})`, keywords: `${i.code} ${i.name}` })), [items]);
  const picked = items.find((i) => i.id === pick) ?? null;
  useEffect(() => { setCostRaw(picked ? String(picked.cost) : ""); }, [picked?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const err = validateStockIn({ branch, reason, account, date, lines });
  const addLine = () => {
    const it = items.find((i) => i.id === pick); const qn = parseWhole(qtyRaw); const uc = parseCost(costRaw);
    if (!it) return notify.warn(t("Choose an item.", "اختر صنفًا."));
    if (qn == null) return notify.warn(t("Enter a whole quantity above zero.", "أدخل كمية صحيحة أكبر من صفر."));
    if (uc == null) return notify.warn(t("Enter a valid unit cost.", "أدخل تكلفة وحدة صحيحة."));
    setLines((p) => p.some((l) => l.item.id === it.id && l.unitCost === uc) ? p.map((l) => l.item.id === it.id && l.unitCost === uc ? { ...l, qty: l.qty + qn } : l) : [...p, { item: it, qty: qn, unitCost: uc }]);
    setPick(""); setQtyRaw("1"); setCostRaw("");
  };
  const submit = async () => {
    if (readOnly || !org || branch == null || reason === "" || account == null) return;
    const e = validateStockIn({ branch, reason, account, date, lines }); if (e) { notify.warn(IN_ERROR_TXT[e][l2]); return; }
    const total = totalValue(lines);
    const ok = await confirmAsync({ title: t("Receive stock", "إدخال البضاعة"), message: t(`Receive ${lines.length} item(s) worth ${fmt(total)} at cost? Stock increases now, the average cost is updated, and an accounting entry is posted.`, `إدخال ${lines.length} صنف بقيمة ${fmt(total)} بالتكلفة؟ تزيد الكميات الآن ويُحدَّث متوسط التكلفة ويُرحَّل قيد محاسبي.`) });
    if (!ok) return;
    setBusy(true); const r = await API.createStockIn(org.id, buildStockInPayload({ branch, reason, account, date, lines }, source, notes, key)); setBusy(false);
    if (!r.ok) { notify.error(r.error === "MISSING" ? t("Stock-in vouchers are not enabled on the server yet.", "سندات الإدخال غير مفعّلة على الخادم بعد.") : r.error ?? t("Failed", "تعذّر الإدخال")); return; }
    notify.success(t("Stock received and posted.", "تم إدخال البضاعة وترحيل القيد."));
    setLines([]); setNotes(""); setSource(""); setKey(newInKey()); setView("history");
    const f = await API.fetchBranchItems(branch); setItems(f.items); void loadHistory();
  };
  const cancel = async (row: InRow) => {
    if (!org || readOnly) return;
    const why = await promptAsync({ title: t("Cancel stock-in voucher", "إلغاء سند الإدخال"), message: t("Quantities are deducted again and a reversing entry is posted. Cancelling is refused if the stock is no longer enough. The average cost is not restored. Enter the reason.", "تُخصم الكميات مجددًا ويُرحَّل قيد عكسي. يُرفض الإلغاء إن لم يعد الرصيد كافيًا، ولا يُعاد متوسط التكلفة لما قبل الإدخال. اكتب السبب.") });
    if (why == null) return;
    if (!why.trim()) { notify.warn(t("The reason is required.", "سبب الإلغاء مطلوب.")); return; }
    setBusy(true); const r = await API.cancelStockIn(org.id, row.id, why.trim()); setBusy(false);
    if (!r.ok) { notify.error(r.error ?? t("Failed", "تعذّر التنفيذ")); return; }
    notify.success(t("Cancelled.", "تم الإلغاء."));
    void loadHistory(); if (branch != null) { const f = await API.fetchBranchItems(branch); setItems(f.items); }
  };
  const printRow = async (row: InRow) => {
    if (!org) return;
    const [info, its] = await Promise.all([fetchPrintOrg(org.id, row.branchId), API.fetchStockInItems(row.id)]);
    printHTML(buildStockInHTML(row, its, info, currency, l2, accLabel(row.creditAccountId)));
  };
  const toggle = async (id: number) => { if (open === id) { setOpen(null); return; } setOpen(id); setOpenItems(await API.fetchStockInItems(id)); };
  const shown = useMemo(() => rows.filter((r) => (st === "all" || r.status === st) && matchStockIn(r, q)), [rows, st, q]);
  const tot = useMemo(() => inTotals(shown), [shown]);
  const branchOpts = allBranches.filter((b) => myIds.includes(b.id)).map((b) => ({ value: b.id, label: b.name }));
  const reasonOpts = REASONS.map((r) => ({ value: r.id, label: l2 === "en" ? r.en : r.ar, keywords: `${r.en} ${r.ar}` }));
  const canCancelRow = (r: InRow): boolean => canCancel && r.status === "posted" && myIds.includes(r.branchId);

  return (
    <div dir={isRTL ? "rtl" : "ltr"} className="p-4 md:p-6 space-y-4 max-w-6xl mx-auto" data-testid="stock-in-page">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <h1 className="text-lg font-black text-white flex items-center gap-2"><PackagePlus size={18} />{t("Stock In Vouchers", "سندات إدخال البضاعة")}</h1>
        <div className="flex gap-1.5">
          <button className={view === "new" ? BTN_BLUE : BTN_SOFT} onClick={() => setView("new")} data-testid="sti-tab-new">{t("New voucher", "سند جديد")}</button>
          <button className={view === "history" ? BTN_BLUE : BTN_SOFT} onClick={() => setView("history")} data-testid="sti-tab-history">{t("Vouchers", "سجل السندات")}</button>
        </div>
      </div>
      {missing && <div className="text-xs text-amber-200 bg-amber-500/10 border border-amber-500/30 rounded-xl px-3 py-2" data-testid="sti-missing">{t("Stock-in vouchers are not enabled on the server yet.", "سندات الإدخال غير مفعّلة على الخادم بعد.")}</div>}
      {msg && <div className="text-xs text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-xl px-3 py-2">{msg}</div>}

      {view === "new" ? (
        <div className={`${CARD} p-4 space-y-4`}>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <div><label className={LABEL}>{t("Branch", "الفرع")}</label>
              <SearchSelect<number> value={branch ?? ""} onChange={(v) => setBranch(v === "" ? null : Number(v))} options={branchOpts} className={`${INPUT} flex items-center justify-between`} testId="sti-branch" /></div>
            <div><label className={LABEL}>{t("Reason", "سبب الإدخال")}</label>
              <SearchSelect<string> value={reason} onChange={(v) => onReason(v === "" ? "" : (String(v) as InReason))} options={reasonOpts} emptyLabel={t("— choose —", "— اختر —")} className={`${INPUT} flex items-center justify-between`} testId="sti-reason" /></div>
            <div className="md:col-span-2"><label className={LABEL}>{t("Credit account", "الحساب الدائن (مقابل المخزون)")}</label>
              <SearchSelect<number> value={account ?? ""} onChange={(v) => onAccount(v === "" ? null : Number(v))} options={accOpts} emptyLabel={t("— choose account —", "— اختر الحساب —")} className={`${INPUT} flex items-center justify-between`} testId="sti-account" /></div>
            <div><label className={LABEL}>{t("Date", "التاريخ")}</label><DatePicker className={INPUT} value={date} onChange={(e) => setDate(e.target.value)} /></div>
            <div className="md:col-span-3"><label className={LABEL}>{t("Source (person / department / supplier)", "المصدر (شخص / قسم / مورد)")}</label>
              <input className={INPUT} value={source} onChange={(e) => setSource(e.target.value)} data-testid="sti-source" /></div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-[1fr_110px_130px_auto] gap-2 items-end">
            <div><label className={LABEL}>{t("Item (search by code or name)", "الصنف (ابحث بالكود أو الاسم)")}</label>
              <SearchSelect<number> value={pick} onChange={setPick} options={itemOpts} emptyLabel={t("— choose item —", "— اختر صنفًا —")} className={`${INPUT} flex items-center justify-between`} testId="sti-item" /></div>
            <div><label className={LABEL}>{t("Quantity", "الكمية")}</label>
              <input className={INPUT} dir="ltr" inputMode="numeric" value={qtyRaw} onChange={(e) => setQtyRaw(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") addLine(); }} data-testid="sti-qty" /></div>
            <div><label className={LABEL}>{t("Unit cost", "تكلفة الوحدة")}</label>
              <input className={INPUT} dir="ltr" inputMode="decimal" value={costRaw} onChange={(e) => setCostRaw(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") addLine(); }} data-testid="sti-cost" /></div>
            <button className={BTN_BLUE} onClick={addLine} data-testid="sti-add"><Plus size={14} />{t("Add", "إضافة")}</button>
          </div>
          <div className="overflow-x-auto rounded-xl border border-slate-800">
            <table className="w-full text-xs text-slate-200">
              <thead className="bg-slate-800/60 text-slate-400"><tr>
                <th className="p-2 text-start">{t("Code", "الكود")}</th><th className="p-2 text-start">{t("Item", "الصنف")}</th><th className="p-2 text-end">{t("On hand", "الرصيد الحالي")}</th>
                <th className="p-2 text-end">{t("Qty", "الكمية")}</th><th className="p-2 text-end">{t("Unit cost", "التكلفة")}</th><th className="p-2 text-end">{t("Value", "القيمة")}</th>
                <th className="p-2 text-end">{t("Avg cost: now → after", "متوسط التكلفة: الآن ← بعد")}</th><th className="p-2" /></tr></thead>
              <tbody>
                {lines.length === 0 && <tr><td colSpan={8} className="p-6 text-center text-slate-500">{t("No items yet.", "لم تُضَف أصناف بعد.")}</td></tr>}
                {lines.map((l, idx) => (
                  <tr key={`${l.item.id}-${idx}`} className="border-t border-slate-800">
                    <td className="p-2 font-mono" dir="ltr">{l.item.code}</td><td className="p-2">{l.item.name}</td>
                    <td className="p-2 text-end tabular-nums">{qf(l.item.qty)}</td>
                    <td className="p-2 text-end"><input className={CELL} dir="ltr" value={l.qty} onChange={(e) => { const n = parseWhole(e.target.value); setLines((p) => p.map((x, i) => i === idx ? { ...x, qty: n ?? 0 } : x)); }} /></td>
                    <td className="p-2 text-end"><input className={CELL} dir="ltr" defaultValue={l.unitCost} onChange={(e) => { const n = parseCost(e.target.value); setLines((p) => p.map((x, i) => i === idx ? { ...x, unitCost: n ?? -1 } : x)); }} /></td>
                    <td className="p-2 text-end tabular-nums font-bold">{l.qty > 0 && l.unitCost >= 0 ? fmt(lineValue(l)) : "—"}</td>
                    <td className="p-2 text-end tabular-nums" dir="ltr">{l.qty > 0 && l.unitCost >= 0 ? `${fmt(l.item.cost)} → ${fmt(newAvgCost(l.item.qty, l.item.cost, l.qty, l.unitCost))}` : "—"}</td>
                    <td className="p-2"><button aria-label={t("Remove", "حذف")} className="text-red-400 hover:text-red-300" onClick={() => setLines((p) => p.filter((_, i) => i !== idx))}><Trash2 size={14} /></button></td>
                  </tr>))}
              </tbody>
              {lines.length > 0 && <tfoot><tr className="border-t border-slate-700 font-black"><td colSpan={5} className="p-2 text-end">{t("Total at cost", "الإجمالي بالتكلفة")}</td><td className="p-2 text-end tabular-nums" data-testid="sti-total">{fmt(totalValue(lines.filter((l) => l.qty > 0 && l.unitCost >= 0)))} {currency}</td><td colSpan={2} /></tr></tfoot>}
            </table>
          </div>
          <div><label className={LABEL}>{t("Notes", "ملاحظات")}</label><textarea className={INPUT} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <span className="text-[11px] text-slate-400">{!canCreate ? t("You do not have permission to receive stock.", "ليست لديك صلاحية إدخال البضاعة.") : err && (lines.length > 0 || reason !== "") ? IN_ERROR_TXT[err][l2] : t("Stock increases, the average cost updates like a purchase invoice, and an entry is posted (Dr inventory / Cr the account you chose).", "تزيد الكميات ويُحدَّث متوسط التكلفة كفاتورة المشتريات ويُرحَّل قيد (مدين المخزون / دائن الحساب الذي اخترته).")}</span>
            <button style={roHide} className={BTN_BLUE} disabled={busy || !!err || !canCreate || missing} onClick={() => void submit()} data-testid="sti-submit"><Send size={14} />{t("Receive stock", "إدخال البضاعة")}</button>
          </div>
        </div>
      ) : (
        <div className={`${CARD} p-4 space-y-3`}>
          <div className="flex gap-2 flex-wrap items-center">
            <input className={`${INPUT} md:max-w-xs`} placeholder={t("Search number, branch, source, reason…", "ابحث بالرقم أو الفرع أو المصدر أو السبب…")} value={q} onChange={(e) => setQ(e.target.value)} data-testid="sti-q" />
            {(["all", "posted", "cancelled"] as const).map((s) => (<button key={s} className={st === s ? BTN_BLUE : BTN_SOFT} onClick={() => setSt(s)}>{s === "all" ? t("All", "الكل") : IN_STATUS_TXT[s][l2]}</button>))}
            <span className="text-[11px] text-slate-400 ms-auto" data-testid="sti-kpi">{t("Vouchers", "السندات")}: <b className="text-slate-100">{tot.count}</b> · {t("Value", "القيمة")}: <b className="text-slate-100 tabular-nums">{fmt(tot.value)} {currency}</b></span>
          </div>
          <div className="overflow-x-auto rounded-xl border border-slate-800">
            <table className="w-full text-xs text-slate-200">
              <thead className="bg-slate-800/60 text-slate-400"><tr>
                <th className="p-2 text-start">{t("No.", "الرقم")}</th><th className="p-2 text-start">{t("Date", "التاريخ")}</th><th className="p-2 text-start">{t("Branch", "الفرع")}</th><th className="p-2 text-start">{t("Reason", "السبب")}</th>
                <th className="p-2 text-start">{t("Source", "المصدر")}</th><th className="p-2 text-end">{t("Value", "القيمة")}</th><th className="p-2 text-start">{t("Status", "الحالة")}</th><th className="p-2" /></tr></thead>
              <tbody>
                {shown.length === 0 && <tr><td colSpan={8} className="p-6 text-center text-slate-500">{t("No vouchers.", "لا توجد سندات.")}</td></tr>}
                {shown.map((r) => (
                  <Fragment key={r.id}>
                    <tr className="border-t border-slate-800">
                      <td className="p-2 font-mono" dir="ltr">{inLabel(r.no, r.year)}</td><td className="p-2 tabular-nums" dir="ltr">{r.date}</td><td className="p-2">{r.branchName}</td>
                      <td className="p-2">{reasonText(r.reason, l2)}</td><td className="p-2">{r.source || "—"}</td><td className="p-2 text-end tabular-nums">{fmt(r.total)}</td>
                      <td className="p-2"><span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${IN_STATUS_TXT[r.status].tone}`}>{IN_STATUS_TXT[r.status][l2]}</span></td>
                      <td className="p-2"><div className="flex gap-1 justify-end">
                        {canCancelRow(r) && <button style={roHide} className={BTN_SOFT} disabled={busy} onClick={() => void cancel(r)} data-testid={`sti-cancel-${r.id}`}><Undo2 size={12} />{t("Cancel", "إلغاء")}</button>}
                        {canPrint && <button className={BTN_SOFT} aria-label={t("Print", "طباعة")} onClick={() => void printRow(r)} data-testid={`sti-print-${r.id}`}><Printer size={12} /></button>}
                        <button className={BTN_SOFT} aria-label={t("Items", "الأصناف")} onClick={() => void toggle(r.id)}>{open === r.id ? <ChevronUp size={12} /> : <ChevronDown size={12} />}</button>
                      </div></td>
                    </tr>
                    {open === r.id && <tr className="bg-slate-950/60"><td colSpan={8} className="p-3">
                      <div className="text-[11px] text-slate-400 mb-2">{t("Credit account", "الحساب الدائن")}: {accLabel(r.creditAccountId)}{r.notes ? ` — ${r.notes}` : ""}{r.status === "cancelled" && r.cancelReason ? ` — ${t("Cancelled", "ملغي")}: ${r.cancelReason}` : ""}</div>
                      <table className="w-full text-[11px]"><tbody>{openItems.map((i) => (
                        <tr key={i.id}><td className="py-0.5 font-mono" dir="ltr">{i.code}</td><td>{i.name}</td><td className="text-end tabular-nums">{qf(i.qty)}</td><td className="text-end tabular-nums">{fmt(i.qty * i.unitCost)}</td>
                          <td className="text-end tabular-nums" dir="ltr">{i.oldCost != null && i.newCost != null ? `${fmt(i.oldCost)} → ${fmt(i.newCost)}` : ""}</td></tr>))}</tbody></table>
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
