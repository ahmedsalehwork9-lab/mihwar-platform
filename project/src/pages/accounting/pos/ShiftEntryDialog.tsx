// =============================================================
// src/pages/accounting/pos/ShiftEntryDialog.tsx
// يُفتح عند الضغط على قيد وردية نقطة البيع في دفتر القيود: بيانات الوردية + ملخص الصندوق + فواتيرها.
// =============================================================
import { useEffect, useState } from "react";
import { X, Printer } from "lucide-react";
import { supabase } from "../../lib/supabase";
import * as DB from "../../lib/accountingDb";

export type ShiftEntryRow = { id: number; sales_entry_id: number | null; cashier: string | null; opened_at: string; closed_at: string | null; status: string; opening_cash: number; closing_cash: number | null; expected_cash: number | null; branch_id: number | null };
const fmt = (n: number) => (Number(n) || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dtL = (s: string | null, loc: string) => { if (!s) return "—"; try { return new Date(s).toLocaleString(loc, { dateStyle: "short", timeStyle: "short" }); } catch { return s; } };

export function ShiftEntryDialog({ orgId, shift, jv, t, dir, onClose }: { orgId: number; shift: ShiftEntryRow; jv?: string; t: (en: string, ar: string) => string; dir: "rtl" | "ltr"; onClose: () => void }) {
  const [inv, setInv] = useState<{ id: number; invoice_no: number; invoice_year: number; customer_name: string | null; payment_type: string; total: number; date: string }[]>([]);
  const [sum, setSum] = useState<DB.ShiftSummary | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const { data, error } = await supabase.from("gl_sales_invoices").select("id,invoice_no,invoice_year,customer_name,payment_type,total,date").eq("organization_id", orgId).eq("shift_id", shift.id).order("invoice_no");
        if (error) throw error;
        const s = await DB.shiftSummary(orgId, shift as unknown as DB.GLShift);
        if (alive) { setInv((data as any[]) || []); setSum(s); }
      } catch (e) { if (alive) setErr(typeof navigator !== "undefined" && navigator.onLine === false ? t("Invoices of the shift need an internet connection.", "فواتير الوردية تحتاج اتصالًا بالإنترنت.") : (e instanceof Error ? e.message : String(e))); }
    })();
    return () => { alive = false; };
  }, [orgId, shift]);
  const loc = dir === "rtl" ? "ar-EG" : "en-GB";
  const dt = (s: string | null) => dtL(s, loc);
  const diff = shift.closing_cash != null && shift.expected_cash != null ? Math.round((shift.closing_cash - shift.expected_cash) * 100) / 100 : null;
  const pay = (p: string) => (p === "cash" ? t("Cash", "نقدي") : p === "card" ? t("Card", "شبكة") : p === "credit" ? t("Credit", "آجل") : t("Split", "تقسيم"));
  const doPrint = () => {
    const w = window.open("", "_blank", "width=800,height=700"); if (!w) return;
    const kv = (k: string, v: string) => `<tr><td>${k}</td><td style="direction:ltr;text-align:${dir === "rtl" ? "left" : "right"}">${v}</td></tr>`;
    const rows = inv.map((i) => `<tr><td>#${i.invoice_no}/${i.invoice_year}</td><td>${i.customer_name || t("Cash", "نقدي")}</td><td>${pay(i.payment_type)}</td><td style="direction:ltr">${fmt(i.total)}</td></tr>`).join("");
    const dtxt = diff == null ? "—" : diff === 0 ? t("Matches", "مطابق") : diff > 0 ? `${t("Over", "زيادة")} ${fmt(diff)}` : `${t("Short", "عجز")} ${fmt(-diff)}`;
    w.document.write(`<html dir="${dir}"><head><meta charset="UTF-8"><title>${t("POS shift", "وردية نقطة البيع")} #${shift.id}</title><style>body{font-family:Tahoma,Arial,sans-serif;color:#111;max-width:720px;margin:0 auto;padding:12px}table{border-collapse:collapse;width:100%;font-size:12px;margin-bottom:10px}td,th{border:1px solid #999;padding:4px 8px}th{background:#eee}h3{margin:6px 0}</style></head><body>
      <h3>${t("POS shift", "وردية نقطة البيع")} #${shift.id}${jv ? " — " + jv : ""}</h3>
      <table>${kv(t("Cashier", "الكاشير"), shift.cashier ?? "—")}${kv(t("Opened", "الفتح"), dt(shift.opened_at))}${kv(t("Closed", "الإغلاق"), shift.status === "open" ? t("Open", "مفتوحة") : dt(shift.closed_at))}
      ${kv(t("Opening cash", "الافتتاحي"), fmt(shift.opening_cash))}${kv(t("Expected", "المتوقّع"), shift.expected_cash == null ? "—" : fmt(shift.expected_cash))}${kv(t("Actual", "الفعلي"), shift.closing_cash == null ? "—" : fmt(shift.closing_cash))}${kv(t("Difference", "الفرق"), dtxt)}</table>
      ${sum ? `<table>${kv(t("Invoices", "الفواتير"), String(sum.count))}${kv(t("Sales", "المبيعات"), fmt(sum.salesTotal))}${kv(t("Cash", "نقدي"), fmt(sum.cashCollected))}${kv(t("Card", "شبكة"), fmt(sum.cardCollected))}${kv(t("Credit", "آجل"), fmt(sum.creditTotal))}${kv(t("Expenses", "مصروفات"), fmt(sum.expenses))}</table>` : ""}
      <table><tr><th>#</th><th>${t("Customer", "العميل")}</th><th>${t("Payment", "الدفع")}</th><th>${t("Total", "الإجمالي")}</th></tr>${rows}</table></body></html>`);
    w.document.close(); w.focus(); w.print();
  };
  return (
    <div className="fixed inset-0 z-[60] bg-black/70 flex items-center justify-center p-3" dir={dir} onClick={onClose}>
      <div data-testid="shift-entry-dialog" className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-2xl max-h-[88vh] overflow-hidden flex flex-col" onClick={(e) => e.stopPropagation()}>
        <div className="p-3 border-b border-slate-800 flex items-center justify-between">
          <b className="text-sm text-white">{t("POS shift", "وردية نقطة البيع")} #{shift.id} {jv ? <> — <span className="font-mono [direction:ltr] inline-block text-blue-400">{jv}</span></> : null}</b>
          <div className="flex gap-1.5">
            <button onClick={doPrint} data-testid="shift-print" title={t("Print", "طباعة")} className="w-8 h-8 rounded-lg bg-slate-800 text-slate-300 flex items-center justify-center hover:bg-slate-700"><Printer size={14} /></button>
            <button onClick={onClose} className="w-8 h-8 rounded-lg bg-slate-800 text-slate-300 flex items-center justify-center hover:bg-slate-700"><X size={14} /></button>
          </div>
        </div>
        <div className="overflow-y-auto p-3 space-y-3 text-xs text-slate-200">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {([[t("Cashier", "الكاشير"), shift.cashier ?? "—"], [t("Opened", "الفتح"), dt(shift.opened_at)], [t("Closed", "الإغلاق"), shift.status === "open" ? t("Open", "مفتوحة") : dt(shift.closed_at)],
              [t("Opening cash", "الافتتاحي"), fmt(shift.opening_cash)], [t("Expected", "المتوقّع"), shift.expected_cash == null ? "—" : fmt(shift.expected_cash)], [t("Actual", "الفعلي"), shift.closing_cash == null ? "—" : fmt(shift.closing_cash)]] as [string, string][]).map(([k, v]) => (
              <div key={k} className="rounded-xl bg-slate-800/60 px-3 py-2"><div className="text-[10px] text-slate-400">{k}</div><div className="font-bold font-mono [direction:ltr] text-right">{v}</div></div>))}
          </div>
          {diff != null && <div className={`text-center font-bold ${diff === 0 ? "text-emerald-400" : diff > 0 ? "text-sky-400" : "text-red-400"}`}>{diff === 0 ? t("Matches ✓", "مطابق ✓") : diff > 0 ? `${t("Over", "زيادة")} ${fmt(diff)}` : `${t("Short", "عجز")} ${fmt(-diff)}`}</div>}
          {sum && <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {([[t("Invoices", "الفواتير"), String(sum.count)], [t("Sales", "المبيعات"), fmt(sum.salesTotal)], [t("Cash", "نقدي"), fmt(sum.cashCollected)], [t("Card", "شبكة"), fmt(sum.cardCollected)], [t("Credit", "آجل"), fmt(sum.creditTotal)], [t("Expenses", "مصروفات"), fmt(sum.expenses)]] as [string, string][]).map(([k, v]) => (
              <div key={k} className="rounded-xl bg-slate-800/40 px-3 py-2"><div className="text-[10px] text-slate-400">{k}</div><div className="font-bold font-mono [direction:ltr] text-right">{v}</div></div>))}
          </div>}
          {err && <div className="text-red-300">{err}</div>}
          <div className="rounded-xl border border-slate-800 overflow-hidden">
            {inv.length === 0 ? <div className="p-4 text-center text-slate-500">{t("No invoices.", "لا فواتير.")}</div> : inv.map((i) => (
              <div key={i.id} className="flex items-center gap-2 px-3 py-2 border-b border-slate-800/60 last:border-0">
                <span className="font-mono [direction:ltr] w-16 text-slate-300">#{i.invoice_no}</span>
                <span className="flex-1 truncate text-slate-400">{i.customer_name || t("Cash", "نقدي")}</span>
                <span className="px-2 py-0.5 rounded-full text-[10px] bg-slate-700 text-slate-300">{pay(i.payment_type)}</span>
                <span className="font-mono font-bold text-emerald-300 [direction:ltr] w-20 text-left">{fmt(i.total)}</span>
              </div>))}
          </div>
        </div>
      </div>
    </div>
  );
}
