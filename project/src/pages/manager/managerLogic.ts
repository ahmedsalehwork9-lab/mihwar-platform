// =============================================================
// managerLogic.ts — أرقام لوحة المدير (دوال نقية قابلة للاختبار). لا تُنشئ بيانات: تلخّص ما يُجلب من الوحدات الأخرى.
// المبيعات هنا إجمالي الفواتير غير الملغاة/المسودة قبل المرتجعات؛ المقارنة بنفس الفترة (من أول الشهر إلى نفس اليوم) من الشهر السابق.
// =============================================================
export type InvLite = { date: string; total: number; status?: string | null };
const EXCLUDED = /^(draft|void|voided|cancel|cancelled|canceled)$/i;
const r2 = (n: number): number => Math.round((Number(n) || 0) * 100) / 100;
const iso = (y: number, m: number, d: number): string => new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10);

export type Windows = { today: string; monthFrom: string; prevFrom: string; prevTo: string; prevMonthEnd: string };
/** نوافذ المقارنة: الشهر الحالي حتى اليوم، والشهر السابق حتى نفس رقم اليوم (مقصوصًا على نهاية ذلك الشهر). */
export function windowsOf(today: string): Windows {
  const y = Number(today.slice(0, 4)), m = Number(today.slice(5, 7)), d = Number(today.slice(8, 10));
  const py = m === 1 ? y - 1 : y, pm = m === 1 ? 12 : m - 1;
  const prevMonthEnd = new Date(Date.UTC(py, pm, 0)).toISOString().slice(0, 10);
  const prevTo = iso(py, pm, Math.min(d, Number(prevMonthEnd.slice(8, 10))));
  return { today, monthFrom: iso(y, m, 1), prevFrom: iso(py, pm, 1), prevTo, prevMonthEnd };
}

export const deltaPct = (cur: number, prev: number): number | null => (prev > 0.004 ? Math.round(((cur - prev) / prev) * 1000) / 10 : null);

export type SalesStats = {
  today: number; todayCount: number; month: number; monthCount: number; prev: number; delta: number | null;
  /** المرتجعات (بنفس نوافذ التواريخ) والصافي = المبيعات − المرتجعات */
  returnsToday: number; returnsMonth: number; returnsPrev: number; netToday: number; netMonth: number; netPrev: number;
};
const sumIn = (rows: InvLite[], from: string, to: string): number => r2(rows.filter((i) => !(i.status && EXCLUDED.test(i.status)) && i.date >= from && i.date <= to).reduce((s, i) => s + (Number(i.total) || 0), 0));
/** إحصاءات المبيعات؛ تمرير المرتجعات يجعل الدلتا على الصافي (المبيعات − المرتجعات). */
export function salesStats(invs: InvLite[], w: Windows, returns: InvLite[] = []): SalesStats {
  let today = 0, todayCount = 0, month = 0, monthCount = 0, prev = 0;
  for (const i of invs) {
    if (i.status && EXCLUDED.test(i.status)) continue;
    const v = Number(i.total) || 0;
    if (i.date === w.today) { today += v; todayCount++; }
    if (i.date >= w.monthFrom && i.date <= w.today) { month += v; monthCount++; }
    else if (i.date >= w.prevFrom && i.date <= w.prevTo) prev += v;
  }
  today = r2(today); month = r2(month); prev = r2(prev);
  const returnsToday = sumIn(returns, w.today, w.today), returnsMonth = sumIn(returns, w.monthFrom, w.today), returnsPrev = sumIn(returns, w.prevFrom, w.prevTo);
  const netToday = r2(today - returnsToday), netMonth = r2(month - returnsMonth), netPrev = r2(prev - returnsPrev);
  return { today, todayCount, month, monthCount, prev, delta: deltaPct(netMonth, netPrev), returnsToday, returnsMonth, returnsPrev, netToday, netMonth, netPrev };
}

export type DayPoint = { date: string; value: number };
/** مبيعات كل يوم من أول الشهر حتى اليوم (الأيام الفارغة صفر) لرسم المنحنى. */
export function dailySeries(invs: InvLite[], w: Windows): DayPoint[] {
  const by = new Map<string, number>();
  for (const i of invs) { if ((i.status && EXCLUDED.test(i.status)) || i.date < w.monthFrom || i.date > w.today) continue; by.set(i.date, (by.get(i.date) || 0) + (Number(i.total) || 0)); }
  const out: DayPoint[] = []; const days = Number(w.today.slice(8, 10));
  for (let d = 1; d <= days; d++) { const k = `${w.today.slice(0, 8)}${String(d).padStart(2, "0")}`; out.push({ date: k, value: r2(by.get(k) || 0) }); }
  return out;
}

export type DueRow = { name: string; balance: number; overdue: number };
export type Receivables = { total: number; overdue: number; overdueCount: number; top: DueRow[] };
export function receivablesOf(rows: { party: { name: string; type: string }; balance: number; overdue: number }[]): Receivables {
  const cust = rows.filter((r) => r.party.type === "customer");
  const due = cust.filter((r) => r.balance > 0.004);
  const od = cust.filter((r) => r.overdue > 0.004);
  return {
    total: r2(due.reduce((s, r) => s + r.balance, 0)), overdue: r2(od.reduce((s, r) => s + r.overdue, 0)), overdueCount: od.length,
    top: [...od].sort((a, b) => b.overdue - a.overdue).slice(0, 5).map((r) => ({ name: r.party.name, balance: r2(r.balance), overdue: r2(r.overdue) })),
  };
}

export type CashRow = { name: string; kind: string; balance: number };
export function cashSummary(rows: CashRow[]): { total: number; negative: CashRow[]; top: CashRow[] } {
  return { total: r2(rows.reduce((s, r) => s + r.balance, 0)), negative: rows.filter((r) => r.balance < -0.004), top: [...rows].sort((a, b) => b.balance - a.balance).slice(0, 5) };
}

export type StockCounts = { out: number; critical: number; low: number; total: number };
export function stockCounts(suggestions: { urgency: "out" | "critical" | "low" }[]): StockCounts {
  const c = { out: 0, critical: 0, low: 0, total: suggestions.length };
  for (const s of suggestions) c[s.urgency]++;
  return c;
}
