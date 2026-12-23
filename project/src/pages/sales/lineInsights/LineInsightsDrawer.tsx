// =============================================================
// LineInsightsDrawer.tsx — درج جانبي فوق فاتورة المبيعات (لا يغادر الصفحة ولا يمس الفاتورة): حركة الصنف، أسعار سابقة، الفروع الأخرى، البدائل، التكلفة والهامش.
// قراءة فقط. الإجراءان الوحيدان على الفاتورة: «استخدم هذا السعر» و«إضافة بديل» عبر دوال تمرّرها الصفحة.
// =============================================================
import { useBackClose } from "../../../components/navGuards";
import { useCallback, useEffect, useMemo, useState } from "react";
import { X } from "lucide-react";
import { useLang } from "../../../context/LanguageContext";
import * as DB from "../../lib/accountingDb";
import * as MAPI from "../../inventory/itemMovement/movementApi";
import { DEFAULT_LEDGER_FILTER, avgInboundCost, balanceByWarehouse, buildLedger, refLabel, staleness, typeLabel, type Move } from "../../inventory/itemMovement/movementLogic";
import { fetchOtherBranchStock } from "../otherBranchStock";
import type { BranchQty } from "../otherBranchStockLogic";
import { fetchSubstitutes } from "../substitutes";
import { REASON_TXT, type Substitute } from "../substitutesLogic";
import { fetchPriceHistory } from "./priceHistoryApi";
import { lastForParty, summarizePrices, type PricePoint } from "./priceHistoryLogic";
import { TAB_LABEL, type InsightTab } from "./insightsLogic";
import type { InvoiceLine, MarginLine } from "../salesInvoiceCalc";

