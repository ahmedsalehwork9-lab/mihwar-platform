// =============================================================
// InvoiceAgingView.tsx — أعمار الفواتير الآجلة المفتوحة لكل عميل (بعد خصم الروابط). طباعة وExcel. عربي/إنجليزي، بحث ذكي.
// تنبيه: الفواتير التي لم تُربط بها سندات قبض تُحسب بكامل قيمتها؛ اربط السندات أولًا ليكون الرقم دقيقًا.
// =============================================================
import { useCallback, useEffect, useMemo, useState } from "react";
import { Download, Printer, RefreshCw } from "lucide-react";
import { useLang } from "../../../context/LanguageContext";
import { notify } from "../../../components/Toaster";
import { exportXlsx, printTable, type TableSpec } from "../../accounting/journal/exportKit";
import { fetchPrintOrg } from "../salesInvoiceApi";
import { smartMatch } from "../../lib/smartSearch";
import { ALLOC_UNSUPPORTED, fetchOpenInvoicesForAging } from "./allocApi";
import { BUCKETS, buildAging, type AgeInv, type Bucket } from "./agingLogic";

const INPUT = "w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100";
const BTN = "inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-bold text-slate-200 hover:bg-slate-700 disabled:opacity-40";
const fmt = (n: number): string => (Number(n) || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const LBL: Record<Bucket, { en: string; ar: string }> = { current: { en: "Not due", ar: "غير مستحق" }, d30: { en: "1–30", ar: "١–٣٠ يومًا" }, d60: { en: "31–60", ar: "٣١–٦٠ يومًا" }, d90: { en: "61–90", ar: "٦١–٩٠ يومًا" }, d90p: { en: "90+", ar: "أكثر من ٩٠" } };

export default function InvoiceAgingView({ org, shopId, parties, dir }: { org: { id: number; name: string }; shopId: number | null; parties: Map<number, { name: string; creditDays: number }>; dir: "rtl" | "ltr" }) {
  const { t, isRTL } = useLang();
  const [invs, setInvs] = useState<AgeInv[]>([]); const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null); const [q, setQ] = useState("");
  const today = new Date().toISOString().slice(0, 10);
  const load = useCallback(async () => {
    setBusy(true); setErr(null); const r = await fetchOpenInvoicesForAging(org.id, parties); setBusy(false);
    if (!r.ok) { setErr(r.error === ALLOC_UNSUPPORTED ? t("Receipt linking is not enabled on the server yet. Ask the platform owner.", "ربط السندات غير مفعّل على الخادم بعد. اطلب من صاحب المنصة.") : r.error); setInvs([]); return; } setInvs(r.data);
  }, [org.id, parties, t]);
  useEffect(() => { void load(); }, [load]);
  const { rows, totals } = useMemo(() => buildAging(invs, today), [invs, today]);
  const shown = useMemo(() => rows.filter((r) => smartMatch(q, r.partyName)), [rows, q]);
  const spec = (): TableSpec => ({ title: t("Open invoices aging", "أعمار الفواتير المفتوحة"), subtitle: `${org.name} — ${today}`,
    cols: [{ label: t("Customer", "العميل") }, { label: t("Invoices", "الفواتير"), num: true }, ...BUCKETS.map((b) => ({ label: t(LBL[b].en, LBL[b].ar), num: true })), { label: t("Total", "الإجمالي"), num: true }],
    rows: shown.map((r) => [r.partyName, r.count, ...BUCKETS.map((b) => r[b]), r.total]), totals: [t("Total", "الإجمالي"), totals.count, ...BUCKETS.map((b) => totals[b]), totals.total] });
  const print = async (): Promise<void> => { const p = await fetchPrintOrg(org.id, shopId).catch(() => null); if (!printTable(spec(), { orgName: p?.name || org.name, taxNumber: p?.tax_number ?? null, logoUrl: p?.logo_url ?? null, address: p?.address ?? null, dir, lang: isRTL ? "ar" : "en" })) notify(t("Allow pop-ups to print", "اسمح بالنوافذ المنبثقة للطباعة")); };
  return (
    <div className="space-y-3" data-testid="aging-view">
      <div role="note" className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-2 text-xs text-amber-100">{t("Invoices without linked receipts are counted in full. Link receipts first for accurate figures.", "الفواتير التي لم تُربط بها سندات قبض تُحسب بكامل قيمتها. اربط السندات أولًا لتكون الأرقام دقيقة.")}</div>
      {err && <div role="alert" className="rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-100">{err}</div>}
      <div className="flex flex-wrap items-center gap-2"><input className={`${INPUT} sm:max-w-xs`} value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Smart search: customer…", "بحث ذكي: العميل…")} />
        <button type="button" className={BTN} onClick={() => void load()} disabled={busy}><RefreshCw size={13} className={busy ? "animate-spin" : ""} /> {t("Refresh", "تحديث")}</button>
        <button type="button" className={BTN} onClick={() => exportXlsx(`invoice_aging_${today}.xlsx`, spec(), isRTL)} disabled={!shown.length}><Download size={14} /> Excel</button>
        <button type="button" className={BTN} onClick={() => void print()} disabled={!shown.length}><Printer size={14} /> {t("Print", "طباعة")}</button></div>
      {busy && !invs.length ? <p className="text-sm text-slate-400 py-6 text-center">{t("Loading…", "جارٍ التحميل…")}</p> : !shown.length ? <p className="text-sm text-slate-400 py-6 text-center">{t("No open credit invoices.", "لا توجد فواتير آجلة مفتوحة.")}</p> : (
        <div className="overflow-x-auto rounded-xl border border-slate-800"><table className="w-full text-sm"><thead><tr className="text-xs text-slate-400 bg-slate-900/60"><th className="text-start p-2">{t("Customer", "العميل")}</th><th className="text-end p-2">{t("Inv.", "فواتير")}</th>
          {BUCKETS.map((b) => <th key={b} className="text-end p-2">{t(LBL[b].en, LBL[b].ar)}</th>)}<th className="text-end p-2">{t("Total", "الإجمالي")}</th></tr></thead>
          <tbody>{shown.map((r) => <tr key={r.partyId} className="border-t border-slate-800"><td className="p-2">{r.partyName}</td><td className="p-2 text-end tabular-nums">{r.count}</td>
            {BUCKETS.map((b) => <td key={b} className={`p-2 text-end tabular-nums ${b === "d90p" && r[b] > 0 ? "text-red-300 font-bold" : ""}`}>{r[b] ? fmt(r[b]) : "—"}</td>)}<td className="p-2 text-end tabular-nums font-bold">{fmt(r.total)}</td></tr>)}</tbody>
          <tfoot><tr className="border-t-2 border-slate-700 font-black"><td className="p-2">{t("Total", "الإجمالي")}</td><td className="p-2 text-end tabular-nums">{totals.count}</td>{BUCKETS.map((b) => <td key={b} className="p-2 text-end tabular-nums">{fmt(totals[b])}</td>)}<td className="p-2 text-end tabular-nums">{fmt(totals.total)}</td></tr></tfoot></table></div>)}
    </div>
  );
}
