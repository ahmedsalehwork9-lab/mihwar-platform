// =============================================================
// dailyLogic.ts — ملخص اليوم (دوال نقية): مبيعات ومشتريات اليوم + المهام والمستندات.
// الفواتير المسودة أو الملغاة لا تُحسب.
// =============================================================
import type { OfficeAttention } from "./collectionLogic";

export type DayInvoice = { total: number | string | null; status?: string | null };
export type DaySummary = { salesCount: number; salesTotal: number; purchCount: number; purchTotal: number; tasks: number; docs: number };

const EXCLUDED = new Set(["draft", "cancelled", "canceled", "void", "voided"]);
const r2 = (n: number): number => Math.round((Number(n) || 0) * 100) / 100;

export function sumInvoices(rows: DayInvoice[]): { count: number; total: number } {
  let count = 0; let total = 0;
  for (const r of rows) { if (EXCLUDED.has(String(r.status ?? "").toLowerCase())) continue; count++; total += Number(r.total) || 0; }
  return { count, total: r2(total) };
}

export function daySummary(sales: DayInvoice[], purchases: DayInvoice[], office: OfficeAttention | null): DaySummary {
  const s = sumInvoices(sales); const p = sumInvoices(purchases);
  return { salesCount: s.count, salesTotal: s.total, purchCount: p.count, purchTotal: p.total, tasks: office?.tasks ?? 0, docs: office?.docs ?? 0 };
}

/** هل هناك ما يُعرض؟ (لا نُظهر بطاقة فارغة تمامًا) */
export const hasActivity = (d: DaySummary): boolean => d.salesCount + d.purchCount + d.tasks + d.docs > 0;
