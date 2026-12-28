// =============================================================
// PreCloseReportPage.tsx — تقرير ما قبل إقفال الشهر (قراءة فقط): بضاعة مستلمة بلا فاتورة شراء، فواتير بيع لم تُسلَّم، إخراج بضاعة بلا فاتورة.
// عربي/إنجليزي، RTL/LTR، بحث ذكي، DatePicker المشترك، تصدير Excel وطباعة، وضوح في الوضعين.
// =============================================================
import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, Download, Printer, RefreshCw } from "lucide-react";
import DatePicker from "../../../components/ui/DatePicker";
import SearchSelect from "../../../components/ui/SearchSelect";
import { useAuth } from "../../../context/AuthContext";
import { useLang } from "../../../context/LanguageContext";
import { useOrgConfig } from "../../../context/OrgConfigContext";
import { notify } from "../../../components/Toaster";
import * as DB from "../../lib/accountingDb";
import { curAr, curEn } from "../../lib/orgConfig";
import { canDo } from "../../lib/permModel";
import { fetchPrintOrg } from "../../sales/salesInvoiceApi";
import { exportXlsx, printTable, type TableSpec } from "../../accounting/journal/exportKit";
import { fetchPreClose, type PreCloseData } from "./preCloseApi";
import { filterByBranch, invoicedNotDelivered, issuesWithoutInvoice, matchRow, monthBounds, receivedNotInvoiced, summarize, type Aging } from "./preCloseLogic";

