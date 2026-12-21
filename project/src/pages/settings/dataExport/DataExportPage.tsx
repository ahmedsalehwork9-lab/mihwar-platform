// =============================================================
// DataExportPage.tsx — نسخة احتياطية/تصدير بيانات المنشأة إلى Excel (للمدير فقط، قراءة فقط).
// الملف يُنزَّل على جهاز المستخدم مباشرة ولا يُرفع إلى أي مكان.
// =============================================================
import { useEffect, useState } from "react";
import * as XLSX from "xlsx";
import { Download, ShieldAlert } from "lucide-react";
import DatePicker from "../../../components/ui/DatePicker";
import { useAuth } from "../../../context/AuthContext";
import { useLang } from "../../../context/LanguageContext";
import * as DB from "../../lib/accountingDb";
import { supabase } from "../../lib/supabase";
import { fetchAllRows, fetchLinesForEntries, fetchProductsForShops } from "./exportApi";
import { DATASETS, canExportData, exportFileName, flattenRow, sheetName, toAoa, type DatasetKey } from "./exportLogic";

const CARD = "rounded-2xl border border-slate-800 bg-slate-900/60";
const INPUT = "rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100";
const BTN = "inline-flex items-center gap-1 rounded-lg border border-blue-500 bg-blue-600 px-3 py-2 text-sm font-bold text-white hover:bg-blue-500 disabled:opacity-50";
const iso = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export default function DataExportPage(): JSX.Element {
  const { t } = useLang();
  const auth = useAuth() as unknown as { ownedShopId: number | null; branches?: { id: number }[]; isAdmin: boolean; user?: { id?: string } | null };
  const now = new Date();
  const [org, setOrg] = useState<{ id: number; name: string } | null>(null);
  const [from, setFrom] = useState(`${now.getFullYear()}-01-01`); const [to, setTo] = useState(iso(now));
  const [sel, setSel] = useState<Record<DatasetKey, boolean>>({ accounts: true, parties: true, entries: true, lines: true, sales: true, purchases: true, products: true });
  const [busy, setBusy] = useState(false); const [log, setLog] = useState<string[]>([]);
  const [ownerId, setOwnerId] = useState<string | null | undefined>(undefined); // undefined = لم يُحمَّل بعد

  useEffect(() => { let on = true; void (async () => { const o = await DB.getOrgForBranch(auth.ownedShopId ?? auth.branches?.[0]?.id ?? null); if (on && o) setOrg(o); })(); return () => { on = false; }; }, [auth.ownedShopId, auth.branches]);

  // مالك المنشأة (مدير المجموعة) يصدّر بياناته: نقرأ مالك المنشأة بقراءة فقط وفق صلاحيات القاعدة
  useEffect(() => {
    if (!org || auth.isAdmin) return; let on = true;
    void supabase.from("organizations").select("owner_id").eq("id", org.id).maybeSingle().then(({ data }) => { if (on) setOwnerId((data as { owner_id?: string | null } | null)?.owner_id ?? null); });
    return () => { on = false; };
  }, [org, auth.isAdmin]);

  if (!auth.isAdmin && ownerId === undefined) return (<div className="p-6 text-sm text-slate-400" data-testid="dx-loading">{t("Loading…", "جارٍ التحميل…")}</div>);
  if (!canExportData(auth.isAdmin, ownerId, auth.user?.id)) return (<div className="p-6"><div className={`${CARD} p-6 flex items-center gap-3 text-slate-200`} data-testid="dx-denied"><ShieldAlert className="text-amber-300" />{t("Data export is for the platform administrator or the company owner only.", "تصدير البيانات لمدير المنصة أو لمالك المنشأة فقط.")}</div></div>);

  const run = async (): Promise<void> => {
    if (!org || busy) return; setBusy(true); const notes: string[] = []; const wb = XLSX.utils.book_new();
    const add = (key: string, rows: Record<string, unknown>[], skip: string[] = []): void => {
      const ws = XLSX.utils.aoa_to_sheet(toAoa(rows.map((r) => flattenRow(r, skip)))); XLSX.utils.book_append_sheet(wb, ws, sheetName(key));
      notes.push(`${key}: ${rows.length}`);
    };
    try {
      if (sel.accounts) { const r = await fetchAllRows("gl_accounts", org.id, { order: "code" }); if (r.error) notes.push(r.error); else { add("accounts", r.rows); if (r.truncated) notes.push("accounts: truncated"); } }
      if (sel.parties) { const r = await fetchAllRows("gl_parties", org.id); if (r.error) notes.push(r.error); else { add("parties", r.rows); if (r.truncated) notes.push("parties: truncated"); } }
      let entryIds: number[] = [];
      if (sel.entries || sel.lines) {
        const r = await fetchAllRows("gl_journal_entries", org.id, { dateCol: "date", from, to });
        if (r.error) notes.push(r.error); else { entryIds = r.rows.map((x) => Number(x.id)).filter((n) => Number.isFinite(n)); if (sel.entries) add("entries", r.rows); if (r.truncated) notes.push("entries: truncated"); }
      }
      if (sel.lines && entryIds.length) { const r = await fetchLinesForEntries(entryIds); if (r.error) notes.push(r.error); else add("lines", r.rows); }
      if (sel.sales) { const r = await fetchAllRows("gl_sales_invoices", org.id, { dateCol: "date", from, to }); if (r.error) notes.push(r.error); else { add("sales", r.rows); if (r.truncated) notes.push("sales: truncated"); } }
      if (sel.purchases) { const r = await fetchAllRows("gl_purchase_invoices", org.id, { dateCol: "date", from, to }); if (r.error) notes.push(r.error); else { add("purchases", r.rows); if (r.truncated) notes.push("purchases: truncated"); } }
      if (sel.products) { const ids = Array.from(new Set([...(auth.branches ?? []).map((b) => b.id), ...(auth.ownedShopId != null ? [auth.ownedShopId] : [])])); const r = await fetchProductsForShops(ids); if (r.error) notes.push(r.error); else { add("products", r.rows); if (r.truncated) notes.push("products: truncated"); } }
      if (wb.SheetNames.length) XLSX.writeFile(wb, exportFileName(org.name, iso(new Date())));
      else notes.push(t("Nothing exported.", "لم يُصدَّر شيء."));
    } catch (e) { notes.push(e instanceof Error ? e.message : String(e)); }
    setLog(notes); setBusy(false);
  };

  return (
    <div className="space-y-4 p-4 md:p-6" data-testid="dx-page">
      <div><h1 className="text-xl font-black text-slate-100">{t("Data export / backup", "تصدير البيانات / نسخة احتياطية")}</h1>
        <p className="text-xs text-slate-400">{t("Downloads an Excel file to this device only. Read-only; nothing is uploaded or changed.", "ينزّل ملف Excel على هذا الجهاز فقط. قراءة فقط، لا يُرفع ولا يتغيّر شيء.")}</p></div>
      <div className={`${CARD} p-4 space-y-3`}>
        <div className="grid gap-1.5 sm:grid-cols-2">
          {DATASETS.map((d) => (<label key={d.key} className="flex items-center gap-2 text-sm text-slate-200 rounded-lg border border-slate-800 bg-slate-950/50 px-3 py-2"><input type="checkbox" checked={sel[d.key]} onChange={(e) => setSel({ ...sel, [d.key]: e.target.checked })} data-testid={`dx-${d.key}`} />{t(d.en, d.ar)}{d.dated && <span className="text-[10px] text-slate-400">({t("by period", "حسب الفترة")})</span>}</label>))}
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <div><label className="block text-[11px] font-bold text-slate-400 mb-1">{t("From", "من")}</label><DatePicker value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} className={INPUT} /></div>
          <div><label className="block text-[11px] font-bold text-slate-400 mb-1">{t("To", "إلى")}</label><DatePicker value={to} onChange={(e) => e.target.value && setTo(e.target.value)} className={INPUT} /></div>
          <button className={BTN} onClick={() => void run()} disabled={busy || !org || !Object.values(sel).some(Boolean)} data-testid="dx-run"><Download size={14} />{busy ? t("Exporting…", "جارٍ التصدير…") : t("Export Excel", "تصدير Excel")}</button>
        </div>
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-2.5 text-[11px] text-slate-200">{t("The file contains financial data: keep it private and do not share it by public links.", "الملف يحوي بيانات مالية: احتفظ به بسرية ولا تشاركه عبر روابط عامة.")}</div>
        {log.length > 0 && <ul className="text-[11px] text-slate-300 space-y-0.5" data-testid="dx-log">{log.map((l, i) => <li key={i} dir="ltr" className="text-start">{l}</li>)}</ul>}
      </div>
    </div>
  );
}
