// =============================================================
// PurchaseOrdersPage.tsx — أوامر الشراء المحفوظة: قائمة بحث وفلترة، إنشاء/تعديل، تغيير الحالة، طباعة وExcel.
// الأمر وثيقة لا قيد: لا يغيّر المخزون ولا الأرصدة. الاستلام الفعلي بفاتورة مشتريات.
// =============================================================
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Download, PackageCheck, Plus, Printer, Save, Search, Sparkles, Trash2, X } from "lucide-react";
import { useAuth } from "../../../context/AuthContext";
import { useLang } from "../../../context/LanguageContext";
import { confirmAsync } from "../../../components/ConfirmDialog";
import { notify } from "../../../components/Toaster";
import DatePicker from "../../../components/ui/DatePicker";
import SearchSelect from "../../../components/ui/SearchSelect";
import * as DB from "../../lib/accountingDb";
import { canDo } from "../../lib/permModel";
import { exportXlsx, printTable, type TableSpec } from "../../accounting/journal/exportKit";
import { fetchPrintOrg } from "../../sales/salesInvoiceApi";
import { buildHandoff, putHandoff } from "./poHandoff";
import AutoPODialog from "./AutoPODialog";
import PoMatchDialog from "./PoMatchDialog";
import { fetchReceipts } from "./grnApi";
import ActionMenu from "../../../components/ui/ActionMenu";
import { fetchBranchProducts, type PickProduct } from "./autoPoApi";
import { PO_UNSUPPORTED, createPO, deletePO, fetchPOs, setPOStatus, updatePO, type POInput } from "./poApi";
import { PO_STATUSES, STATUS_LABEL, addPoLine, canDelete, canEdit, canMove, computeTotals, filterPoProducts, matchPO, poNumber, validatePO, type PoDraftLine, type POItem, type POStatus, type PurchaseOrder } from "./poLogic";

