// =============================================================
// forecastLogic.ts — توقع التدفق النقدي الأسبوعي (قراءة فقط، لا كتابة).
// المدخلات: المتبقي المفتوح من العملاء/الموردين بتواريخ استحقاقه (FIFO كما في الأعمار)، ورصيد النقدية الحالي.
// الافتراضات (قابلة للتعديل): نسبة التحصيل، الأسبوع الذي يُفترض فيه تحصيل/سداد المتأخر، ومصروفات أسبوعية ثابتة.
// =============================================================
export type OpenItem = { due: string; amt: number };

const z = (n: number): string => String(n).padStart(2, "0");
const iso = (d: Date): string => `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
export const addDays = (s: string, n: number): string => { const [y, m, d] = s.split("-").map(Number); return iso(new Date(y, (m || 1) - 1, (d || 1) + n)); };
const daysBetween = (a: string, b: string): number => Math.round((new Date(b + "T00:00:00").getTime() - new Date(a + "T00:00:00").getTime()) / 86400000);
const r2 = (n: number): number => Math.round(n * 100) / 100;

/** المتبقي المفتوح بعد تطبيق المدفوعات على الأقدم (نفس منطق partyAging) مع تاريخ استحقاق كل بند. */
export function openItemsOf(lines: { date: string; debit: number; credit: number }[], type: string, creditDays: number): OpenItem[] {
  const chargeIsDebit = type === "customer";
  const sorted = [...lines].sort((a, b) => (a.date || "").localeCompare(b.date || ""));
  const open: OpenItem[] = [];
  for (const l of sorted) {
    const charge = chargeIsDebit ? Number(l.debit) || 0 : Number(l.credit) || 0;
    const pay = chargeIsDebit ? Number(l.credit) || 0 : Number(l.debit) || 0;
    if (charge > 0) open.push({ due: addDays(l.date, creditDays || 0), amt: charge });
    if (pay > 0) {
      let p = pay;
      while (p > 1e-9 && open.length) { if (open[0].amt <= p + 1e-9) { p -= open[0].amt; open.shift(); } else { open[0].amt -= p; p = 0; } }
    }
  }
  return open;
}

export type ForecastOpts = {
  startDate: string; weeks: number; openingCash: number;
  receivables: OpenItem[]; payables: OpenItem[];
  collectPct: number;        // نسبة ما يُحصَّل فعلًا من الذمم المدينة (0-100)
  overdueWeek: number;       // الأسبوع (1..weeks) الذي يُفترض فيه تحصيل/سداد المتأخر
  weeklyFixed: number;       // مصروفات ثابتة أسبوعية (رواتب/إيجار..) تُضاف كل أسبوع
};
export type ForecastWeek = { idx: number; from: string; to: string; inflow: number; outflow: number; fixed: number; net: number; closing: number };
export type Forecast = { weeks: ForecastWeek[]; minClosing: number; minWeek: number | null; firstNegative: number | null; totalIn: number; totalOut: number; overdueIn: number; overdueOut: number; beyondIn: number; beyondOut: number };

export function buildForecast(o: ForecastOpts): Forecast {
  const n = Math.max(1, Math.min(52, Math.floor(o.weeks)));
  const pct = Math.max(0, Math.min(100, o.collectPct)) / 100;
  const ow = Math.max(1, Math.min(n, Math.floor(o.overdueWeek) || 1));
  const inflow = new Array<number>(n).fill(0); const outflow = new Array<number>(n).fill(0);
  let overdueIn = 0, overdueOut = 0, beyondIn = 0, beyondOut = 0;
  const place = (items: OpenItem[], arr: number[], isIn: boolean): void => {
    for (const it of items) {
      const amt = it.amt * (isIn ? pct : 1);
      const d = daysBetween(o.startDate, it.due);
      if (d < 0) { arr[ow - 1] += amt; if (isIn) overdueIn += amt; else overdueOut += amt; continue; }
      const w = Math.floor(d / 7);
      if (w >= n) { if (isIn) beyondIn += amt; else beyondOut += amt; continue; }
      arr[w] += amt;
    }
  };
  place(o.receivables, inflow, true); place(o.payables, outflow, false);
  const weeks: ForecastWeek[] = []; let bal = o.openingCash;
  let minClosing = o.openingCash; let minWeek: number | null = null; let firstNegative: number | null = null;
  for (let i = 0; i < n; i++) {
    const fixed = Math.max(0, o.weeklyFixed || 0);
    const net = inflow[i] - outflow[i] - fixed; bal += net;
    weeks.push({ idx: i + 1, from: addDays(o.startDate, i * 7), to: addDays(o.startDate, i * 7 + 6), inflow: r2(inflow[i]), outflow: r2(outflow[i]), fixed: r2(fixed), net: r2(net), closing: r2(bal) });
    if (bal < minClosing || minWeek == null) { if (bal < minClosing) minClosing = bal; if (minWeek == null || bal <= minClosing) minWeek = i + 1; }
    if (firstNegative == null && bal < 0) firstNegative = i + 1;
  }
  return { weeks, minClosing: r2(minClosing), minWeek, firstNegative, totalIn: r2(inflow.reduce((s, x) => s + x, 0)), totalOut: r2(outflow.reduce((s, x) => s + x, 0) + Math.max(0, o.weeklyFixed || 0) * n), overdueIn: r2(overdueIn), overdueOut: r2(overdueOut), beyondIn: r2(beyondIn), beyondOut: r2(beyondOut) };
}
