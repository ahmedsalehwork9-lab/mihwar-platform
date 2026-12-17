// =============================================================
// agingLogic.ts — أعمار الفواتير الآجلة المفتوحة بعد خصم الروابط، مجمَّعة لكل عميل (دوال نقية).
// الاستحقاق: due_date إن وُجد، وإلا تاريخ الفاتورة + أيام ائتمان العميل. «غير مستحق» = لم يحن موعده بعد.
// =============================================================
export type AgeInv = { partyId: number; partyName: string; no: string; date: string; dueDate: string | null; creditDays: number; outstanding: number };
export type Bucket = "current" | "d30" | "d60" | "d90" | "d90p";
export const BUCKETS: Bucket[] = ["current", "d30", "d60", "d90", "d90p"];
export type AgeRow = { partyId: number; partyName: string; count: number; total: number } & Record<Bucket, number>;

const r2 = (x: unknown): number => Math.round((Number(x) || 0) * 100) / 100;
const day = (s: string): number => new Date(`${s.slice(0, 10)}T00:00:00Z`).getTime();

export function dueOf(inv: Pick<AgeInv, "date" | "dueDate" | "creditDays">): string {
  if (inv.dueDate) return inv.dueDate.slice(0, 10);
  return new Date(day(inv.date) + Math.max(0, Math.round(Number(inv.creditDays) || 0)) * 86400000).toISOString().slice(0, 10);
}
export const daysOverdue = (due: string, today: string): number => Math.floor((day(today) - day(due)) / 86400000);
export function bucketOf(over: number): Bucket { return over <= 0 ? "current" : over <= 30 ? "d30" : over <= 60 ? "d60" : over <= 90 ? "d90" : "d90p"; }

const zero = (partyId: number, partyName: string): AgeRow => ({ partyId, partyName, count: 0, total: 0, current: 0, d30: 0, d60: 0, d90: 0, d90p: 0 });
export function buildAging(invs: AgeInv[], today: string): { rows: AgeRow[]; totals: AgeRow } {
  const m = new Map<number, AgeRow>(); const totals = zero(0, "");
  for (const i of invs) {
    const o = r2(i.outstanding); if (!(o > 0.005)) continue;
    const b = bucketOf(daysOverdue(dueOf(i), today));
    const r = m.get(i.partyId) ?? zero(i.partyId, i.partyName);
    r[b] = r2(r[b] + o); r.total = r2(r.total + o); r.count++; m.set(i.partyId, r);
    totals[b] = r2(totals[b] + o); totals.total = r2(totals.total + o); totals.count++;
  }
  return { rows: [...m.values()].sort((a, b) => b.total - a.total || a.partyName.localeCompare(b.partyName)), totals };
}
