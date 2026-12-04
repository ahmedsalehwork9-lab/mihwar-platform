// =============================================================
// src/pages/purchases/landed/LandedCostPage.tsx — حاسبة تكلفة الاستيراد (Landed Cost).
// تحسب أثر الشحن/الجمارك/المصاريف الأخرى على تكلفة وحدة كل صنف في فاتورة مشتريات.
// عرض وحساب فقط: لا تغيّر مخزونًا ولا تكلفة ولا قيودًا. عربي/إنجليزي، بحث ذكي، وضوح في الوضعين.
// =============================================================
import { useEffect, useMemo, useState } from "react";
import * as XLSX from "xlsx";
import { Download, Plus, Trash2 } from "lucide-react";
import { useAuth } from "../../../context/AuthContext";
import { useLang } from "../../../context/LanguageContext";
import * as DB from "../../lib/accountingDb";
import type { GLPurchaseInvoice } from "../../lib/accountingDb";
import DatePicker from "../../../components/ui/DatePicker";
import SearchSelect from "../../../components/ui/SearchSelect";
import { smartMatch } from "../../lib/smartSearch";
import { computeLanded, type Basis, type ExtraCost, type LcItem } from "./landedCostLogic";

const CARD = "rounded-2xl border border-slate-800 bg-slate-900/60";
const INPUT = "w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100";
const BTN = "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold bg-slate-800 text-slate-100 hover:bg-slate-700 disabled:opacity-40";
const ymd = (d: Date): string => d.toISOString().slice(0, 10);
const n2 = (n: number): string => (Math.round(n * 100) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
let seq = 0;
const newCost = (label = ""): ExtraCost => ({ id: `c${++seq}`, label, amount: 0, basis: "value" });

export default function LandedCostPage() {
  const { t, lang } = useLang();
  const l2 = lang === "en" ? "en" : "ar";
  const { ownedShopId } = (useAuth() as unknown as { ownedShopId: number | null }) ?? { ownedShopId: null };
  const [list, setList] = useState<GLPurchaseInvoice[]>([]);
  const [busy, setBusy] = useState(true);
  const [from, setFrom] = useState(ymd(new Date(Date.now() - 90 * 86400000)));
  const [to, setTo] = useState(ymd(new Date()));
  const [invId, setInvId] = useState<string>("");
  const [costs, setCosts] = useState<ExtraCost[]>([newCost()]);
  const [q, setQ] = useState("");

  useEffect(() => {
    let alive = true;
    (async () => {
      setBusy(true);
      const o = await DB.getOrgForBranch(ownedShopId ?? null);
      const inv = o ? await DB.fetchPurchaseInvoices(o.id, from, to, ownedShopId ? Number(ownedShopId) : null) : [];
      if (alive) { setList(inv.filter((i) => i.purchase_kind === "inventory")); setBusy(false); }
    })();
    return () => { alive = false; };
  }, [ownedShopId, from, to]);

  const inv = useMemo(() => list.find((i) => String(i.id) === invId) ?? null, [list, invId]);
  const items: LcItem[] = useMemo(() => (inv?.items ?? []).map((it, i) => ({
    key: `${i}`, description: it.description, qty: Number(it.qty) || 0, unitCost: Number(it.unit_cost) || 0, lineTotal: Number(it.line_total) || 0,
  })), [inv]);
  const res = useMemo(() => computeLanded(items, costs), [items, costs]);
  const rows = useMemo(() => res.rows.filter((r) => smartMatch(q, r.description)), [res, q]);
  const opts = useMemo(() => list.map((i) => ({
    value: String(i.id),
    label: `${i.invoice_year}-${i.invoice_no} · ${i.supplier_name ?? ""} · ${i.date} · ${n2(Number(i.subtotal) || 0)}`,
  })), [list]);
  const basisLabel: Record<Basis, string> = { value: t("By value", "حسب القيمة"), qty: t("By quantity", "حسب الكمية"), equal: t("Equal", "بالتساوي") };

  const setCost = (id: string, patch: Partial<ExtraCost>) => setCosts((cs) => cs.map((c) => (c.id === id ? { ...c, ...patch } : c)));

  const exportXlsx = () => {
    const head = [t("Item", "الصنف"), t("Qty", "الكمية"), t("Unit cost", "تكلفة الوحدة"), t("Line total", "الإجمالي"),
      ...costs.filter((c) => c.amount > 0).map((c) => c.label || t("Extra", "تكلفة")), t("Allocated", "المُوزَّع"), t("New unit cost", "التكلفة الجديدة للوحدة"), t("Increase %", "الزيادة %")];
    const body = res.rows.map((r) => [r.description, r.qty, r.unitCost, r.lineTotal,
      ...costs.filter((c) => c.amount > 0).map((c) => r.byCost[c.id] ?? 0), r.allocated, r.newUnitCost, r.pct]);
    const ws = XLSX.utils.aoa_to_sheet([head, ...body]); const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, t("Landed cost", "تكلفة الاستيراد"));
    XLSX.writeFile(wb, `landed-cost-${inv ? `${inv.invoice_year}-${inv.invoice_no}` : ymd(new Date())}.xlsx`);
  };

  return (
    <div className="p-4 md:p-6 space-y-4 text-slate-100" dir={l2 === "ar" ? "rtl" : "ltr"} data-testid="landed-page">
      <div>
        <h1 className="text-xl font-extrabold">{t("Landed Cost", "تكلفة الاستيراد")}</h1>
        <p className="text-xs text-slate-300 mt-1">{t("Distribute freight, customs and other costs over the items of a purchase invoice and see the new unit cost. Calculation only — nothing is posted or changed.", "وزّع الشحن والجمارك والمصاريف الأخرى على أصناف فاتورة مشتريات وشاهد تكلفة الوحدة الجديدة. حساب فقط — لا يُرحَّل ولا يتغير شيء.")}</p>
      </div>

      <div className={`${CARD} p-3 grid gap-2 md:grid-cols-4`}>
        <label className="text-xs text-slate-300">{t("From", "من")}<DatePicker className={INPUT} value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="text-xs text-slate-300">{t("To", "إلى")}<DatePicker className={INPUT} value={to} onChange={(e) => setTo(e.target.value)} /></label>
        <div className="md:col-span-2 text-xs text-slate-300">{t("Purchase invoice (inventory)", "فاتورة مشتريات (مخزون)")}
          <SearchSelect<string> value={invId} onChange={(v) => setInvId(v)} options={opts} emptyLabel={busy ? t("Loading…", "جارٍ التحميل…") : t("— Choose an invoice —", "— اختر فاتورة —")} className={INPUT} testId="lc-invoice" />
        </div>
      </div>

      {inv && (
        <>
          <div className={`${CARD} p-3 space-y-2`}>
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold">{t("Extra costs", "التكاليف الإضافية")}</h2>
              <button className={BTN} onClick={() => setCosts((c) => [...c, newCost()])} data-testid="lc-add"><Plus size={13} />{t("Add cost", "إضافة تكلفة")}</button>
            </div>
            {costs.map((c) => (
              <div key={c.id} className="grid gap-2 md:grid-cols-[2fr_1fr_1fr_auto] items-end">
                <input className={INPUT} placeholder={t("Label (freight, customs…)", "الوصف (شحن، جمارك…)")} value={c.label} onChange={(e) => setCost(c.id, { label: e.target.value })} />
                <input className={INPUT} type="number" min={0} step="0.01" placeholder={t("Amount", "المبلغ")} value={c.amount || ""} onChange={(e) => setCost(c.id, { amount: Math.max(0, Number(e.target.value) || 0) })} data-testid="lc-amount" />
                <select className={INPUT} value={c.basis} onChange={(e) => setCost(c.id, { basis: e.target.value as Basis })}>
                  {(["value", "qty", "equal"] as Basis[]).map((b) => <option key={b} value={b}>{basisLabel[b]}</option>)}
                </select>
                <button className={BTN} onClick={() => setCosts((cs) => (cs.length > 1 ? cs.filter((x) => x.id !== c.id) : [newCost()]))} aria-label={t("Remove", "حذف")}><Trash2 size={13} /></button>
              </div>
            ))}
          </div>

          <div className="grid gap-2 grid-cols-3">
            {[[t("Invoice items total", "إجمالي الأصناف"), res.baseTotal], [t("Extra costs", "التكاليف الإضافية"), res.totalExtra], [t("Landed total", "الإجمالي بعد التكلفة"), res.newTotal]].map(([k, v]) => (
              <div key={String(k)} className={`${CARD} p-3`}><div className="text-[11px] text-slate-300">{k}</div><div className="text-lg font-extrabold tabular-nums">{n2(Number(v))}</div></div>
            ))}
          </div>

          <div className={`${CARD} p-3 space-y-2`}>
            <div className="flex flex-wrap items-center gap-2">
              <input className={`${INPUT} max-w-xs`} placeholder={t("Search items…", "بحث في الأصناف…")} value={q} onChange={(e) => setQ(e.target.value)} data-testid="lc-search" />
              <button className={BTN} onClick={exportXlsx} disabled={!res.rows.length} data-testid="lc-export"><Download size={13} />{t("Export Excel", "تصدير Excel")}</button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="text-xs text-slate-300 border-b border-slate-800">
                  {[t("Item", "الصنف"), t("Qty", "الكمية"), t("Unit cost", "تكلفة الوحدة"), t("Line total", "الإجمالي"), t("Allocated", "المُوزَّع"), t("New unit cost", "التكلفة الجديدة"), "%"].map((h) => <th key={h} className="p-2 text-start font-semibold">{h}</th>)}
                </tr></thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.key} className="border-b border-slate-800/60">
                      <td className="p-2">{r.description}</td>
                      <td className="p-2 tabular-nums">{r.qty}</td>
                      <td className="p-2 tabular-nums">{n2(r.unitCost)}</td>
                      <td className="p-2 tabular-nums">{n2(r.lineTotal)}</td>
                      <td className="p-2 tabular-nums text-amber-300">{n2(r.allocated)}</td>
                      <td className="p-2 tabular-nums font-bold text-emerald-300">{n2(r.newUnitCost)}</td>
                      <td className="p-2 tabular-nums">{n2(r.pct)}%</td>
                    </tr>
                  ))}
                  {!rows.length && <tr><td colSpan={7} className="p-4 text-center text-slate-300">{t("No items.", "لا توجد أصناف.")}</td></tr>}
                </tbody>
              </table>
            </div>
            <p className="text-[11px] text-slate-300">{t("Note: unit costs follow the invoice lines as entered (tax-inclusive if the invoice is). To apply the new cost to inventory and accounts, a separate approved posting step is required.", "ملاحظة: تكلفة الوحدة كما في سطور الفاتورة (شاملة الضريبة إن كانت الفاتورة كذلك). لتطبيق التكلفة الجديدة على المخزون والحسابات يلزم خطوة ترحيل منفصلة بعد الموافقة.")}</p>
          </div>
        </>
      )}
      {!inv && !busy && <div className={`${CARD} p-6 text-center text-slate-300`}>{list.length ? t("Choose a purchase invoice to start.", "اختر فاتورة مشتريات للبدء.") : t("No inventory purchase invoices in this period.", "لا توجد فواتير مشتريات مخزون في هذه الفترة.")}</div>}
    </div>
  );
}
