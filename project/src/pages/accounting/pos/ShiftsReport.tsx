// =============================================================
// src/pages/accounting/pos/ShiftsReport.tsx
// تقرير الإغلاقات (الورديات): الافتتاح/المتوقّع/الفعلي/الفرق لكل وردية + مبيعاتها.
// يعمل بلا إنترنت من آخر نسخة محفوظة، ويُظهر الإغلاقات المنتظرة للرفع بعلامة «بانتظار الرفع».
// =============================================================
import { useEffect, useMemo, useState } from "react";
import { X, Printer, Download } from "lucide-react";
import DatePicker from "../../../components/ui/DatePicker";
import { supabase } from "../../lib/supabase";
import { saveCache, loadCache, cacheKey } from "../../../lib/offline/cache";
import { listOps } from "../../../lib/offline/queue";
import { SHIFT_CLOSE_OP, type ShiftClosePayload } from "./offlineShift";
import { ShiftEntryDialog, type ShiftEntryRow } from "./ShiftEntryDialog";

type Row = { id: number; cashier: string | null; opened_at: string; closed_at: string | null; opening_cash: number; expected_cash: number | null; closing_cash: number | null; status: string; invoices: number; sales: number; pending?: boolean };
const r2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;
const fmt = (n: number) => (Number(n) || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const d10 = (s: string | null) => (s ? s.slice(0, 10) : "");
const dtL = (s: string | null, loc: string) => { if (!s) return "—"; try { return new Date(s).toLocaleString(loc, { dateStyle: "short", timeStyle: "short" }); } catch { return s; } };
const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

export function ShiftsReport({ orgId, branchId, branchName, shopName, t, dir, onClose }: { orgId: number; branchId: number; branchName: string; shopName?: string; t: (en: string, ar: string) => string; dir: "rtl" | "ltr"; onClose: () => void }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [from, setFrom] = useState(() => { const d = new Date(); d.setDate(d.getDate() - 30); return d.toISOString().slice(0, 10); });
  const [to, setTo] = useState(() => new Date().toISOString().slice(0, 10));
  const [q, setQ] = useState("");
  const [fromCache, setFromCache] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [sel, setSel] = useState<Row | null>(null);
  const key = cacheKey("pos-shifts-report", branchId);
  const loc = dir === "rtl" ? "ar-EG" : "en-GB";
  const dt = (s: string | null) => dtL(s, loc);
  const stTxt = (r: Row) => (r.pending ? t("Pending upload", "بانتظار الرفع") : r.status === "open" ? t("Open", "مفتوحة") : t("Closed", "مغلقة"));

  useEffect(() => {
    let alive = true;
    (async () => {
      setLoading(true);
      let base: Row[] = [];
      try {
        if (typeof navigator !== "undefined" && navigator.onLine === false) throw new Error("Failed to fetch");
        const { data, error } = await supabase.from("gl_pos_shifts").select("*").eq("organization_id", orgId).eq("branch_id", branchId).order("opened_at", { ascending: false }).limit(400);
        if (error) throw error;
        const shifts = (data as any[]) || [];
        const sums = new Map<number, { n: number; s: number }>();
        if (shifts.length) {
          const { data: inv } = await supabase.from("gl_sales_invoices").select("shift_id,total").eq("organization_id", orgId).in("shift_id", shifts.map((s) => s.id));
          for (const i of (inv as any[]) || []) { const c = sums.get(i.shift_id) ?? { n: 0, s: 0 }; c.n++; c.s += Number(i.total) || 0; sums.set(i.shift_id, c); }
        }
        base = shifts.map((s) => ({ id: s.id, cashier: s.cashier, opened_at: s.opened_at, closed_at: s.closed_at, opening_cash: Number(s.opening_cash) || 0, expected_cash: s.expected_cash == null ? null : Number(s.expected_cash), closing_cash: s.closing_cash == null ? null : Number(s.closing_cash), status: s.status, invoices: sums.get(s.id)?.n ?? 0, sales: r2(sums.get(s.id)?.s ?? 0) }));
        saveCache(key, base).catch(() => {});
        if (alive) setFromCache(false);
      } catch {
        const c = await loadCache<Row[]>(key);
        base = c?.data ?? []; if (alive) { setFromCache(true); setSavedAt(c?.savedAt ?? null); }
      }
      // إغلاقات بانتظار الرفع
      try {
        const ops = (await listOps()).filter((o) => o.type === SHIFT_CLOSE_OP).map((o) => o.payload as ShiftClosePayload);
        for (const p of ops) {
          const hit = p.shift_id != null ? base.find((r) => r.id === p.shift_id) : undefined;
          if (hit) { hit.closing_cash = p.closing_cash; hit.closed_at = p.closed_at; hit.expected_cash = p.estimated_expected; hit.status = "closed"; hit.pending = true; }
          else base.unshift({ id: p.shift_id ?? 0, cashier: null, opened_at: p.closed_at, closed_at: p.closed_at, opening_cash: 0, expected_cash: p.estimated_expected, closing_cash: p.closing_cash, status: "closed", invoices: 0, sales: 0, pending: true });
        }
      } catch { /* بلا طابور */ }
      if (alive) { setRows(base); setLoading(false); }
    })();
    return () => { alive = false; };
  }, [orgId, branchId, key]);

  const shown = useMemo(() => {
    const nq = norm(q);
    return rows.filter((r) => d10(r.opened_at) >= from && d10(r.opened_at) <= to && (!nq || norm(`${r.id} ${r.cashier ?? ""}`).includes(nq)));
  }, [rows, from, to, q]);
  const diffOf = (r: Row) => (r.closing_cash == null || r.expected_cash == null ? null : r2(r.closing_cash - r.expected_cash));
  const tot = useMemo(() => shown.reduce((a, r) => { const d = diffOf(r); return { sales: a.sales + r.sales, inv: a.inv + r.invoices, over: a.over + (d && d > 0 ? d : 0), short: a.short + (d && d < 0 ? -d : 0) }; }, { sales: 0, inv: 0, over: 0, short: 0 }), [shown]);

  const exportCsv = () => {
    const head = ["#", t("Cashier", "الكاشير"), t("Opened", "الفتح"), t("Closed", "الإغلاق"), t("Opening", "افتتاحي"), t("Expected", "المتوقّع"), t("Actual", "الفعلي"), t("Diff", "الفرق"), t("Invoices", "الفواتير"), t("Sales", "المبيعات"), t("Status", "الحالة")];
    const lines = shown.map((r) => [r.id, r.cashier ?? "", r.opened_at, r.closed_at ?? "", r.opening_cash, r.expected_cash ?? "", r.closing_cash ?? "", diffOf(r) ?? "", r.invoices, r.sales, stTxt(r)]);
    const csv = "﻿" + [head, ...lines].map((l) => l.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" })); a.download = `shifts-${from}_${to}.csv`; a.click(); URL.revokeObjectURL(a.href);
  };
  const doPrint = () => {
    const w = window.open("", "_blank", "width=900,height=700"); if (!w) return;
    const tr = shown.map((r) => { const d = diffOf(r); return `<tr><td>${r.id || "—"}</td><td>${r.cashier ?? "—"}</td><td>${dt(r.opened_at)}</td><td>${dt(r.closed_at)}</td><td>${fmt(r.opening_cash)}</td><td>${r.expected_cash == null ? "—" : fmt(r.expected_cash)}</td><td>${r.closing_cash == null ? "—" : fmt(r.closing_cash)}</td><td>${d == null ? "—" : fmt(d)}</td><td>${r.invoices}</td><td>${fmt(r.sales)}</td><td>${stTxt(r)}</td></tr>`; }).join("");
    const th = [ "#", t("Cashier", "الكاشير"), t("Opened", "الفتح"), t("Closed", "الإغلاق"), t("Opening", "افتتاحي"), t("Expected", "المتوقّع"), t("Actual", "الفعلي"), t("Diff", "الفرق"), t("Invoices", "الفواتير"), t("Sales", "المبيعات"), t("Status", "الحالة") ].map((h) => `<th>${h}</th>`).join("");
    w.document.write(`<html dir="${dir}"><head><meta charset="UTF-8"><title>${t("Shift closings report", "تقرير الإغلاقات")}</title><style>body{font-family:Tahoma,Arial,sans-serif;color:#111}table{border-collapse:collapse;width:100%;font-size:12px}td,th{border:1px solid #999;padding:4px 6px;text-align:center}th{background:#eee}</style></head><body><h3>${t("Shift closings report", "تقرير الإغلاقات")} — ${branchName}</h3><div>${t("From", "من")} ${from} ${t("to", "إلى")} ${to}</div><table><tr>${th}</tr>${tr}</table><p>${t("Total sales", "إجمالي المبيعات")}: ${fmt(tot.sales)} — ${t("Over", "زيادة")}: ${fmt(tot.over)} — ${t("Short", "عجز")}: ${fmt(tot.short)}</p></body></html>`);
    w.document.close(); w.focus(); w.print();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-3" dir={dir} onClick={onClose}>
      <div data-testid="shifts-report" className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-5xl max-h-[88vh] overflow-hidden flex flex-col" onClick={(e) => e.stopPropagation()}>
        <div className="p-3 border-b border-slate-800 flex items-center gap-2 flex-wrap">
          <b className="text-sm text-white flex-1">{t("Shift closings report", "تقرير الإغلاقات")} — {branchName}</b>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Search cashier / #", "بحث بالكاشير أو الرقم")} className="bg-slate-950 border border-slate-700 rounded-lg text-white px-2 py-1.5 text-xs w-40 outline-none focus:border-blue-500" />
          <DatePicker value={from} onChange={(e) => setFrom(e.target.value)} className="bg-slate-950 border border-slate-700 rounded-lg text-white px-2 py-1 text-xs" />
          <DatePicker value={to} onChange={(e) => setTo(e.target.value)} className="bg-slate-950 border border-slate-700 rounded-lg text-white px-2 py-1 text-xs" />
          <button onClick={exportCsv} title="CSV" className="w-8 h-8 rounded-lg bg-slate-800 text-slate-300 flex items-center justify-center hover:bg-slate-700"><Download size={14} /></button>
          <button onClick={doPrint} title={t("Print", "طباعة")} className="w-8 h-8 rounded-lg bg-slate-800 text-slate-300 flex items-center justify-center hover:bg-slate-700"><Printer size={14} /></button>
          <button onClick={onClose} className="w-8 h-8 rounded-lg bg-slate-800 text-slate-300 flex items-center justify-center hover:bg-slate-700"><X size={14} /></button>
        </div>
        {fromCache && <div className="px-3 py-1.5 text-[11px] font-bold text-amber-400 bg-amber-500/10 border-b border-amber-500/30">{t("Offline — showing the last saved copy", "بلا إنترنت — آخر نسخة محفوظة")}{savedAt ? ` (${new Date(savedAt).toLocaleString(loc)})` : ""}</div>}
        <div className="overflow-auto flex-1">
          {loading ? <div className="p-8 text-center text-slate-500 text-sm">{t("Loading…", "جارٍ التحميل…")}</div> : shown.length === 0 ? <div className="p-8 text-center text-slate-500 text-sm">{t("No shifts in this period.", "لا ورديات في هذه الفترة.")}</div> : (
            <table className="w-full text-xs text-center">
              <thead className="sticky top-0 bg-slate-800 text-slate-300"><tr>{["#", t("Cashier", "الكاشير"), t("Opened", "الفتح"), t("Closed", "الإغلاق"), t("Opening", "افتتاحي"), t("Expected", "المتوقّع"), t("Actual", "الفعلي"), t("Diff", "الفرق"), t("Invoices", "الفواتير"), t("Sales", "المبيعات"), t("Status", "الحالة")].map((h, i) => <th key={i} className="px-2 py-2 font-bold">{h}</th>)}</tr></thead>
              <tbody>{shown.map((r, i) => { const d = diffOf(r); return (
                <tr key={`${r.id}-${i}`} onClick={() => { if (r.id > 0) setSel(r); }} data-testid="shift-row" title={r.id > 0 ? t("Open shift", "فتح الوردية") : undefined} className={`border-b border-slate-800/60 text-slate-200 ${r.id > 0 ? "cursor-pointer hover:bg-slate-800/60" : ""}`}>
                  <td className="px-2 py-2 font-mono [direction:ltr]">{r.id || "—"}</td><td className="px-2 py-2">{r.cashier ?? "—"}</td>
                  <td className="px-2 py-2">{dt(r.opened_at)}</td><td className="px-2 py-2">{dt(r.closed_at)}</td>
                  <td className="px-2 py-2 font-mono [direction:ltr]">{fmt(r.opening_cash)}</td><td className="px-2 py-2 font-mono [direction:ltr]">{r.expected_cash == null ? "—" : fmt(r.expected_cash)}</td>
                  <td className="px-2 py-2 font-mono [direction:ltr]">{r.closing_cash == null ? "—" : fmt(r.closing_cash)}</td>
                  <td className={`px-2 py-2 font-mono font-bold [direction:ltr] ${d == null ? "" : d === 0 ? "text-emerald-400" : d > 0 ? "text-sky-400" : "text-red-400"}`}>{d == null ? "—" : fmt(d)}</td>
                  <td className="px-2 py-2">{r.invoices}</td><td className="px-2 py-2 font-mono [direction:ltr]">{fmt(r.sales)}</td>
                  <td className="px-2 py-2">{r.pending ? <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300">{t("Pending upload", "بانتظار الرفع")}</span> : r.status === "open" ? <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300">{t("Open", "مفتوحة")}</span> : <span className="px-2 py-0.5 rounded-full bg-slate-700 text-slate-300">{t("Closed", "مغلقة")}</span>}</td>
                </tr>); })}</tbody>
            </table>)}
        </div>
        <div className="p-3 border-t border-slate-800 flex items-center gap-4 flex-wrap text-xs font-bold">
          <span className="text-slate-300">{t("Shifts", "الورديات")}: {shown.length}</span>
          <span className="text-slate-300">{t("Invoices", "الفواتير")}: {tot.inv}</span>
          <span className="text-emerald-400">{t("Sales", "المبيعات")}: <span className="font-mono [direction:ltr] inline-block">{fmt(tot.sales)}</span></span>
          <span className="text-sky-400">{t("Over", "زيادة")}: <span className="font-mono [direction:ltr] inline-block">{fmt(tot.over)}</span></span>
          <span className="text-red-400">{t("Short", "عجز")}: <span className="font-mono [direction:ltr] inline-block">{fmt(tot.short)}</span></span>
        </div>
      </div>
      {sel && <ShiftEntryDialog orgId={orgId} shopName={shopName} branchName={branchName} shift={{ id: sel.id, sales_entry_id: null, cashier: sel.cashier, opened_at: sel.opened_at, closed_at: sel.closed_at, status: sel.status, opening_cash: sel.opening_cash, closing_cash: sel.closing_cash, expected_cash: sel.expected_cash, branch_id: branchId } as ShiftEntryRow} t={t} dir={dir} onClose={() => setSel(null)} />}
    </div>
  );
}