const money = (n: number): string => (Math.round(n * 100) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const qf = (n: number): string => (Math.round(n * 1000) / 1000).toLocaleString("en-US", { maximumFractionDigits: 3 });
const BTN = "inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-bold bg-slate-800 text-slate-100 hover:bg-slate-700 disabled:opacity-40";
const KPI = "rounded-xl border border-slate-800 bg-slate-950/50 px-3 py-2 text-center";

type Props = {
  tab: InsightTab; tabs: InsightTab[]; onTab: (t: InsightTab) => void; onClose: () => void;
  line: InvoiceLine; margin: MarginLine | null; orgId: number; branchId: number | null; partyId: number | null; partyName: (id: number | null) => string;
  onUsePrice: (price: number) => void; onAddByCode: (code: string) => Promise<boolean>;
};

function Loading({ text }: { text: string }) { return <div className="py-8 text-center text-xs text-slate-500">{text}</div>; }

function MovementPane({ line, orgId }: { line: InvoiceLine; orgId: number }) {
  const { t, lang } = useLang(); const l2 = lang === "en" ? "en" : "ar";
  const [data, setData] = useState<{ moves: Move[]; qty: number; cost: number | null } | null>(null); const [err, setErr] = useState<string | null>(null);
  const [whs, setWhs] = useState<Map<number, string>>(new Map());
  useEffect(() => {
    let alive = true; setData(null); setErr(null);
    void (async () => {
      const [m, it, w] = await Promise.all([MAPI.fetchMoves(orgId, line.productId), MAPI.fetchItem(orgId, line.productId), DB.fetchWarehouses(orgId).catch(() => [])]);
      if (!alive) return;
      if (m.error) { setErr(m.error); return; }
      setWhs(new Map((w as { id: number; name: string }[]).map((x) => [Number(x.id), String(x.name)])));
      setData({ moves: m.rows, qty: it ? Number(it.quantity) || 0 : line.stock, cost: it && it.price != null ? Number(it.price) : null });
    })();
    return () => { alive = false; };
  }, [orgId, line.productId, line.stock]);
  const view = useMemo(() => {
    if (!data) return null;
    const led = buildLedger(data.moves, data.qty, DEFAULT_LEDGER_FILTER);
    const st = staleness(data.moves, [], data.qty, data.cost, new Date().toISOString().slice(0, 10));
    return { led, st, avg: avgInboundCost(data.moves), wh: balanceByWarehouse(data.moves), rows: [...led.rows].reverse().slice(0, 50) };
  }, [data]);
  if (err) return <div className="text-xs text-red-400" role="alert">{err}</div>;
  if (!data || !view) return <Loading text={t("Loading…", "جارٍ التحميل…")} />;
  return (
    <div className="space-y-3" data-testid="ins-movement">
      <div className="grid grid-cols-2 gap-2">
        <div className={KPI}><div className="text-[10px] text-slate-500 font-bold">{t("Current stock", "الرصيد الحالي")}</div><div className="font-black tabular-nums text-slate-100">{qf(data.qty)}</div></div>
        <div className={KPI}><div className="text-[10px] text-slate-500 font-bold">{t("Avg purchase cost", "متوسط تكلفة الشراء")}</div><div className="font-black tabular-nums text-slate-100">{view.avg == null ? "—" : money(view.avg)}</div></div>
        <div className={KPI}><div className="text-[10px] text-slate-500 font-bold">{t("Last sale", "آخر بيع")}</div><div className="font-black tabular-nums text-slate-100" dir="ltr">{view.st.lastSale ?? "—"}</div></div>
        <div className={KPI}><div className="text-[10px] text-slate-500 font-bold">{t("Last purchase", "آخر شراء")}</div><div className="font-black tabular-nums text-slate-100" dir="ltr">{view.st.lastPurchase ?? "—"}</div></div>
      </div>
      {view.wh.length > 0 && (
        <div data-testid="ins-wh"><div className="text-[11px] font-bold text-slate-400 mb-1">{t("Balance by warehouse (recorded moves)", "الرصيد حسب المخزن (الحركات المسجّلة)")}</div>
          <div className="flex flex-wrap gap-1.5">{view.wh.map((w) => <span key={String(w.warehouseId)} className="px-2 py-0.5 rounded bg-slate-800 text-[11px] text-slate-200">{w.warehouseId == null ? t("No warehouse", "بلا مخزن") : (whs.get(w.warehouseId) ?? `#${w.warehouseId}`)}: <b dir="ltr">{qf(w.qty)}</b></span>)}</div></div>
      )}
      <div className="text-[11px] font-bold text-slate-400">{t(`Latest ${view.rows.length} of ${view.led.allCount} moves`, `آخر ${view.rows.length} من ${view.led.allCount} حركة`)}</div>
      <div className="overflow-x-auto rounded-xl border border-slate-800">
        <table className="w-full text-[11px] text-slate-200">
          <thead className="bg-slate-800/60 text-slate-400"><tr><th className="p-1.5 text-start">{t("Date", "التاريخ")}</th><th className="p-1.5 text-start">{t("Type", "النوع")}</th><th className="p-1.5">{t("In", "وارد")}</th><th className="p-1.5">{t("Out", "صادر")}</th><th className="p-1.5">{t("Balance", "الرصيد")}</th><th className="p-1.5 text-start">{t("Ref", "المرجع")}</th></tr></thead>
          <tbody>
            {view.rows.map((r) => (<tr key={r.m.id} className="border-t border-slate-800">
              <td className="p-1.5 tabular-nums" dir="ltr">{r.date}</td><td className="p-1.5">{typeLabel(r.m.move_type, l2)}</td>
              <td className="p-1.5 text-center tabular-nums text-emerald-400">{r.inQty ? qf(r.inQty) : ""}</td><td className="p-1.5 text-center tabular-nums text-red-400">{r.outQty ? qf(r.outQty) : ""}</td>
              <td className="p-1.5 text-center tabular-nums font-bold">{qf(r.balance)}</td><td className="p-1.5 font-mono text-slate-400" dir="ltr">{refLabel(r.m)}</td></tr>))}
            {!view.rows.length && <tr><td colSpan={6} className="p-4 text-center text-slate-500">{t("No recorded moves.", "لا توجد حركات مسجّلة.")}</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="text-[11px] text-slate-500">{t("The full report (documents, charts, print) is under Inventory → Item movement.", "التقرير الكامل (المستندات والرسوم والطباعة) في المخزون ← حركة الصنف.")}</div>
    </div>
  );
}

function PricesPane({ line, orgId, partyId, partyName, onUsePrice }: Pick<Props, "line" | "orgId" | "partyId" | "partyName" | "onUsePrice">) {
  const { t } = useLang();
  const [pts, setPts] = useState<PricePoint[] | null>(null); const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let alive = true; setPts(null); setErr(null);
    void fetchPriceHistory(orgId, line.productId, line.code).then((r) => { if (!alive) return; if (r.error) setErr(r.error); else setPts(r.points); }).catch((e: unknown) => { if (alive) setErr(e instanceof Error ? e.message : String(e)); });
    return () => { alive = false; };
  }, [orgId, line.productId, line.code]);
  if (err) return <div className="text-xs text-red-400" role="alert">{err}</div>;
  if (!pts) return <Loading text={t("Loading…", "جارٍ التحميل…")} />;
  if (!pts.length) return <div className="py-8 text-center text-xs text-slate-500" data-testid="ins-prices-empty">{t("This item has not been sold on a posted invoice yet.", "لم يُبَع هذا الصنف في فاتورة مرحَّلة بعد.")}</div>;
  const s = summarizePrices(pts); const mine = lastForParty(pts, partyId);
  return (
    <div className="space-y-3" data-testid="ins-prices">
      {mine && (
        <div className="rounded-xl border border-blue-500/30 bg-blue-500/10 p-3 flex items-center justify-between gap-2" data-testid="ins-prices-mine">
          <div className="text-xs text-slate-200"><div className="font-bold text-blue-300">{t("Last price for this customer", "آخر سعر لهذا العميل")}</div><div>{partyName(partyId)} · <span dir="ltr">{mine.date}</span> · <b dir="ltr">{money(mine.unitPrice)}</b>{mine.discountPct > 0 ? <span className="text-slate-400"> ({t("disc.", "خصم")} {mine.discountPct}%)</span> : null}</div></div>
          <button className={BTN} onClick={() => onUsePrice(mine.unitPrice)} data-testid="ins-use-mine">{t("Use this price", "استخدم هذا السعر")}</button>
        </div>
      )}
      <div className="grid grid-cols-3 gap-2">
        <div className={KPI}><div className="text-[10px] text-slate-500 font-bold">{t("Lowest net", "الأدنى (صافي)")}</div><div className="font-black tabular-nums text-slate-100">{money(s.min)}</div></div>
        <div className={KPI}><div className="text-[10px] text-slate-500 font-bold">{t("Average", "المتوسط")}</div><div className="font-black tabular-nums text-slate-100">{money(s.avg)}</div></div>
        <div className={KPI}><div className="text-[10px] text-slate-500 font-bold">{t("Highest net", "الأعلى (صافي)")}</div><div className="font-black tabular-nums text-slate-100">{money(s.max)}</div></div>
      </div>
      <div className="overflow-x-auto rounded-xl border border-slate-800">
        <table className="w-full text-[11px] text-slate-200">
          <thead className="bg-slate-800/60 text-slate-400"><tr><th className="p-1.5 text-start">{t("Date", "التاريخ")}</th><th className="p-1.5 text-start">{t("Customer", "العميل")}</th><th className="p-1.5">{t("Qty", "الكمية")}</th><th className="p-1.5">{t("Price", "السعر")}</th><th className="p-1.5">{t("Disc.", "خصم")}</th><th className="p-1.5 w-20" /></tr></thead>
          <tbody>{pts.slice(0, 8).map((p) => (
            <tr key={`${p.invoiceId}-${p.unitPrice}-${p.qty}`} className={`border-t border-slate-800 ${partyId != null && p.partyId === partyId ? "bg-blue-500/5" : ""}`}>
              <td className="p-1.5 tabular-nums" dir="ltr">{p.date}</td><td className="p-1.5">{p.partyId == null ? t("Walk-in", "عميل نقدي") : partyName(p.partyId)}</td>
              <td className="p-1.5 text-center tabular-nums">{qf(p.qty)}</td><td className="p-1.5 text-center tabular-nums font-bold">{money(p.unitPrice)}</td><td className="p-1.5 text-center tabular-nums">{p.discountPct ? `${p.discountPct}%` : "—"}</td>
              <td className="p-1.5"><button className={BTN} onClick={() => onUsePrice(p.unitPrice)} data-testid="ins-use-price">{t("Use", "استخدم")}</button></td></tr>))}</tbody>
        </table>
      </div>
      <div className="text-[11px] text-slate-500">{t("Prices are the list price before discount, from posted invoices of this company. Using a price changes only this line's price.", "الأسعار هي سعر القائمة قبل الخصم من فواتير المنشأة المرحَّلة. استخدام السعر يغيّر سعر هذا السطر فقط.")}</div>
    </div>
  );
}

