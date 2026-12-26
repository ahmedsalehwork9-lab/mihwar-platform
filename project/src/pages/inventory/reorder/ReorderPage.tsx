// =============================================================
// src/pages/inventory/reorder/ReorderPage.tsx — اقتراحات إعادة الطلب (شراء/تحويل) حسب الحركة، مع استبعاد الراكد.
// عرض واقتراح فقط: لا ينشئ أوامر ولا يغيّر مخزونًا. عربي/إنجليزي، بحث ذكي، وضوح في الوضعين.
// =============================================================
import { useCallback, useEffect, useMemo, useState } from "react";
import * as XLSX from "xlsx";
import { Download, RefreshCw, ArrowLeftRight, ShoppingCart, Send } from "lucide-react";
import { useAuth } from "../../../context/AuthContext";
import { useLang } from "../../../context/LanguageContext";
import SearchSelect from "../../../components/ui/SearchSelect";
import ActionMenu from "../../../components/ui/ActionMenu";
import PurchaseOrderDialog from "./PurchaseOrderDialog";
import CreateRequestDialog from "./CreateRequestDialog";
import RequestsPanel from "./RequestsPanel";
import { draftFromSuggestions } from "./requestsLogic";
import { buildPOLines } from "./purchaseOrderLogic";
import * as DB from "../../lib/accountingDb";
import { smartMatch } from "../../lib/smartSearch";
import { fetchSalesAgg, fetchStockRows } from "./reorderApi";
import { resolveOrgBranches, type OrgBranch } from "../quality/orgScope";
import { DEFAULT_PARAMS, computeSuggestions, type Params, type Result, type Suggestion, type Urgency } from "./reorderLogic";

const CARD = "rounded-2xl border border-slate-800 bg-slate-900/60";
const INPUT = "w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100";
const BTN = "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold bg-slate-800 text-slate-100 hover:bg-slate-700 disabled:opacity-40";
const URG: Record<Urgency, { ar: string; en: string; tone: string }> = {
  out: { ar: "نفد", en: "Out", tone: "bg-red-500/20 text-red-300" },
  critical: { ar: "حرج", en: "Critical", tone: "bg-amber-500/20 text-amber-300" },
  low: { ar: "منخفض", en: "Low", tone: "bg-sky-500/20 text-sky-300" },
};
const ymd = (d: Date): string => d.toISOString().slice(0, 10);
const q3 = (n: number): string => (Math.round(n * 1000) / 1000).toLocaleString("en-US", { maximumFractionDigits: 3 });

