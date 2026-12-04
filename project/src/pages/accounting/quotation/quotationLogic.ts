// منطق نقي لشاشة عروض الأسعار: ترقيم، حالة فعلية (منتهٍ)، فلاتر متقدمة، ملخصات.
import type { GLQuotation } from "../../lib/accountingDb";
import { smartMatch } from "../../lib/smartSearch";

export type QStatus = GLQuotation["status"];
export type QSort = "date_desc" | "date_asc" | "total_desc" | "total_asc" | "no_desc" | "no_asc";

export const quoteNo = (q: Pick<GLQuotation, "quotation_year" | "quotation_no">): string =>
  `QT-${q.quotation_year}-${String(q.quotation_no).padStart(4, "0")}`;

/** الحالة الفعلية: مسودة/مرسل مع انتهاء الصلاحية تُعرض «منتهٍ» دون تغيير المخزّن. */
export function effStatus(q: Pick<GLQuotation, "status" | "valid_until" | "invoice_id">, today: string): QStatus {
  if (q.invoice_id) return "converted";
  if ((q.status === "draft" || q.status === "sent") && q.valid_until && q.valid_until < today) return "expired";
  return q.status;
}

export type QFilters = {
  text: string; status: string; partyId: string; min: string; max: string; sort: QSort;
};
export const EMPTY_FILTERS: QFilters = { text: "", status: "", partyId: "", min: "", max: "", sort: "date_desc" };

export function filterQuotations(rows: GLQuotation[], partyName: (q: GLQuotation) => string, f: QFilters, today: string): GLQuotation[] {
  const text = f.text.trim();
  const min = f.min.trim() === "" ? null : Number(f.min);
  const max = f.max.trim() === "" ? null : Number(f.max);
  const out = rows.filter((q) => {
    if (f.status && effStatus(q, today) !== f.status) return false;
    if (f.partyId && String(q.party_id ?? "") !== f.partyId) return false;
    const total = Number(q.total) || 0;
    if (min != null && Number.isFinite(min) && total < min) return false;
    if (max != null && Number.isFinite(max) && total > max) return false;
    if (!text) return true;
    const itemsText = (q.items || []).map((i) => i.description).join(" ");
    return smartMatch(text, String(q.quotation_no), quoteNo(q), partyName(q), q.notes ?? "", itemsText, q.date);
  });
  const num = (v: unknown): number => Number(v) || 0;
  const cmp: Record<QSort, (a: GLQuotation, b: GLQuotation) => number> = {
    date_desc: (a, b) => b.date.localeCompare(a.date) || num(b.quotation_no) - num(a.quotation_no),
    date_asc: (a, b) => a.date.localeCompare(b.date) || num(a.quotation_no) - num(b.quotation_no),
    total_desc: (a, b) => num(b.total) - num(a.total),
    total_asc: (a, b) => num(a.total) - num(b.total),
    no_desc: (a, b) => num(b.quotation_year) - num(a.quotation_year) || num(b.quotation_no) - num(a.quotation_no),
    no_asc: (a, b) => num(a.quotation_year) - num(b.quotation_year) || num(a.quotation_no) - num(b.quotation_no),
  };
  return [...out].sort(cmp[f.sort]);
}

export type QSummary = { count: number; total: number; open: number; converted: number; convertedPct: number; byStatus: Record<string, number> };

export function summarize(rows: GLQuotation[], today: string): QSummary {
  const byStatus: Record<string, number> = {};
  let total = 0; let open = 0; let converted = 0;
  for (const q of rows) {
    const st = effStatus(q, today);
    byStatus[st] = (byStatus[st] || 0) + 1;
    const v = Number(q.total) || 0;
    total += v;
    if (st === "converted") converted += v;
    else if (st === "draft" || st === "sent" || st === "accepted") open += v;
  }
  const r2 = (n: number): number => Math.round(n * 100) / 100;
  return { count: rows.length, total: r2(total), open: r2(open), converted: r2(converted), convertedPct: total > 0 ? Math.round((converted / total) * 100) : 0, byStatus };
}