const CARD = "bg-slate-900 border border-slate-800 rounded-2xl";
const INPUT = "w-full bg-slate-950 border border-slate-700 rounded-xl text-white px-3 py-2 text-sm outline-none focus:border-blue-500 transition-colors";
const LABEL = "text-[10px] text-slate-500 font-bold mb-1 block";
const BTN_SOFT = "inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-slate-200 hover:text-white text-[11px] font-bold transition-colors disabled:opacity-50";
const TH = "px-3 py-2 text-start font-bold text-slate-400 whitespace-nowrap";
const TD = "px-3 py-2 text-slate-200";
const fmt = (n: number): string => (Math.round(n * 100) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const qf = (n: number): string => (Math.round(n * 1000) / 1000).toLocaleString("en-US", { maximumFractionDigits: 3 });
const ym = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
type Sec = "received" | "undelivered" | "issued";

export default function PreCloseReportPage() {
  const { t, lang, isRTL } = useLang();
  const auth = (useAuth() as unknown as { ownedShopId: number | null; branches?: { id: number; name: string }[]; isAdmin?: boolean; readOnly?: boolean; permissions?: string[] | null; actionPermissions?: Record<string, never> | null }) ?? { ownedShopId: null };
  const acc = { pages: auth.permissions ?? null, actions: (auth.actionPermissions ?? null) as never, isAdmin: !!auth.isAdmin, readOnly: !!auth.readOnly };
  const canExport = canDo(acc, "reports", "export") || canDo(acc, "accounting", "export");
  const { cfg } = useOrgConfig();
  const currency = cfg?.currency_symbol || (isRTL ? curAr() : curEn());
  const [org, setOrg] = useState<{ id: number; name: string } | null>(null);
  const b0 = monthBounds(ym(new Date()));
  const [from, setFrom] = useState(b0.from); const [to, setTo] = useState(b0.to);
  const [branch, setBranch] = useState<number | null>(null);
  const [q, setQ] = useState(""); const [sec, setSec] = useState<Sec>("received");
  const [loading, setLoading] = useState(true); const [data, setData] = useState<PreCloseData | null>(null);

  useEffect(() => { let alive = true; (async () => { const o = await DB.getOrgForBranch(auth.ownedShopId ?? auth.branches?.[0]?.id ?? null); if (alive && o) setOrg(o); })(); return () => { alive = false; }; /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);
  const load = useCallback(async () => {
    if (!org) return; setLoading(true);
    try { const d = await fetchPreClose(org.id, from, to); setData(d); d.warnings.slice(0, 2).forEach((w) => notify.warn(w)); } catch (e) { notify.error(e instanceof Error ? e.message : String(e)); setData(null); }
    setLoading(false);
  }, [org, from, to]);
  useEffect(() => { void load(); }, [load]);

  const names = useMemo(() => new Map((auth.branches ?? []).map((b) => [b.id, b.name] as const)), [auth.branches]);
  const bn = (id: number | null): string => (id == null ? "" : names.get(id) ?? `#${id}`);
  const branchOpts = useMemo(() => (auth.branches ?? []).map((b) => ({ value: b.id, label: b.name })), [auth.branches]);
  const recv = useMemo(() => filterByBranch(data ? receivedNotInvoiced(data.grns, data.pos, to) : [], branch).filter((r) => matchRow(q, r.label, r.poLabel, r.supplier, r.date)), [data, to, branch, q]);
  const und = useMemo(() => filterByBranch(data ? invoicedNotDelivered(data.invoices, data.notes as never, to) : [], branch).filter((r) => matchRow(q, r.label, r.customer, r.date)), [data, to, branch, q]);
  const iss = useMemo(() => filterByBranch(data ? issuesWithoutInvoice(data.issues, from, to) : [], branch).filter((r) => matchRow(q, r.label, r.reason, r.recipient, r.date)), [data, from, to, branch, q]);
  const sum = useMemo(() => summarize(recv, und, iss), [recv, und, iss]);

  const ageTxt = (a: Aging, days: number): JSX.Element => (
    <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold tabular-nums ${a === "d60p" ? "bg-red-500/20 text-red-300" : a === "d31_60" ? "bg-amber-500/20 text-amber-300" : "bg-slate-700 text-slate-200"}`}>{days} {t("d", "يوم")}</span>
  );
  const reasonTxt = (r: string): string => ({ maintenance: t("Maintenance", "صيانة"), sample: t("Sample", "عينة"), internal: t("Internal use", "استهلاك داخلي"), damaged: t("Damaged", "تالف"), other: t("Other", "أخرى") } as Record<string, string>)[r] ?? r;

  const spec = (): TableSpec => {
    const sub = `${from} → ${to}${branch != null ? ` · ${bn(branch)}` : ""}`;
    if (sec === "received") return { title: t("Received, not invoiced", "مستلم بلا فاتورة شراء"), subtitle: sub, cols: [{ label: t("Receipt", "السند") }, { label: t("Date", "التاريخ") }, { label: t("Order", "الأمر") }, { label: t("Supplier", "المورد") }, { label: t("Branch", "الفرع") }, { label: t("Age (days)", "العمر (يوم)"), num: true }, { label: t("Qty", "الكمية"), num: true }, { label: t("Value", "القيمة"), num: true }],
      rows: recv.map((r) => [r.label, r.date, r.poLabel, r.supplier, bn(r.branchId), r.age, r.qty, r.value]), totals: [t("Total", "الإجمالي"), "", "", "", "", "", sum.received.qty, sum.received.value] };
    if (sec === "undelivered") return { title: t("Invoiced, not delivered", "مفوتر غير مسلَّم"), subtitle: sub, cols: [{ label: t("Invoice", "الفاتورة") }, { label: t("Date", "التاريخ") }, { label: t("Customer", "العميل") }, { label: t("Branch", "الفرع") }, { label: t("Age (days)", "العمر (يوم)"), num: true }, { label: t("Invoiced", "المفوتر"), num: true }, { label: t("Delivered", "المسلَّم"), num: true }, { label: t("Remaining", "المتبقي"), num: true }, { label: t("Invoice total", "إجمالي الفاتورة"), num: true }],
      rows: und.map((r) => [r.label, r.date, r.customer, bn(r.branchId), r.age, r.invoiced, r.delivered, r.remaining, r.total]), totals: [t("Total", "الإجمالي"), "", "", "", "", "", "", sum.undelivered.remaining, sum.undelivered.total] };
    return { title: t("Issued without invoice", "إخراج بضاعة بلا فاتورة"), subtitle: sub, cols: [{ label: t("Voucher", "السند") }, { label: t("Date", "التاريخ") }, { label: t("Reason", "السبب") }, { label: t("Recipient", "المستلم") }, { label: t("Branch", "الفرع") }, { label: t("Cost", "التكلفة"), num: true }],
      rows: iss.map((r) => [r.label, r.date, reasonTxt(r.reason), r.recipient, bn(r.branchId), r.total]), totals: [t("Total", "الإجمالي"), "", "", "", "", sum.issued.total] };
  };
  const doPrint = async () => {
    if (!org) return; const info = await fetchPrintOrg(org.id, branch);
    const ok = printTable(spec(), { orgName: info.name || org.name, taxNumber: info.tax_number, logoUrl: info.logo_url, address: info.address, dir: isRTL ? "rtl" : "ltr", lang: lang === "en" ? "en" : "ar" });
    if (!ok) notify.warn(t("Allow pop-ups to print.", "اسمح بالنوافذ المنبثقة للطباعة."));
  };

  const tabBtn = (k: Sec, label: string, n: number, bad: boolean): JSX.Element => (
    <button key={k} className={`px-3 py-2 rounded-xl text-xs font-bold border transition-colors ${sec === k ? "bg-blue-600 border-blue-500 text-white" : "bg-slate-800 border-slate-700 text-slate-200 hover:text-white"}`} onClick={() => setSec(k)} data-testid={`pc-tab-${k}`}>
      {label}<span className={`ms-2 px-1.5 rounded-full text-[10px] ${n === 0 ? "bg-emerald-500/20 text-emerald-300" : bad ? "bg-red-500 text-white" : "bg-amber-500 text-slate-900"}`}>{n}</span>
    </button>
  );
  const empty = <div className="p-6 text-center text-emerald-300 text-sm flex items-center justify-center gap-2" data-testid="pc-empty"><CheckCircle2 size={16} />{t("Nothing outstanding in this section.", "لا توجد بنود معلّقة في هذا القسم.")}</div>;

  return (
    <div dir={isRTL ? "rtl" : "ltr"} className="p-4 md:p-6 space-y-4 max-w-6xl mx-auto" data-testid="pre-close-page">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <h1 className="text-lg font-black text-white flex items-center gap-2"><AlertTriangle size={18} />{t("Pre-close check", "مراجعة ما قبل إقفال الشهر")}</h1>
        <div className="flex gap-1.5">
          <button className={BTN_SOFT} onClick={() => void load()} disabled={loading}><RefreshCw size={13} />{t("Refresh", "تحديث")}</button>
          <button className={BTN_SOFT} disabled={!canExport || loading} onClick={() => exportXlsx(`pre_close_${sec}_${from}_${to}.xlsx`, spec(), isRTL)} data-testid="pc-export"><Download size={13} />Excel</button>
          <button className={BTN_SOFT} disabled={loading} onClick={() => void doPrint()} data-testid="pc-print"><Printer size={13} />{t("Print", "طباعة")}</button>
        </div>
      </div>
      <p className="text-[11px] text-slate-400">{t("Read-only. Lists goods received with no purchase invoice, sales invoices not yet delivered, and stock issued without an invoice, so you can settle them before closing the month. Delivery notes always require an invoice, so a delivery without an invoice cannot occur; the issue vouchers below are the stock that leaves without a sales invoice.", "للقراءة فقط. يعرض البضاعة المستلمة التي لم تُسجَّل لها فاتورة شراء، وفواتير البيع التي لم تُسلَّم، والبضاعة المُخرَجة بلا فاتورة، لتسويتها قبل إقفال الشهر. مذكرة التسليم تشترط فاتورة دائمًا فلا يوجد «تسليم بلا فاتورة»؛ والبضاعة التي تخرج بلا فاتورة بيع هي سندات الإخراج أدناه.")}</p>

      <div className={`${CARD} p-4 space-y-3`}>
        <div className="flex gap-2 flex-wrap items-end">
          <input className={`${INPUT} md:max-w-xs`} placeholder={t("Search number, supplier, customer…", "ابحث بالرقم أو المورد أو العميل…")} value={q} onChange={(e) => setQ(e.target.value)} data-testid="pc-search" />
          <div className="w-40"><label className={LABEL}>{t("From date", "من تاريخ")}</label><DatePicker className={INPUT} value={from} onChange={(e) => setFrom(e.target.value)} /></div>
          <div className="w-40"><label className={LABEL}>{t("As of / to date", "حتى تاريخ")}</label><DatePicker className={INPUT} value={to} onChange={(e) => setTo(e.target.value)} /></div>
          <div className="w-52"><label className={LABEL}>{t("Branch", "الفرع")}</label>
            <SearchSelect<number> value={branch ?? ""} onChange={(v) => setBranch(v === "" ? null : Number(v))} options={branchOpts} emptyLabel={t("All branches", "كل الفروع")} className={`${INPUT} flex items-center justify-between`} testId="pc-branch" /></div>
        </div>
        <div className="flex gap-2 flex-wrap" data-testid="pc-kpi">
          {tabBtn("received", t("Received, no purchase invoice", "مستلم بلا فاتورة شراء"), sum.received.count, sum.received.old > 0)}
          {tabBtn("undelivered", t("Invoiced, not delivered", "مفوتر غير مسلَّم"), sum.undelivered.count, sum.undelivered.old > 0)}
          {tabBtn("issued", t("Issued without invoice", "إخراج بلا فاتورة"), sum.issued.count, false)}
        </div>
        <div className="text-[11px] text-slate-400">
          {sec === "received" && <>{t("Qty", "الكمية")}: <b className="text-slate-100 tabular-nums">{qf(sum.received.qty)}</b> · {t("Value at order cost", "القيمة بتكلفة الأمر")}: <b className="text-slate-100 tabular-nums">{fmt(sum.received.value)} {currency}</b>{sum.received.old > 0 && <> · <span className="text-red-300">{t(`${sum.received.old} older than 60 days`, `${sum.received.old} أقدم من 60 يومًا`)}</span></>}</>}
          {sec === "undelivered" && <>{t("Remaining qty", "الكمية المتبقية")}: <b className="text-slate-100 tabular-nums">{qf(sum.undelivered.remaining)}</b> · {t("Invoices total", "إجمالي الفواتير")}: <b className="text-slate-100 tabular-nums">{fmt(sum.undelivered.total)} {currency}</b>{sum.undelivered.old > 0 && <> · <span className="text-red-300">{t(`${sum.undelivered.old} older than 60 days`, `${sum.undelivered.old} أقدم من 60 يومًا`)}</span></>}</>}
          {sec === "issued" && <>{t("Total cost", "إجمالي التكلفة")}: <b className="text-slate-100 tabular-nums">{fmt(sum.issued.total)} {currency}</b></>}
        </div>

        {loading ? <div className="p-6 text-center text-slate-500 text-sm">{t("Loading…", "جارٍ التحميل…")}</div> : (
          <div className="overflow-x-auto rounded-xl border border-slate-800">
            {sec === "received" && (recv.length === 0 ? empty : (
              <table className="w-full text-xs"><thead className="bg-slate-950"><tr><th className={TH}>{t("Receipt", "السند")}</th><th className={TH}>{t("Date", "التاريخ")}</th><th className={TH}>{t("Order", "الأمر")}</th><th className={TH}>{t("Supplier", "المورد")}</th><th className={TH}>{t("Branch", "الفرع")}</th><th className={TH}>{t("Age", "العمر")}</th><th className={TH}>{t("Qty", "الكمية")}</th><th className={TH}>{t("Value", "القيمة")}</th></tr></thead>
                <tbody>{recv.map((r) => (<tr key={r.key} className="border-t border-slate-800"><td className={`${TD} font-bold`} dir="ltr">{r.label}</td><td className={`${TD} tabular-nums`}>{r.date}</td><td className={TD} dir="ltr">{r.poLabel}</td><td className={TD}>{r.supplier}</td><td className={TD}>{bn(r.branchId)}</td><td className={TD}>{ageTxt(r.aging, r.age)}</td><td className={`${TD} tabular-nums`}>{qf(r.qty)}</td><td className={`${TD} tabular-nums`}>{fmt(r.value)}</td></tr>))}</tbody></table>
            ))}
            {sec === "undelivered" && (und.length === 0 ? empty : (
              <table className="w-full text-xs"><thead className="bg-slate-950"><tr><th className={TH}>{t("Invoice", "الفاتورة")}</th><th className={TH}>{t("Date", "التاريخ")}</th><th className={TH}>{t("Customer", "العميل")}</th><th className={TH}>{t("Branch", "الفرع")}</th><th className={TH}>{t("Age", "العمر")}</th><th className={TH}>{t("Invoiced", "المفوتر")}</th><th className={TH}>{t("Delivered", "المسلَّم")}</th><th className={TH}>{t("Remaining", "المتبقي")}</th><th className={TH}>{t("Total", "الإجمالي")}</th></tr></thead>
                <tbody>{und.map((r) => (<tr key={r.key} className="border-t border-slate-800"><td className={`${TD} font-bold`} dir="ltr">{r.label}</td><td className={`${TD} tabular-nums`}>{r.date}</td><td className={TD}>{r.customer}</td><td className={TD}>{bn(r.branchId)}</td><td className={TD}>{ageTxt(r.aging, r.age)}</td><td className={`${TD} tabular-nums`}>{qf(r.invoiced)}</td><td className={`${TD} tabular-nums`}>{qf(r.delivered)}</td><td className={`${TD} tabular-nums font-bold`}>{qf(r.remaining)}</td><td className={`${TD} tabular-nums`}>{fmt(r.total)}</td></tr>))}</tbody></table>
            ))}
            {sec === "issued" && (iss.length === 0 ? empty : (
              <table className="w-full text-xs"><thead className="bg-slate-950"><tr><th className={TH}>{t("Voucher", "السند")}</th><th className={TH}>{t("Date", "التاريخ")}</th><th className={TH}>{t("Reason", "السبب")}</th><th className={TH}>{t("Recipient", "المستلم")}</th><th className={TH}>{t("Branch", "الفرع")}</th><th className={TH}>{t("Cost", "التكلفة")}</th></tr></thead>
                <tbody>{iss.map((r) => (<tr key={r.key} className="border-t border-slate-800"><td className={`${TD} font-bold`} dir="ltr">{r.label}</td><td className={`${TD} tabular-nums`}>{r.date}</td><td className={TD}>{reasonTxt(r.reason)}</td><td className={TD}>{r.recipient}</td><td className={TD}>{bn(r.branchId)}</td><td className={`${TD} tabular-nums`}>{fmt(r.total)}</td></tr>))}</tbody></table>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