const today = (): string => new Date().toISOString().slice(0, 10);
const daysAgo = (n: number): string => { const d = new Date(); d.setDate(d.getDate() - n); return d.toISOString().slice(0, 10); };
const fmt = (n: number): string => (Number(n) || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const INPUT = "w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-sm text-slate-100";
const BTN = "inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-bold text-slate-200 hover:bg-slate-700 disabled:opacity-40";
const BADGE: Record<POStatus, string> = { draft: "border-slate-500/40 text-slate-300", sent: "border-blue-500/40 text-blue-300", received: "border-emerald-500/40 text-emerald-300", cancelled: "border-red-500/40 text-red-300" };
type Line = PoDraftLine;

export default function PurchaseOrdersPage({ onNavigate }: { onNavigate?: (p: string) => void } = {}): JSX.Element {
  const { t, isRTL } = useLang(); const dir = isRTL ? "rtl" : "ltr";
  const auth = useAuth() as unknown as { ownedShopId: number | null; branches?: { id: number; name: string }[]; branchFilter?: number | null; isAdmin?: boolean; readOnly?: boolean; permissions?: string[] | null; actionPermissions?: Record<string, never> | null };
  const acc = { pages: auth.permissions ?? null, actions: (auth.actionPermissions ?? null) as never, isAdmin: !!auth.isAdmin, readOnly: !!auth.readOnly };
  const can = (a: "create" | "edit" | "delete" | "approve" | "export"): boolean => canDo(acc, "purchase-orders", a);
  const shopId = auth.ownedShopId ?? auth.branches?.[0]?.id ?? null;

  const [org, setOrg] = useState<{ id: number; name: string } | null>(null);
  const [suppliers, setSuppliers] = useState<DB.GLParty[]>([]); const [products, setProducts] = useState<PickProduct[]>([]); const [poBranch, setPoBranch] = useState<number | null>(auth.branchFilter ?? shopId); const [showAuto, setShowAuto] = useState(false);
  const [list, setList] = useState<PurchaseOrder[]>([]); const [loading, setLoading] = useState(true); const [unsupported, setUnsupported] = useState(false);
  const [from, setFrom] = useState(daysAgo(90)); const [to, setTo] = useState(today()); const [q, setQ] = useState(""); const [st, setSt] = useState<"all" | POStatus>("all");
  const [matchPo, setMatchPo] = useState<PurchaseOrder | null>(null); const [recCount, setRecCount] = useState<Record<number, number>>({});
  const [edit, setEdit] = useState<PurchaseOrder | "new" | null>(null); const [busy, setBusy] = useState(false); const [touched, setTouched] = useState(false);
  const [f, setF] = useState({ date: today(), expected: "", supplierId: "" as number | "", supplierName: "", notes: "", discount: "0", tax: "15", lines: [] as Line[] });
  const [pq, setPq] = useState(""); const [popen, setPopen] = useState(false); const [phi, setPhi] = useState(0); const pqRef = useRef<HTMLInputElement>(null); const qtyRefs = useRef<Record<number, HTMLInputElement | null>>({});
  const seqRef = useRef(0); const nk = (): number => Date.now() + (seqRef.current++);

  useEffect(() => { let on = true; void (async () => {
    const o = await DB.getOrgForBranch(shopId); if (!on) return; setOrg(o);
    if (o) { const p = await DB.fetchParties(o.id, "supplier"); if (on) setSuppliers(p); }
  })(); return () => { on = false; }; }, [shopId]);
  useEffect(() => { let on = true; setProducts([]); if (poBranch != null) void fetchBranchProducts(poBranch).then((pr) => { if (on) setProducts(pr); }); return () => { on = false; }; }, [poBranch]);

  useEffect(() => { if (!org || !can("create")) return; try { if (sessionStorage.getItem("mihwar_po_auto_open") === "1") { sessionStorage.removeItem("mihwar_po_auto_open"); setShowAuto(true); } } catch { /* ignore */ } /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [org]);

  const load = useCallback(async () => {
    if (!org) return; setLoading(true);
    const r = await fetchPOs(org.id, from, to, auth.branchFilter ?? null);
    if (r.ok) { setList(r.data); setUnsupported(false);
      // عدد الاستلامات الفعّالة لكل أمر: الأمر الذي استُلم منه شيء لا يُعدَّل (أسطره مرجع الاستلام). فشل القراءة لا يوقف القائمة.
      const rc = await fetchReceipts(org.id, r.data.filter((o) => o.status !== "draft").map((o) => o.id));
      const cnt: Record<number, number> = {}; if (rc.ok) for (const g of rc.data) if (g.status === "posted") cnt[g.po_id] = (cnt[g.po_id] ?? 0) + 1; setRecCount(cnt);
    } else if (r.error === PO_UNSUPPORTED) setUnsupported(true); else notify(r.error);
    setLoading(false);
  }, [org, from, to, auth.branchFilter]);
  useEffect(() => { void load(); }, [load]);

  const shown = useMemo(() => list.filter((o) => (st === "all" || o.status === st) && matchPO(o, q)), [list, st, q]);
  const shownTotal = useMemo(() => shown.filter((o) => o.status !== "cancelled").reduce((s, o) => s + o.total, 0), [shown]);

  const openNew = (): void => { if (!can("create")) return; setPoBranch(auth.branchFilter ?? shopId); setF({ date: today(), expected: "", supplierId: "", supplierName: "", notes: "", discount: "0", tax: "15", lines: [] }); setPq(""); setPopen(false); setTouched(false); setEdit("new"); };
  const openEdit = (o: PurchaseOrder): void => {
    if (!can("edit") || !canEdit(o.status)) return;
    if ((recCount[o.id] ?? 0) > 0) { notify(t("This order has recorded receipts and cannot be edited. Cancel the receipts first.", "هذا الأمر عليه استلام مسجَّل فلا يُعدَّل. ألغِ الاستلام أولًا.")); return; }
    setF({ date: o.date, expected: o.expected_date ?? "", supplierId: o.party_id ?? "", supplierName: o.supplier_name ?? "", notes: o.notes ?? "", discount: String(o.discount_amount), tax: String(o.tax_rate),
      lines: o.items.map((i) => ({ key: nk(), product_id: i.product_id ?? "", code: i.code, name: i.name, qty: String(i.qty), cost: String(i.cost) })) }); setPq(""); setPopen(false); setTouched(false); setPoBranch(o.branch_id ?? auth.branchFilter ?? shopId); setEdit(o);
  };
  const items: POItem[] = useMemo(() => f.lines.map((l) => ({ product_id: l.product_id === "" ? null : l.product_id, code: l.code, name: l.name.trim(), qty: Number(l.qty) || 0, cost: Number(l.cost) || 0 })).filter((i) => i.name && i.qty > 0), [f.lines]);
  const tot = useMemo(() => computeTotals(items, Number(f.discount) || 0, Number(f.tax) || 0), [items, f.discount, f.tax]);
  const errs = validatePO({ items, supplierId: f.supplierId, supplierName: f.supplierName, date: f.date });
  const supName = f.supplierId === "" ? f.supplierName : suppliers.find((s) => s.id === f.supplierId)?.name ?? f.supplierName;
  const setLine = (key: number, p: Partial<Line>): void => setF((x) => ({ ...x, lines: x.lines.map((l) => (l.key === key ? { ...l, ...p } : l)) }));
  const hits = useMemo(() => filterPoProducts(products, pq, 30), [products, pq]);
  const addPick = (p: (typeof products)[number]): void => {
    const r = addPoLine(f.lines, p, nk()); setF((x) => ({ ...x, lines: r.lines })); setPq(""); setPopen(false); setPhi(0);
    window.setTimeout(() => { const el = qtyRefs.current[r.key]; if (el) { el.focus(); el.select(); } }, 0);
  };
  const onPickKey = (e: React.KeyboardEvent<HTMLInputElement>): void => {
    if (e.key === "ArrowDown") { e.preventDefault(); setPopen(true); setPhi((h) => Math.min(h + 1, Math.max(hits.length - 1, 0))); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setPhi((h) => Math.max(h - 1, 0)); }
    else if (e.key === "Enter") { e.preventDefault(); const p = hits[phi] ?? hits[0]; if (p) addPick(p); }
    else if (e.key === "Escape") { setPopen(false); }
  };

  const save = async (): Promise<void> => {
    if (!org || !edit || busy) return; setTouched(true); if (Object.keys(errs).length) return;
    const input: POInput = { branch_id: poBranch ?? shopId, date: f.date, expected_date: f.expected || null, party_id: f.supplierId === "" ? null : f.supplierId, supplier_name: supName || null, items, discount: tot.discount, tax_rate: Number(f.tax) || 0, notes: f.notes };
    setBusy(true); const r = edit === "new" ? await createPO(org.id, input) : await updatePO(edit.id, input); setBusy(false);
    if (!r.ok) { notify(r.error === PO_UNSUPPORTED ? t("Purchase orders are not enabled on the server yet. Ask the platform owner.", "أوامر الشراء غير مفعّلة على الخادم بعد. اطلب من صاحب المنصة.") : r.error); return; }
    notify(t("Saved.", "تم الحفظ.")); setEdit(null); void load();
  };
  const move = async (o: PurchaseOrder, to2: POStatus): Promise<void> => {
    if (!can("approve") || !canMove(o.status, to2)) return;
    if (to2 === "cancelled" && !await confirmAsync({ message: t(`Cancel ${poNumber(o)}?`, `إلغاء ${poNumber(o)}؟`) })) return;
    const r = await setPOStatus(o.id, to2); if (!r.ok) { notify(r.error); return; } void load();
  };
  /** فتح نموذج فاتورة مشتريات معبّأ من الأمر (للمراجعة؛ لا حفظ تلقائي). */
  const toInvoice = (o: PurchaseOrder): void => {
    if (!onNavigate || !can("create") || o.status !== "sent") return;
    if (!putHandoff(buildHandoff(o))) { notify(t("Could not hand the order over.", "تعذّر تمرير الأمر.")); return; }
    onNavigate("purchase-invoices");
  };
  const del = async (o: PurchaseOrder): Promise<void> => {
    if (!can("delete") || !canDelete(o.status)) return;
    if (!await confirmAsync({ message: t(`Delete ${poNumber(o)} permanently?`, `حذف ${poNumber(o)} نهائيًا؟`) })) return;
    const r = await deletePO(o.id); if (!r.ok) { notify(r.error); return; } void load();
  };

  const listSpec = (): TableSpec => ({ title: t("Purchase orders", "أوامر الشراء"), subtitle: `${org?.name ?? ""} — ${from} ${t("To", "إلى")} ${to}`,
    cols: [{ label: t("No.", "الرقم") }, { label: t("Date", "التاريخ") }, { label: t("Supplier", "المورد") }, { label: t("Status", "الحالة") }, { label: t("Total", "الإجمالي"), num: true }],
    rows: shown.map((o) => [poNumber(o), o.date, o.supplier_name || "—", t(STATUS_LABEL[o.status].en, STATUS_LABEL[o.status].ar), o.total]), totals: [t("Total", "الإجمالي"), "", "", "", shownTotal] });
  const po = async (): Promise<{ orgName: string; taxNumber: string | null; logoUrl: string | null; address: string | null }> => { const p = org ? await fetchPrintOrg(org.id, shopId).catch(() => null) : null; return { orgName: p?.name || org?.name || "", taxNumber: p?.tax_number ?? null, logoUrl: p?.logo_url ?? null, address: p?.address ?? null }; };
  const printList = async (): Promise<void> => { if (!printTable(listSpec(), { ...(await po()), dir, lang: isRTL ? "ar" : "en" })) notify(t("Allow pop-ups to print", "اسمح بالنوافذ المنبثقة للطباعة")); };
  const printOne = async (o: PurchaseOrder): Promise<void> => {
    const spec: TableSpec = { title: `${t("Purchase order", "أمر شراء")} ${poNumber(o)}`, subtitle: `${o.supplier_name ?? ""} — ${o.date}${o.expected_date ? ` — ${t("Expected", "المتوقع")} ${o.expected_date}` : ""}`,
      cols: [{ label: "#" }, { label: t("Code", "الكود") }, { label: t("Item", "الصنف") }, { label: t("Qty", "الكمية"), num: true }, { label: t("Cost", "التكلفة"), num: true }, { label: t("Value", "القيمة"), num: true }],
      rows: [...o.items.map((i, k) => [String(k + 1), i.code, i.name, i.qty, i.cost, Math.round(i.qty * i.cost * 100) / 100]), ["", "", t("Discount", "الخصم"), "", "", -o.discount_amount], ["", "", `${t("VAT", "الضريبة")} ${o.tax_rate}%`, "", "", o.tax_amount]], totals: ["", "", t("Total", "الإجمالي"), "", "", o.total] };
    if (!printTable(spec, { ...(await po()), dir, lang: isRTL ? "ar" : "en" })) notify(t("Allow pop-ups to print", "اسمح بالنوافذ المنبثقة للطباعة"));
  };

  return (
    <div className="space-y-4 p-4 md:p-6" dir={dir} data-testid="po-page">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div><h1 className="text-xl font-black text-slate-100">{t("Purchase orders", "أوامر الشراء")}</h1><p className="text-xs text-slate-400">{t("Orders sent to suppliers. They do not change stock or balances; receive goods with a purchase invoice.", "أوامر تُرسل للموردين. لا تغيّر المخزون ولا الأرصدة؛ الاستلام الفعلي بفاتورة مشتريات.")}</p></div>
        <div className="flex flex-wrap gap-2">
          {can("create") && <button type="button" className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 px-4 py-2 text-xs font-black text-white" onClick={openNew} data-testid="po-new"><Plus size={14} /> {t("New order", "أمر جديد")}</button>}
          <ActionMenu className="px-3 py-2" testId="po-actions" groups={[
            { id: "create", title: t("Create", "إنشاء"), items: [
              { id: "auto", label: t("Auto orders", "أوامر تلقائية"), icon: <Sparkles size={15} />, hidden: !(can("create") && org && (auth.branches?.length ?? 0) > 0), onSelect: () => setShowAuto(true) },
            ] },
            { id: "out", title: t("Export & print", "تصدير وطباعة"), items: [
              { id: "excel", label: "Excel", icon: <Download size={15} />, disabled: !shown.length || !can("export"), onSelect: () => exportXlsx(`purchase_orders_${from}_${to}.xlsx`, listSpec(), isRTL) },
              { id: "print", label: t("Print", "طباعة"), icon: <Printer size={15} />, disabled: !shown.length || !can("export"), onSelect: () => void printList() },
            ] },
          ]} />
        </div>
      </div>
      {unsupported && <div role="alert" className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-100" data-testid="po-unsupported">{t("Purchase orders are not enabled on the server yet. Ask the platform owner to apply the update.", "أوامر الشراء غير مفعّلة على الخادم بعد. اطلب من صاحب المنصة تطبيق التحديث.")}</div>}
      <div className="grid gap-2 sm:grid-cols-4">
        <div className="relative sm:col-span-2"><Search size={15} className="absolute top-3 start-3 text-slate-500" /><input className={`${INPUT} ps-9`} value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Search number, supplier, item, notes…", "ابحث بالرقم أو المورد أو الصنف أو الملاحظات…")} data-testid="po-search" /></div>
        <DatePicker value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} className={INPUT} /><DatePicker value={to} onChange={(e) => e.target.value && setTo(e.target.value)} className={INPUT} />
      </div>
      <div className="flex flex-wrap gap-1.5" role="tablist">
        {(["all", ...PO_STATUSES] as const).map((s) => <button key={s} type="button" role="tab" aria-selected={st === s} onClick={() => setSt(s)} className={`rounded-full border px-3 py-1 text-xs font-bold ${st === s ? "border-blue-400 bg-blue-500/20 text-blue-100" : "border-slate-700 bg-slate-900 text-slate-300"}`}>{s === "all" ? t("All", "الكل") : t(STATUS_LABEL[s].en, STATUS_LABEL[s].ar)}</button>)}
        <span className="ms-auto text-xs text-slate-400 self-center">{shown.length} · {t("Total", "الإجمالي")} <b className="tabular-nums text-slate-200" dir="ltr">{fmt(shownTotal)}</b></span>
      </div>
      {loading ? <p className="text-sm text-slate-400">{t("Loading…", "جارٍ التحميل…")}</p> : !shown.length ? <p className="py-10 text-center text-sm text-slate-400" data-testid="po-empty">{t("No purchase orders.", "لا أوامر شراء.")}</p> : (
        <div className="overflow-x-auto rounded-xl border border-slate-800"><table className="w-full text-sm"><thead className="bg-slate-900 text-xs text-slate-400"><tr>
          <th className="p-2.5 text-start">{t("No.", "الرقم")}</th><th className="p-2.5 text-start">{t("Date", "التاريخ")}</th><th className="p-2.5 text-start">{t("Supplier", "المورد")}</th><th className="p-2.5 text-center">{t("Items", "الأصناف")}</th><th className="p-2.5 text-end">{t("Total", "الإجمالي")}</th><th className="p-2.5 text-center">{t("Status", "الحالة")}</th><th className="p-2.5" /></tr></thead>
          <tbody>{shown.map((o) => (
            <tr key={o.id} className="border-t border-slate-800 hover:bg-slate-900/60" data-testid="po-row">
              <td className="p-2.5 font-bold tabular-nums" dir="ltr">{poNumber(o)}</td><td className="p-2.5 tabular-nums" dir="ltr">{o.date}</td><td className="p-2.5">{o.supplier_name || "—"}</td>
              <td className="p-2.5 text-center tabular-nums">{o.items.length}</td><td className="p-2.5 text-end font-bold tabular-nums" dir="ltr">{fmt(o.total)}</td>
              <td className="p-2.5 text-center"><span className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${BADGE[o.status]}`}>{t(STATUS_LABEL[o.status].en, STATUS_LABEL[o.status].ar)}</span></td>
              <td className="p-2.5"><div className="flex flex-wrap justify-end gap-1">
                <button type="button" className={BTN} onClick={() => void printOne(o)} title={t("Print", "طباعة")}><Printer size={13} /></button>
                {(o.status === "sent" || o.status === "received") && <button type="button" className={BTN} onClick={() => setMatchPo(o)} data-testid="po-match"><PackageCheck size={13} /> {t("Receiving", "الاستلام")}{(recCount[o.id] ?? 0) > 0 ? ` (${recCount[o.id]})` : ""}</button>}
                {can("edit") && canEdit(o.status) && (recCount[o.id] ?? 0) === 0 && <button type="button" className={BTN} onClick={() => openEdit(o)} data-testid="po-edit">{t("Edit", "تعديل")}</button>}
                {can("approve") && canMove(o.status, "sent") && <button type="button" className={BTN} onClick={() => void move(o, "sent")}>{t("Mark sent", "تم الإرسال")}</button>}
                {onNavigate && can("create") && o.status === "sent" && <button type="button" className={BTN} onClick={() => toInvoice(o)} data-testid="po-to-invoice">{t("Create purchase invoice", "إنشاء فاتورة مشتريات")}</button>}
                {can("approve") && canMove(o.status, "received") && <button type="button" className={BTN} onClick={() => void move(o, "received")}>{t("Mark received", "تم الاستلام")}</button>}
                {can("approve") && o.status === "cancelled" && <button type="button" className={BTN} onClick={() => void move(o, "draft")}>{t("Reopen", "إعادة فتح")}</button>}
                {can("approve") && canMove(o.status, "cancelled") && <button type="button" className={BTN} onClick={() => void move(o, "cancelled")}>{t("Cancel", "إلغاء")}</button>}
                {can("delete") && canDelete(o.status) && <button type="button" className={`${BTN} text-red-300`} onClick={() => void del(o)} aria-label={t("Delete", "حذف")}><Trash2 size={13} /></button>}
              </div></td></tr>))}</tbody></table></div>)}

      {matchPo && org && <PoMatchDialog po={matchPo} orgId={org.id} orgName={org.name} canReceive={can("create")} canCancel={can("delete")} onClose={() => setMatchPo(null)} onChanged={() => void load()} />}
      {showAuto && org && <AutoPODialog orgId={org.id} orgName={org.name} branches={auth.branches ?? []} poBranchId={auth.branchFilter ?? shopId} suppliers={suppliers.map((x) => ({ id: x.id, name: x.name }))} onClose={(created) => { setShowAuto(false); if (created) void load(); }} />}
      {edit && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true" data-testid="po-dialog">
          <div className="w-full max-w-4xl max-h-[92vh] overflow-y-auto rounded-2xl border border-slate-700 bg-slate-900 p-4 text-slate-100 shadow-2xl space-y-3">
            <div className="flex items-center justify-between"><h2 className="font-bold">{edit === "new" ? t("New purchase order", "أمر شراء جديد") : `${t("Edit", "تعديل")} ${poNumber(edit)}`}</h2><button type="button" className={BTN} onClick={() => setEdit(null)} aria-label={t("Close", "إغلاق")}><X size={14} /></button></div>
            <div className="grid gap-2 sm:grid-cols-3">
              <div className="sm:col-span-2"><label className="block text-[11px] font-bold text-slate-400 mb-1">{t("Supplier", "المورد")}</label>
                <SearchSelect<number> value={f.supplierId} onChange={(v) => setF({ ...f, supplierId: v === "" ? "" : Number(v) })} options={suppliers.map((s) => ({ value: s.id, label: s.name }))} emptyLabel={t("— Other / type a name —", "— آخر / اكتب اسمًا —")} searchPlaceholder={t("Search suppliers…", "ابحث في الموردين…")} ariaLabel={t("Supplier", "المورد")} testId="po-supplier" />
                {f.supplierId === "" && <input className={`${INPUT} mt-1.5`} value={f.supplierName} onChange={(e) => setF({ ...f, supplierName: e.target.value })} placeholder={t("Supplier name", "اسم المورد")} />}
                {touched && errs.supplier && <span role="alert" className="text-xs text-red-300">{t(errs.supplier.en, errs.supplier.ar)}</span>}</div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-1"><div><label className="block text-[11px] font-bold text-slate-400 mb-1">{t("Date", "التاريخ")}</label><DatePicker value={f.date} onChange={(e) => e.target.value && setF({ ...f, date: e.target.value })} className={INPUT} /></div>
                <div><label className="block text-[11px] font-bold text-slate-400 mb-1">{t("Expected delivery", "التسليم المتوقع")}</label><DatePicker value={f.expected} onChange={(e) => setF({ ...f, expected: e.target.value })} className={INPUT} /></div></div>
            </div>
            {(auth.branches?.length ?? 0) > 1 && <div className="sm:w-1/2"><label className="block text-[11px] font-bold text-slate-400 mb-1">{t("Branch (items are listed from it)", "الفرع (تُعرض أصنافه)")}</label>
              <SearchSelect<number> value={poBranch ?? ""} onChange={(v) => setPoBranch(v === "" ? null : Number(v))} options={(auth.branches ?? []).map((b) => ({ value: b.id, label: b.name }))} ariaLabel={t("Branch", "الفرع")} searchPlaceholder={t("Search branches…", "ابحث في الفروع…")} testId="po-branch" /></div>}
            <div className="rounded-xl border border-slate-800 p-2 space-y-2" data-testid="po-lines">
              <div className="relative">
                <Search size={14} className="pointer-events-none absolute top-3 text-slate-500 ltr:left-3 rtl:right-3" />
                <input ref={pqRef} data-testid="po-prod-search" className={`${INPUT} ltr:pl-9 rtl:pr-9`} value={pq} placeholder={t("Search items by name / code…", "ابحث عن صنف بالاسم / الكود…")} aria-label={t("Search items", "بحث الأصناف")}
                  onFocus={() => setPopen(true)} onBlur={() => window.setTimeout(() => setPopen(false), 150)} onChange={(e) => { setPq(e.target.value); setPopen(true); setPhi(0); }} onKeyDown={onPickKey} />
                {popen && pq.trim() && (
                  <div className="absolute z-30 mt-1 max-h-64 w-full overflow-y-auto rounded-xl border border-slate-700 bg-slate-900 shadow-2xl" data-testid="po-prod-list">
                    {!hits.length && <div className="p-3 text-center text-xs text-slate-500">{t("No matching items in this branch", "لا أصناف مطابقة في هذا الفرع")}</div>}
                    {hits.map((p, i) => (
                      <button type="button" key={p.id} onMouseDown={(e) => { e.preventDefault(); addPick(p); }} onMouseEnter={() => setPhi(i)} data-hi={i === phi ? "1" : undefined}
                        className={`flex w-full items-center justify-between gap-3 px-3 py-2 text-start text-xs ${i === phi ? "bg-blue-600 text-white" : "text-slate-200 hover:bg-slate-800"}`}>
                        <span className="min-w-0"><span className="block truncate font-bold">{p.name}</span><span className="block truncate opacity-70" dir="ltr">{p.code}</span></span>
                        <span className="shrink-0 tabular-nums" dir="ltr">{fmt(p.cost)}</span>
                      </button>))}
                  </div>)}
              </div>
              {!f.lines.length && <div className="rounded-lg border border-dashed border-slate-700 p-5 text-center text-sm text-slate-500" data-testid="po-empty">{t("No items yet — search above and press Enter to add.", "لا أصناف بعد — ابحث بالأعلى ثم Enter للإضافة.")}</div>}
              {f.lines.map((l) => (
                <div key={l.key} className="grid gap-1.5 sm:grid-cols-[1fr_90px_110px_36px] items-end">
                  <div><label className="block text-[11px] text-slate-400 mb-0.5">{t("Item", "الصنف")}</label>
                    {l.product_id !== "" ? <div className="rounded-lg border border-slate-800 bg-slate-950/50 px-2.5 py-2 text-sm font-semibold text-slate-100" data-testid="po-line-name"><span className="block truncate">{l.name}</span>{l.code && <span className="block truncate text-[11px] font-normal text-slate-400" dir="ltr">{l.code}</span>}</div>
                      : <input className={INPUT} value={l.name} onChange={(e) => setLine(l.key, { name: e.target.value })} placeholder={t("Item name", "اسم الصنف")} />}</div>
                  <div><label className="block text-[11px] text-slate-400 mb-0.5">{t("Qty", "الكمية")}</label><input ref={(el) => { qtyRefs.current[l.key] = el; }} className={INPUT} inputMode="decimal" dir="ltr" value={l.qty} onChange={(e) => setLine(l.key, { qty: e.target.value })} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); pqRef.current?.focus(); } }} /></div>
                  <div><label className="block text-[11px] text-slate-400 mb-0.5">{t("Cost", "التكلفة")}</label><input className={INPUT} inputMode="decimal" dir="ltr" value={l.cost} onChange={(e) => setLine(l.key, { cost: e.target.value })} /></div>
                  <button type="button" className={`${BTN} h-9 justify-center`} onClick={() => setF({ ...f, lines: f.lines.filter((x) => x.key !== l.key) })} aria-label={t("Remove line", "حذف السطر")}><Trash2 size={13} /></button>
                </div>))}
              {touched && errs.items && <div role="alert" className="text-xs text-red-300">{t(errs.items.en, errs.items.ar)}</div>}
            </div>
            <div className="grid gap-2 sm:grid-cols-3">
              <div className="sm:col-span-2"><label className="block text-[11px] font-bold text-slate-400 mb-1">{t("Notes", "ملاحظات")}</label><textarea className={INPUT} rows={3} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></div>
              <div className="space-y-1.5 text-sm">
                <div className="flex items-center justify-between gap-2"><span className="text-slate-400">{t("Discount", "الخصم")}</span><input className={`${INPUT} w-28`} inputMode="decimal" dir="ltr" value={f.discount} onChange={(e) => setF({ ...f, discount: e.target.value })} /></div>
                <div className="flex items-center justify-between gap-2"><span className="text-slate-400">{t("VAT %", "الضريبة %")}</span><input className={`${INPUT} w-28`} inputMode="decimal" dir="ltr" value={f.tax} onChange={(e) => setF({ ...f, tax: e.target.value })} /></div>
                <div className="flex justify-between"><span className="text-slate-400">{t("Subtotal", "المجموع")}</span><b className="tabular-nums" dir="ltr">{fmt(tot.subtotal)}</b></div>
                <div className="flex justify-between"><span className="text-slate-400">{t("VAT", "الضريبة")}</span><b className="tabular-nums" dir="ltr">{fmt(tot.tax)}</b></div>
                <div className="flex justify-between border-t border-slate-700 pt-1"><span>{t("Total", "الإجمالي")}</span><b className="tabular-nums" dir="ltr" data-testid="po-total">{fmt(tot.total)}</b></div>
              </div>
            </div>
            <div className="flex justify-end gap-2"><button type="button" className={BTN} onClick={() => setEdit(null)}>{t("Cancel", "إلغاء")}</button>
              <button type="button" disabled={busy} onClick={() => void save()} className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-40 px-5 py-2 text-sm font-black text-white" data-testid="po-save"><Save size={14} /> {busy ? "…" : t("Save", "حفظ")}</button></div>
          </div>
        </div>)}
    </div>
  );
}
