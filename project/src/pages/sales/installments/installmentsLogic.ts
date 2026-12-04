// =============================================================
// src/pages/sales/installments/installmentsLogic.ts
// أقساط الفواتير (متابعة فقط): جدولة، حالة القسط، توزيع دفعة على الأقدم، ملخص. دوال نقية؛ لا قيود محاسبية.
// =============================================================
export type Interval = "monthly" | "weekly" | "days";
export type SchedItem = { seq: number; due: string; amount: number };
const r2 = (x: number): number => Math.round(x * 100) / 100;

export function addMonthsISO(d: string, n: number): string {
  const [y, m, day] = d.split("-").map(Number); const t = new Date(Date.UTC(y, m - 1 + n, 1)); const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  t.setUTCDate(Math.min(day, last)); return t.toISOString().slice(0, 10);
}
export const addDaysISO = (d: string, n: number): string => new Date(new Date(`${d}T00:00:00Z`).getTime() + n * 86400000).toISOString().slice(0, 10);

export type SchedErr = "TOTAL" | "COUNT" | "DATE" | "DAYS" | "DOWN";
/** جدول متساوٍ؛ القسط الأخير يمتص فرق التقريب. downPayment (اختياري) قسط أول بتاريخ البداية قبل الباقي. */
export function buildSchedule(p: { total: number; count: number; first: string; interval: Interval; days?: number; down?: number }): { items: SchedItem[]; error: SchedErr | null } {
  const total = r2(p.total); const down = r2(p.down ?? 0);
  if (!(total > 0)) return { items: [], error: "TOTAL" };
  if (!Number.isInteger(p.count) || p.count < 1 || p.count > 120) return { items: [], error: "COUNT" };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p.first)) return { items: [], error: "DATE" };
  if (p.interval === "days" && !(Number.isInteger(p.days) && (p.days as number) >= 1 && (p.days as number) <= 365)) return { items: [], error: "DAYS" };
  if (down < 0 || down >= total) return { items: [], error: "DOWN" };
  const rest = r2(total - down); const per = Math.floor((rest / p.count) * 100) / 100; const out: SchedItem[] = []; let seq = 1; let sum = 0;
  if (down > 0) { out.push({ seq: seq++, due: p.first, amount: down }); sum += down; }
  for (let i = 0; i < p.count; i++) {
    const due = p.interval === "monthly" ? addMonthsISO(p.first, i + (down > 0 ? 1 : 0)) : addDaysISO(p.first, (p.interval === "weekly" ? 7 : (p.days as number)) * (i + (down > 0 ? 1 : 0)));
    const amount = i === p.count - 1 ? r2(total - sum) : per; out.push({ seq: seq++, due, amount }); sum = r2(sum + amount);
  }
  return { items: out, error: null };
}
export const SCHED_ERR_TXT: Record<SchedErr, { en: string; ar: string }> = {
  TOTAL: { en: "The total must be above zero.", ar: "الإجمالي يجب أن يكون أكبر من صفر." }, COUNT: { en: "Number of installments must be 1–120.", ar: "عدد الأقساط من 1 إلى 120." },
  DATE: { en: "Choose the first due date.", ar: "اختر تاريخ أول استحقاق." }, DAYS: { en: "Days between installments must be 1–365.", ar: "الأيام بين الأقساط من 1 إلى 365." }, DOWN: { en: "Down payment must be below the total.", ar: "الدفعة الأولى يجب أن تقل عن الإجمالي." },
};

export type Inst = { id: number; planId: number; seq: number; due: string; amount: number; paid: number };
export type InstState = "paid" | "partial" | "overdue" | "soon" | "upcoming";
export const remaining = (i: Inst): number => Math.max(0, r2(i.amount - i.paid));
export const daysBetween = (a: string, b: string): number => Math.round((new Date(`${a}T00:00:00Z`).getTime() - new Date(`${b}T00:00:00Z`).getTime()) / 86400000);
export function instState(i: Inst, today: string, soonDays = 7): InstState {
  if (remaining(i) <= 0) return "paid";
  if (i.due < today) return "overdue";
  if (i.paid > 0) return "partial";
  return daysBetween(i.due, today) <= soonDays ? "soon" : "upcoming";
}
export const STATE_TXT: Record<InstState, { en: string; ar: string; tone: string }> = {
  paid: { en: "Paid", ar: "مسدد", tone: "bg-emerald-500/20 text-emerald-300" }, partial: { en: "Partial", ar: "جزئي", tone: "bg-sky-500/20 text-sky-300" },
  overdue: { en: "Overdue", ar: "متأخر", tone: "bg-red-500/20 text-red-300" }, soon: { en: "Due soon", ar: "يستحق قريبًا", tone: "bg-amber-500/20 text-amber-300" }, upcoming: { en: "Upcoming", ar: "قادم", tone: "bg-slate-500/20 text-slate-300" },
};
/** توزيع دفعة على الأقدم استحقاقًا فالأقدم رقمًا؛ الباقي (زيادة) يُرجَع كما هو. */
export function allocate(list: Inst[], amount: number): { allocations: { id: number; amount: number }[]; leftover: number } {
  let left = r2(amount); const out: { id: number; amount: number }[] = [];
  for (const i of [...list].sort((a, b) => a.due.localeCompare(b.due) || a.seq - b.seq)) {
    if (left <= 0) break; const r = remaining(i); if (r <= 0) continue; const take = Math.min(r, left); out.push({ id: i.id, amount: r2(take) }); left = r2(left - take);
  }
  return { allocations: out, leftover: left };
}
export type Summary = { outstanding: number; overdueAmount: number; overdueCount: number; dueSoonAmount: number; collected: number; total: number };
export function summarize(list: Inst[], today: string): Summary {
  const s: Summary = { outstanding: 0, overdueAmount: 0, overdueCount: 0, dueSoonAmount: 0, collected: 0, total: 0 };
  for (const i of list) { const st = instState(i, today); const r = remaining(i); s.total = r2(s.total + i.amount); s.collected = r2(s.collected + Math.min(i.paid, i.amount)); s.outstanding = r2(s.outstanding + r);
    if (st === "overdue") { s.overdueAmount = r2(s.overdueAmount + r); s.overdueCount++; } if (st === "soon") s.dueSoonAmount = r2(s.dueSoonAmount + r); }
  return s;
}
export type PayErr = "AMOUNT" | "OVER" | "DATE";
export function validatePayment(amount: string, date: string, inst: Inst): PayErr | null {
  const n = Number(amount); if (!Number.isFinite(n) || n <= 0) return "AMOUNT"; if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return "DATE"; if (r2(n) > remaining(inst)) return "OVER"; return null;
}
export const PAY_ERR_TXT: Record<PayErr, { en: string; ar: string }> = { AMOUNT: { en: "Enter a valid amount.", ar: "أدخل مبلغًا صحيحًا." }, DATE: { en: "Choose the payment date.", ar: "اختر تاريخ السداد." }, OVER: { en: "The amount exceeds the remaining balance of this installment.", ar: "المبلغ أكبر من المتبقي على هذا القسط." } };