export default function ReorderPage({ onNavigate }: { onNavigate?: (p: string) => void }) {
  const { t, lang } = useLang();
  const l2 = lang === "en" ? "en" : "ar";
  const auth = useAuth() as unknown as { ownedShopId: number | null; user: { id: string } | null; can: (page: string, action: "create" | "approve") => boolean };
  const canCreate = auth.can("reorder", "create"); const canApprove = auth.can("reorder", "approve");
  const [branches, setBranches] = useState<OrgBranch[]>([]); // فروع المنشأة النشطة الفعّالة فقط (مدير المنصة يرى كل المتاجر في my_branches)
  const names = useMemo(() => new Map(branches.map((b) => [b.id, b.name])), [branches]);
  const [params, setParams] = useState<Params>(DEFAULT_PARAMS);
  const [res, setRes] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState<string | null>(null);
  const [branch, setBranch] = useState<number | null>(null); const [q, setQ] = useState(""); const [urg, setUrg] = useState<"all" | Urgency>("all");
  const [act, setAct] = useState<"all" | "buy" | "transfer">("all");
  const [orgId, setOrgId] = useState(0); const [orgName, setOrgName] = useState(""); const [sel, setSel] = useState<Set<string>>(new Set()); const [showPO, setShowPO] = useState(false);
  const [tab, setTab] = useState<"suggestions" | "requests">(() => { try { if (sessionStorage.getItem("mihwar_reorder_tab") === "requests") { sessionStorage.removeItem("mihwar_reorder_tab"); return "requests"; } } catch { /* ignore */ } return "suggestions"; });
  const [showReq, setShowReq] = useState(false); const [reqKey, setReqKey] = useState(0); const [reqPending, setReqPending] = useState<number | null>(null); const [sent, setSent] = useState<string | null>(null);
  const [suppliers, setSuppliers] = useState<{ id: number; name: string; phone: string | null }[]>([]);

  const load = useCallback(async () => {
    setBusy(true); setMsg(null);
    const sc = await resolveOrgBranches(auth.ownedShopId);
    if (sc.error) { setBranches([]); setRes(null); setMsg(sc.error === "no_active_branch" || sc.error === "no_org" ? t("Pick an active branch of your company first.", "اختر أولًا فرعًا نشطًا من منشأتك.") : sc.error); setBusy(false); return; }
    setBranches(sc.branches); const ids = sc.branches.map((b) => b.id); if (!ids.length) { setRes(null); setBusy(false); return; }
    const st = await fetchStockRows(ids); if (st.error) setMsg(st.error);
    const codeOf = new Map(st.rows.map((r) => [r.productId, r.code] as const));
    const orgId = sc.orgId; setOrgId(orgId); setSel(new Set()); void DB.getOrgForBranch(auth.ownedShopId).then((o) => setOrgName(o?.name ?? "")).catch(() => setOrgName(""));
    if (orgId) void DB.fetchParties(orgId, "supplier").then((ps) => setSuppliers(ps.filter((p) => p.is_active !== false).map((p) => ({ id: p.id, name: p.name, phone: p.phone })))).catch(() => setSuppliers([]));
    const since = ymd(new Date(Date.now() - params.days * 86400000));
    const sa = orgId ? await fetchSalesAgg(orgId, since, codeOf) : { agg: new Map(), error: null };
    if (sa.error) setMsg(sa.error);
    setRes(computeSuggestions(st.rows, sa.agg, ymd(new Date()), params)); setBusy(false);
  }, [auth.ownedShopId, params]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [auth.ownedShopId]);

  const shown = useMemo(() => (res?.suggestions ?? []).filter((s) => (branch == null || s.branchId === branch) && (urg === "all" || s.urgency === urg)
    && (act === "all" || (act === "buy" ? s.buyQty > 0 : s.transfers.length > 0)) && smartMatch(q, s.code, s.name, names.get(s.branchId) ?? "")), [res, branch, urg, act, q, names]);
  const tot = useMemo(() => ({ buy: shown.reduce((a, s) => a + s.buyValue, 0), tr: shown.filter((s) => s.transfers.length).length, bq: shown.filter((s) => s.buyQty > 0).length }), [shown]);
  const trText = (s: Suggestion): string => s.transfers.map((x) => `${names.get(x.fromBranch) ?? `#${x.fromBranch}`}: ${q3(x.qty)}`).join("، ");

  const key = (s: Suggestion): string => `${s.branchId}-${s.productId}`;
  const buyShown = useMemo(() => shown.filter((s) => s.buyQty > 0), [shown]);
  const allSel = buyShown.length > 0 && buyShown.every((s) => sel.has(key(s)));
  const toggleAll = (): void => setSel((p) => { const n = new Set(p); if (allSel) buyShown.forEach((s) => n.delete(key(s))); else buyShown.forEach((s) => n.add(key(s))); return n; });
  const toggle = (s: Suggestion): void => setSel((p) => { const n = new Set(p); if (n.has(key(s))) n.delete(key(s)); else n.add(key(s)); return n; });
  const poLines = useMemo(() => buildPOLines((res?.suggestions ?? []).filter((s) => sel.has(key(s)))), [res, sel]); // eslint-disable-line react-hooks/exhaustive-deps
  const reqLines = useMemo(() => (branch != null ? draftFromSuggestions(shown, branch) : []), [shown, branch]);
  const exportXlsx = () => {
    const head = [t("Item code", "الكود"), t("Item", "الصنف"), t("Branch", "الفرع"), t("Stock", "الرصيد"), t("Daily sales", "متوسط البيع اليومي"), t("Days left", "أيام الكفاية"), t("Need", "المطلوب"), t("Transfer from", "تحويل من"), t("Buy qty", "شراء"), t("Buy value", "قيمة الشراء")];
    const body = shown.map((s) => [s.code, s.name, names.get(s.branchId) ?? "", s.qty, s.daily, s.daysLeft ?? "", s.need, trText(s), s.buyQty, s.buyValue]);
    const ws = XLSX.utils.aoa_to_sheet([head, ...body]); const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, t("Reorder", "إعادة الطلب")); XLSX.writeFile(wb, `reorder-suggestions-${ymd(new Date())}.xlsx`);
  };
  const num = (k: keyof Params, v: string) => { const x = Math.floor(Number(v)); if (Number.isFinite(x) && x >= 1 && x <= 365) setParams((p) => ({ ...p, [k]: x })); };

  return (
    <div className="space-y-4 p-4 md:p-6" data-testid="reorder-page">
      <div><h1 className="text-xl font-black text-slate-100">{t("Reorder suggestions", "اقتراحات إعادة الطلب")}</h1>
        <p className="text-xs text-slate-400">{t("Based on actual sales movement; stagnant items are excluded. Transfers are suggested before purchases.", "تعتمد على حركة المبيعات الفعلية، وتستبعد الراكد، وتقترح التحويل من فرع آخر قبل الشراء.")}</p></div>
      <div className="flex gap-2" role="tablist" data-testid="ro-tabs">
        <button role="tab" aria-selected={tab === "suggestions"} className={`${BTN} ${tab === "suggestions" ? "!bg-blue-600" : ""}`} onClick={() => setTab("suggestions")} data-testid="ro-tab-suggestions">{t("Suggestions", "الاقتراحات")}</button>
        <button role="tab" aria-selected={tab === "requests"} className={`${BTN} ${tab === "requests" ? "!bg-blue-600" : ""}`} onClick={() => setTab("requests")} data-testid="ro-tab-requests">{t("Branch requests", "طلبات الفروع")}{reqPending ? ` (${reqPending})` : ""}</button>
      </div>
      {sent && <div role="status" data-testid="ro-sent" className="text-xs text-emerald-300">{t(`Request ${sent} sent for approval.`, `تم إرسال الطلب ${sent} للاعتماد.`)}</div>}
      {tab === "requests" && orgId > 0 && <div className={`${CARD} p-4`}><RequestsPanel orgId={orgId} branches={branches} uid={auth.user?.id ?? null} canCreate={canCreate} canApprove={canApprove} reloadKey={reqKey} onChanged={setReqPending} /></div>}
      {tab === "suggestions" && <div className={`${CARD} p-4 space-y-3`}>
        <div className="grid grid-cols-2 md:grid-cols-5 gap-2 items-end">
          {([["days", t("Sales window (days)", "فترة المبيعات (يوم)")], ["stagnantDays", t("Stagnant after (days)", "راكد بعد (يوم)")], ["leadDays", t("Lead time (days)", "مدة التوريد (يوم)")], ["coverDays", t("Cover (days)", "تغطية مطلوبة (يوم)")]] as [keyof Params, string][]).map(([k, label]) => (
            <label key={k} className="text-[11px] text-slate-400 font-bold">{label}<input type="number" min={1} max={365} className={INPUT} value={params[k]} onChange={(e) => num(k, e.target.value)} data-testid={`ro-${k}`} /></label>))}
          <button className={BTN} onClick={() => void load()} disabled={busy} data-testid="ro-run"><RefreshCw size={13} className={busy ? "animate-spin" : ""} />{t("Recalculate", "إعادة الحساب")}</button>
        </div>
        <div className="flex gap-2 flex-wrap items-center">
          <input className={`${INPUT} md:max-w-xs`} placeholder={t("Search code, item, branch…", "ابحث بالكود أو الصنف أو الفرع…")} value={q} onChange={(e) => setQ(e.target.value)} data-testid="ro-search" />
          <div className="w-48"><SearchSelect<number> value={branch ?? ""} onChange={(v) => setBranch(v === "" ? null : Number(v))} options={branches.map((b) => ({ value: b.id, label: b.name }))} emptyLabel={t("All branches", "كل الفروع")} className={`${INPUT} flex items-center`} /></div>
          {(["all", "out", "critical", "low"] as const).map((x) => <button key={x} className={`${BTN} ${urg === x ? "!bg-blue-600" : ""}`} onClick={() => setUrg(x)}>{x === "all" ? t("All", "الكل") : URG[x][l2]}</button>)}
          {(["all", "buy", "transfer"] as const).map((x) => <button key={x} className={`${BTN} ${act === x ? "!bg-emerald-600" : ""}`} onClick={() => setAct(x)}>{x === "all" ? t("Any action", "أي إجراء") : x === "buy" ? t("Buy", "شراء") : t("Transfer", "تحويل")}</button>)}
          <button className={BTN} onClick={() => setShowPO(true)} disabled={!poLines.length} data-testid="ro-po"><ShoppingCart size={13} />{t("Create purchase order", "إنشاء أمر شراء")} ({poLines.length})</button>
          {canCreate && <button className={BTN} onClick={() => { setSent(null); setShowReq(true); }} disabled={!reqLines.length} title={branch == null ? t("Pick a branch first", "اختر فرعًا أولًا") : undefined} data-testid="ro-request"><Send size={13} />{t("Send branch request", "إرسال طلب للفرع")}{reqLines.length ? ` (${reqLines.length})` : ""}</button>}
          <ActionMenu className="px-3 py-2" testId="ro-actions" groups={[
            { id: "buy", title: t("Purchasing", "الشراء"), items: [
              { id: "auto", label: t("Auto purchase orders", "أوامر شراء تلقائية"), icon: <ShoppingCart size={15} />, onSelect: () => { try { sessionStorage.setItem("mihwar_po_auto_open", "1"); } catch { /* ignore */ } onNavigate?.("purchase-orders"); } },
              { id: "transfer", label: t("Branch transfer", "تحويل بين الفروع"), icon: <ArrowLeftRight size={15} />, onSelect: () => onNavigate?.("branch-transfer") },
            ] },
            { id: "out", title: t("Export", "تصدير"), items: [
              { id: "export", label: t("Export Excel", "تصدير Excel"), icon: <Download size={15} />, disabled: !shown.length, onSelect: exportXlsx },
            ] },
          ]} />
        </div>
        {msg && <div className="text-xs text-amber-300">{msg}</div>}
        <div className="grid grid-cols-2 md:grid-cols-5 gap-2 text-center" data-testid="ro-kpis">
          {([[t("Suggestions", "الاقتراحات"), String(shown.length)], [t("Via transfer", "عبر تحويل"), String(tot.tr)], [t("To purchase", "للشراء"), String(tot.bq)], [t("Purchase value", "قيمة الشراء"), q3(tot.buy)], [t("Stagnant (excluded)", "راكد (مستبعد)"), String(res?.stagnant ?? 0)]] as [string, string][]).map(([k, v], i) => (
            <div key={i} className="rounded-xl border border-slate-800 bg-slate-950/50 py-2"><div className="text-[10px] text-slate-500 font-bold">{k}</div><div className="font-black tabular-nums text-slate-100">{v}</div></div>))}
        </div>
        <div className="overflow-x-auto rounded-xl border border-slate-800">
          <table className="w-full text-xs text-slate-200">
            <thead className="bg-slate-800/60 text-slate-400"><tr><th className="p-2 w-8"><input type="checkbox" className="accent-blue-500" checked={allSel} onChange={toggleAll} disabled={!buyShown.length} aria-label={t("Select all", "تحديد الكل")} data-testid="ro-sel-all" /></th>{[t("Status", "الحالة"), t("Item", "الصنف"), t("Branch", "الفرع"), t("Stock", "الرصيد"), t("Daily", "يوميًا"), t("Days left", "أيام الكفاية"), t("Need", "المطلوب"), t("Transfer from", "تحويل من"), t("Buy", "شراء"), t("Value", "القيمة")].map((h, i) => <th key={i} className="p-2 text-start font-bold whitespace-nowrap">{h}</th>)}</tr></thead>
            <tbody>
              {busy && <tr><td colSpan={11} className="p-6 text-center text-slate-500">{t("Calculating…", "جارٍ الحساب…")}</td></tr>}
              {!busy && !shown.length && <tr><td colSpan={11} className="p-6 text-center text-slate-500" data-testid="ro-empty">{t("No reorder needs right now.", "لا توجد احتياجات إعادة طلب حاليًا.")}</td></tr>}
              {shown.slice(0, 500).map((s) => (
                <tr key={`${s.branchId}-${s.productId}`} className="border-t border-slate-800">
                  <td className="p-2">{s.buyQty > 0 && <input type="checkbox" className="accent-blue-500" checked={sel.has(key(s))} onChange={() => toggle(s)} data-testid="ro-sel" aria-label={t("Select", "تحديد")} />}</td>
                  <td className="p-2"><span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${URG[s.urgency].tone}`}>{URG[s.urgency][l2]}</span></td>
                  <td className="p-2"><span className="font-mono text-slate-400" dir="ltr">{s.code}</span> {s.name}</td><td className="p-2">{names.get(s.branchId) ?? s.branchId}</td>
                  <td className="p-2 tabular-nums font-bold">{q3(s.qty)}</td><td className="p-2 tabular-nums">{q3(s.daily)}</td><td className="p-2 tabular-nums">{s.daysLeft == null ? "—" : q3(s.daysLeft)}</td>
                  <td className="p-2 tabular-nums">{q3(s.need)}</td><td className="p-2 text-sky-300">{trText(s) || "—"}</td>
                  <td className="p-2 tabular-nums font-bold">{s.buyQty > 0 ? q3(s.buyQty) : "—"}</td><td className="p-2 tabular-nums">{s.buyQty > 0 ? q3(s.buyValue) : "—"}</td>
                </tr>))}
            </tbody>
          </table>
        </div>
        {shown.length > 500 && <div className="text-[11px] text-slate-500">{t("Showing the first 500 — export Excel for all.", "تُعرض أول 500 — صدّر Excel للكل.")}</div>}
      </div>}
      {showReq && orgId > 0 && branch != null && <CreateRequestDialog orgId={orgId} branchId={branch} branchName={names.get(branch) ?? `#${branch}`} lines={reqLines} onClose={() => setShowReq(false)} onSent={(label) => { setShowReq(false); setSent(label); setReqKey((k) => k + 1); setTab("requests"); }} />}
      {showPO && orgId > 0 && <PurchaseOrderDialog lines={poLines} branchName={(id) => names.get(id) ?? `#${id}`} orgId={orgId} shopId={auth.ownedShopId} orgName={orgName} suppliers={suppliers} onClose={() => setShowPO(false)} />}
    </div>
  );
}
