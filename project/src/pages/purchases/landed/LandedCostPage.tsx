// =============================================================
// src/pages/purchases/landed/LandedCostPage.tsx — حاسبة تكلفة الاستيراد (Landed Cost).
// تحسب أثر الشحن/الجمارك/المصاريف الأخرى على تكلفة وحدة كل صنف في فاتورة مشتريات.
// الحساب بلا كتابة؛ الترحيل المحاسبي اختياري عبر RPC (post_landed_cost) بعد التأكيد، مرة واحدة لكل فاتورة. عربي/إنجليزي، بحث ذكي، وضوح في الوضعين.
// =============================================================
import { useEffect, useMemo, useState } from "react";
import * as XLSX from "xlsx";
import { Download, Plus, Trash2 } from "lucide-react";
import { confirmAsync } from "../../../components/ConfirmDialog";
import { notify } from "../../../components/Toaster";
import { useAuth } from "../../../context/AuthContext";
import { useLang } from "../../../context/LanguageContext";
import * as DB from "../../lib/accountingDb";
import type { GLPurchaseInvoice } from "../../lib/accountingDb";
import DatePicker from "../../../components/ui/DatePicker";
import SearchSelect from "../../../components/ui/SearchSelect";
import { smartMatch } from "../../lib/smartSearch";
import { computeLanded, previewPosting, type Basis, type ExtraCost, type LcItem } from "./landedCostLogic";
import { fetchOnHand, fetchPosted, postLandedCost, type PostedLanded } from "./landedApi";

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
  const [org, setOrg] = useState<{ id: number; name: string } | null>(null);
  const [accounts, setAccounts] = useState<DB.GLAccount[]>([]);
  const [credAcc, setCredAcc] = useState<Record<string, string>>({});
  const [cogsAcc, setCogsAcc] = useState("");
  const [postDate, setPostDate] = useState(ymd(new Date()));
  const [onHand, setOnHand] = useState<Map<number, number>>(new Map());
  const [posted, setPosted] = useState<PostedLanded | null>(null);
  const [postErr, setPostErr] = useState<string | null>(null);
  const [posting, setPosting] = useState(false);
  useEffect(() => { setPostErr(null); }, [lang]);

  useEffect(() => {
    let alive = true;
    (async () => {
      setBusy(true);
      const o = await DB.getOrgForBranch(ownedShopId ?? null);
      if (alive && o) { setOrg(o); void DB.fetchAccounts(o.id).then((a) => { if (alive) setAccounts(a); }); }
      const inv = o ? await DB.fetchPurchaseInvoices(o.id, from, to, ownedShopId ? Number(ownedShopId) : null) : [];
      if (alive) { setList(inv.filter((i) => i.purchase_kind === "inventory")); setBusy(false); }
    })();
    return () => { alive = false; };
  }, [ownedShopId, from, to]);

  const inv = useMemo(() => list.find((i) => String(i.id) === invId) ?? null, [list, invId]);
  const items: LcItem[] = useMemo(() => (inv?.items ?? []).map((it, i) => ({
    key: `${i}`, description: it.description, qty: Number(it.qty) || 0, unitCost: Number(it.unit_cost) || 0, lineTotal: Number(it.line_total) || 0, productId: it.product_id ?? null,
  })), [inv]);
  const res = useMemo(() => computeLanded(items, costs), [items, costs]);
  const pids = useMemo(() => [...new Set(items.map((i) => i.productId).filter((x): x is number => !!x))], [items]);
  useEffect(() => {
    let alive = true; setPosted(null); setPostErr(null); setCogsAcc("");
    if (!inv) { setOnHand(new Map()); return () => { alive = false; }; }
    void fetchOnHand(pids).then((m) => { if (alive) setOnHand(m); });
    void fetchPosted(inv.id).then((r) => { if (alive) { setPosted(r.posted); if (r.error && r.error !== "MISSING_TABLES") setPostErr(r.error); } });
    return () => { alive = false; };
  }, [inv, pids]);
  const preview = useMemo(() => previewPosting(res.rows.map((r) => ({ key: r.key, productId: r.productId, qty: r.qty, allocated: r.allocated })), onHand), [res, onHand]);
  const activeCosts = useMemo(() => costs.filter((c) => c.amount > 0), [costs]);
  const leafAcc = useMemo(() => accounts.filter((a) => !a.is_group && a.is_active), [accounts]);
  const accOpts = useMemo(() => leafAcc.map((a) => ({ value: String(a.id), label: `${a.code} — ${l2 === "en" && a.name_en ? a.name_en : a.name}` })), [leafAcc, l2]);
  const cogsOpts = useMemo(() => leafAcc.filter((a) => a.type === "expense").map((a) => ({ value: String(a.id), label: `${a.code} — ${l2 === "en" && a.name_en ? a.name_en : a.name}` })), [leafAcc, l2]);
  const canPost = !!org && !!inv && !posted && !preview.blocked && activeCosts.length > 0 && activeCosts.every((c) => !!credAcc[c.id]) && (preview.sumCogs <= 0 || !!cogsAcc) && !!postDate;
  const doPost = async () => {
    if (!org || !inv || !canPost) return;
    const ok = await confirmAsync({ title: t("Post landed cost", "ترحيل تكلفة الاستيراد"), message: t(
      `Post ${n2(res.totalExtra)} to inventory (${n2(preview.sumInventory)}) and cost of goods sold (${n2(preview.sumCogs)})? Item average costs will be updated. This cannot be reversed automatically.`,
      `ترحيل ${n2(res.totalExtra)}: للمخزون ${n2(preview.sumInventory)} ولتكلفة المبيعات ${n2(preview.sumCogs)}؟ سيتم تحديث متوسط تكلفة الأصناف. لا يمكن عكسه تلقائيًا (التصحيح بقيد يدوي).`) });
    if (!ok) return;
    setPosting(true); setPostErr(null);
    const r = await postLandedCost(org.id, { invoiceId: inv.id, date: postDate, cogsAccountId: preview.sumCogs > 0 ? Number(cogsAcc) : null,
      costs: activeCosts.map((c) => ({ label: c.label, amount: c.amount, basis: c.basis, creditAccountId: Number(credAcc[c.id]) })) });
    setPosting(false);
    if (!r.ok) { setPostErr(r.error === "MISSING_TABLES" ? t("Landed cost posting is not enabled yet (the proposed SQL has not been applied).", "ترحيل تكلفة الاستيراد غير مفعّل بعد (لم يُطبَّق ملف SQL المقترح).") : r.error); return; }
    notify.success(t("Landed cost posted", "تم ترحيل تكلفة الاستيراد ✓"));
    const f = await fetchPosted(inv.id); setPosted(f.posted); void fetchOnHand(pids).then(setOnHand);
  };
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
        <p className="text-xs text-slate-300 mt-1">{t("Distribute freight, customs and other costs over the items of a purchase invoice, see the new unit cost, then optionally post it to the accounts.", "وزّع الشحن والجمارك والمصاريف الأخرى على أصناف فاتورة مشتريات وشاهد تكلفة الوحدة الجديدة، ثم رحّلها للحسابات عند الرغبة.")}</p>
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
            <p className="text-[11px] text-slate-300">{t("Note: unit costs follow the invoice lines as entered (tax-inclusive if the invoice is). Posting to inventory and accounts is done in the section below.", "ملاحظة: تكلفة الوحدة كما في سطور الفاتورة (شاملة الضريبة إن كانت الفاتورة كذلك). الترحيل للمخزون والحسابات يتم من القسم التالي.")}</p>
          </div>

          <div className={`${CARD} p-3 space-y-3`} data-testid="lc-post">
            <h2 className="text-sm font-bold">{t("Accounting posting", "الترحيل المحاسبي")}</h2>
            {posted ? (
              <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs text-emerald-200" data-testid="lc-posted">
                {t("Already posted on", "تم الترحيل بتاريخ")} <b>{posted.date}</b> — {t("total", "الإجمالي")} <b>{n2(posted.total)}</b> ({t("inventory", "مخزون")} {n2(posted.inventoryPart)} / {t("COGS", "تكلفة مبيعات")} {n2(posted.cogsPart)}). {t("Corrections are made with a manual journal entry.", "التصحيح يتم بقيد يدوي.")}
              </div>
            ) : preview.blocked ? (
              <div className="text-xs text-amber-300">{t("Some invoice lines are not linked to stock items, so posting is unavailable. The calculator above still works.", "بعض سطور الفاتورة غير مرتبطة بأصناف مخزون فلا يمكن الترحيل. الحاسبة أعلاه تعمل كالمعتاد.")}</div>
            ) : (
              <>
                <p className="text-[11px] text-slate-300">{t("Entry: Dr inventory (remaining stock share) and Dr cost of goods sold (units already sold) / Cr the accounts below. Item average costs are updated. Amounts are net of VAT — record VAT on the supplier bill separately.", "القيد: مدين المخزون (حصة الرصيد المتبقي) ومدين تكلفة المبيعات (الوحدات المباعة) / دائن الحسابات أدناه. يُحدَّث متوسط تكلفة الأصناف. المبالغ صافية قبل الضريبة — سجّل ضريبة الشحن في فاتورة المورد بشكل مستقل.")}</p>
                <div className="grid gap-2 md:grid-cols-3">
                  <label className="text-xs text-slate-300">{t("Posting date", "تاريخ الترحيل")}<DatePicker className={INPUT} value={postDate} onChange={(e) => setPostDate(e.target.value)} /></label>
                  {preview.sumCogs > 0 && <div className="text-xs text-slate-300 md:col-span-2">{t("Cost of goods sold account", "حساب تكلفة المبيعات")}<SearchSelect<string> value={cogsAcc} onChange={(v) => setCogsAcc(String(v))} options={cogsOpts} emptyLabel={t("— Choose account —", "— اختر الحساب —")} className={INPUT} testId="lc-cogs-acc" /></div>}
                </div>
                {activeCosts.map((c) => (
                  <div key={c.id} className="grid gap-2 md:grid-cols-[1fr_2fr] items-end text-xs text-slate-300">
                    <div><b className="text-slate-100">{c.label || t("Extra cost", "تكلفة")}</b> — {n2(c.amount)}</div>
                    <div>{t("Credit account (treasury / payable)", "الحساب الدائن (خزنة / مورد)")}<SearchSelect<string> value={credAcc[c.id] ?? ""} onChange={(v) => setCredAcc((m) => ({ ...m, [c.id]: String(v) }))} options={accOpts} emptyLabel={t("— Choose account —", "— اختر الحساب —")} className={INPUT} testId="lc-cred-acc" /></div>
                  </div>
                ))}
                <div className="flex flex-wrap items-center gap-3 text-xs">
                  <span className="text-slate-300">{t("To inventory", "للمخزون")}: <b className="tabular-nums text-emerald-300">{n2(preview.sumInventory)}</b></span>
                  <span className="text-slate-300">{t("To cost of goods sold", "لتكلفة المبيعات")}: <b className="tabular-nums text-amber-300">{n2(preview.sumCogs)}</b></span>
                  <button className="ms-auto inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold bg-blue-600 text-white hover:bg-blue-500 disabled:opacity-40" disabled={!canPost || posting} onClick={() => void doPost()} data-testid="lc-post-btn">{posting ? "…" : t("Post to accounts", "ترحيل للحسابات")}</button>
                </div>
              </>
            )}
            {postErr && <div className="text-xs text-red-300" data-testid="lc-post-err">{postErr}</div>}
          </div>
        </>
      )}
      {!inv && !busy && <div className={`${CARD} p-6 text-center text-slate-300`}>{list.length ? t("Choose a purchase invoice to start.", "اختر فاتورة مشتريات للبدء.") : t("No inventory purchase invoices in this period.", "لا توجد فواتير مشتريات مخزون في هذه الفترة.")}</div>}
    </div>
  );
}