function BranchesPane({ line, orgId, branchId }: Pick<Props, "line" | "orgId" | "branchId">) {
  const { t } = useLang();
  const [st, setSt] = useState<{ list: BranchQty[]; total: number } | null>(null);
  useEffect(() => { let alive = true; setSt(null); void fetchOtherBranchStock(orgId, branchId, line.code).then((r) => { if (alive) setSt(r); }).catch(() => { if (alive) setSt({ list: [], total: 0 }); }); return () => { alive = false; }; }, [orgId, branchId, line.code]);
  if (!st) return <Loading text={t("Checking other branches…", "جارٍ فحص الفروع الأخرى…")} />;
  if (!st.list.length) return <div className="py-8 text-center text-xs text-slate-500" data-testid="ins-br-none">{t("Not available in other branches.", "غير متوفر في الفروع الأخرى.")}</div>;
  return (
    <div className="space-y-2" data-testid="ins-branches">
      <ul className="space-y-1.5">{st.list.map((b) => <li key={b.branchId} className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/40 px-3 py-2 text-xs text-slate-200"><span>{b.name}</span><b className="tabular-nums" dir="ltr">{qf(b.qty)}</b></li>)}</ul>
      <div className="text-xs text-slate-400">{t("Total in other branches", "الإجمالي في الفروع الأخرى")}: <b dir="ltr">{qf(st.total)}</b> — {t("bring it with Branch Transfer.", "يمكن جلبه عبر «التحويل بين الفروع».")}</div>
    </div>
  );
}

function AlternativesPane({ line, branchId, onAddByCode }: Pick<Props, "line" | "branchId" | "onAddByCode">) {
  const { t, lang } = useLang(); const l2 = lang === "en" ? "en" : "ar";
  const [list, setList] = useState<Substitute[] | null>(null); const [busy, setBusy] = useState<string | null>(null); const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => { let alive = true; setList(null); void fetchSubstitutes(branchId, line.code, 8).then((r) => { if (alive) setList(r); }).catch(() => { if (alive) setList([]); }); return () => { alive = false; }; }, [branchId, line.code]);
  const add = useCallback(async (code: string) => { setBusy(code); setMsg(null); const ok = await onAddByCode(code); setBusy(null); setMsg(ok ? t("Added to the invoice.", "تمت الإضافة للفاتورة.") : t("Could not add this item (out of stock or not in the selected warehouse).", "تعذّرت إضافة الصنف (نفد أو ليس في المستودع المحدد).")); }, [onAddByCode, t]);
  if (!list) return <Loading text={t("Loading…", "جارٍ التحميل…")} />;
  if (!list.length) return <div className="py-8 text-center text-xs text-slate-500" data-testid="ins-alt-none">{t("No available alternatives.", "لا توجد بدائل متوفرة.")}</div>;
  return (
    <div className="space-y-2" data-testid="ins-alternatives">
      <ul className="space-y-1.5">{list.map((s) => (
        <li key={s.product.id} className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/40 px-3 py-2">
          <div className="min-w-0 text-xs text-slate-200"><div className="font-semibold truncate">{s.product.name}</div><div className="text-[11px] text-slate-400"><span dir="ltr" className="font-mono">{s.product.code}</span> · {t("Stock", "المتاح")} <b dir="ltr">{qf(s.product.qty)}</b> · {money(s.product.price)} · <span className="text-violet-300">{REASON_TXT[s.reason][l2]}</span></div></div>
          <button className={BTN} disabled={busy != null} onClick={() => void add(s.product.code)} data-testid="ins-add-alt">{t("Add", "إضافة")}</button>
        </li>))}</ul>
      {msg && <div role="status" className="text-xs text-slate-300">{msg}</div>}
    </div>
  );
}

function CostPane({ line, margin }: Pick<Props, "line" | "margin">) {
  const { t } = useLang();
  if (!margin) return <Loading text="—" />;
  return (
    <div className="space-y-3" data-testid="ins-cost">
      <div className="grid grid-cols-2 gap-2">
        <div className={KPI}><div className="text-[10px] text-slate-500 font-bold">{t("Unit cost (weighted avg)", "تكلفة الوحدة (متوسط مرجّح)")}</div><div className="font-black tabular-nums text-slate-100">{money(line.cost)}</div></div>
        <div className={KPI}><div className="text-[10px] text-slate-500 font-bold">{t("Line cost", "تكلفة السطر")}</div><div className="font-black tabular-nums text-slate-100">{money(margin.cost)}</div></div>
        <div className={KPI}><div className="text-[10px] text-slate-500 font-bold">{t("Line sales (net)", "مبيعات السطر (صافي)")}</div><div className="font-black tabular-nums text-slate-100">{money(margin.sales)}</div></div>
        <div className={KPI}><div className="text-[10px] text-slate-500 font-bold">{t("Profit / margin", "الربح / الهامش")}</div><div className={`font-black tabular-nums ${margin.profit < 0 ? "text-red-400" : "text-sky-300"}`} dir="ltr">{money(margin.profit)} · {margin.pct == null ? "—" : `${margin.pct}%`}</div></div>
      </div>
      {margin.profit < 0 && <div className="text-xs text-amber-300" role="status">{t("This line is priced below cost.", "هذا السطر مسعَّر بأقل من التكلفة.")}</div>}
    </div>
  );
}

export default function LineInsightsDrawer(P: Props) {
  useBackClose(P.onClose);
  const { t, lang } = useLang(); const l2 = lang === "en" ? "en" : "ar";
  const { onClose } = P;
  useEffect(() => { const k = (e: KeyboardEvent): void => { if (e.key === "Escape") onClose(); }; document.addEventListener("keydown", k); return () => document.removeEventListener("keydown", k); }, [onClose]);
  return (
    <div className="fixed inset-0 z-50" data-testid="line-drawer">
      <div className="absolute inset-0 bg-black/50" onClick={P.onClose} aria-hidden="true" />
      <aside role="dialog" aria-modal="true" aria-label={t("Item details", "تفاصيل الصنف")}
        className="absolute inset-x-0 bottom-0 max-h-[88vh] rounded-t-2xl sm:inset-y-0 sm:bottom-auto sm:max-h-none sm:rounded-none sm:rounded-e-2xl sm:left-0 sm:right-auto sm:w-[480px] bg-slate-900 border border-slate-700 flex flex-col">
        <div className="flex items-start justify-between gap-2 p-4 border-b border-slate-800">
          <div className="min-w-0"><div className="text-sm font-black text-slate-100 truncate">{P.line.name}</div><div className="text-[11px] text-slate-400"><span dir="ltr" className="font-mono">{P.line.code ?? "—"}</span> · {t("Stock", "المتاح")}: <b dir="ltr">{P.line.stock}</b></div></div>
          <button className={BTN} onClick={P.onClose} aria-label={t("Close", "إغلاق")} data-testid="line-drawer-close"><X size={14} /></button>
        </div>
        <div className="flex gap-1.5 flex-wrap px-4 pt-3" role="tablist">
          {P.tabs.map((x) => <button key={x} role="tab" aria-selected={P.tab === x} onClick={() => P.onTab(x)} data-testid={`ins-tab-${x}`} className={`rounded-lg px-3 py-1.5 text-xs font-bold ${P.tab === x ? "bg-blue-600 text-white" : "bg-slate-800 text-slate-200 hover:bg-slate-700"}`}>{TAB_LABEL[x][l2]}</button>)}
        </div>
        <div className="p-4 overflow-y-auto flex-1">
          {P.tab === "movement" && <MovementPane line={P.line} orgId={P.orgId} />}
          {P.tab === "prices" && <PricesPane line={P.line} orgId={P.orgId} partyId={P.partyId} partyName={P.partyName} onUsePrice={P.onUsePrice} />}
          {P.tab === "branches" && <BranchesPane line={P.line} orgId={P.orgId} branchId={P.branchId} />}
          {P.tab === "alternatives" && <AlternativesPane line={P.line} branchId={P.branchId} onAddByCode={P.onAddByCode} />}
          {P.tab === "cost" && <CostPane line={P.line} margin={P.margin} />}
        </div>
      </aside>
    </div>
  );
}
