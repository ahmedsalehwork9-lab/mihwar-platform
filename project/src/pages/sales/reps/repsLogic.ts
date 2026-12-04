// =============================================================
// repsLogic.ts — منطق نقي لسجل المناديب (تحقق، خيارات الاختيار، ملخص المبيعات حسب المندوب).
// =============================================================
import type { Rep } from "./repsApi";

export const normName = (s: string | null | undefined): string => (s ?? "").replace(/\s+/g, " ").trim().toLowerCase();

export type RepErr = "NAME" | "PCT";
export function validateRep(f: { name: string; commissionPct: string }): RepErr | null {
  if (!f.name.trim()) return "NAME";
  const n = Number(f.commissionPct === "" ? "0" : f.commissionPct);
  if (!Number.isFinite(n) || n < 0 || n > 100) return "PCT";
  return null;
}
export const REP_ERR_TXT: Record<RepErr, { en: string; ar: string }> = {
  NAME: { en: "Enter the salesperson name.", ar: "أدخل اسم المندوب." },
  PCT: { en: "Commission must be between 0 and 100.", ar: "العمولة يجب أن تكون بين 0 و100." },
};

export type RepOption = { value: string; label: string; hint?: string };
/** خيارات الاختيار: المناديب النشطون (والمندوب الحالي ولو موقوفًا/قديمًا غير مسجَّل) مع تصفية بالفرع (مندوب بلا فرع = كل الفروع). */
export function repOptions(reps: Rep[], branchId: number | null, current: string, extra: string[] = []): RepOption[] {
  const out: RepOption[] = []; const seen = new Set<string>();
  for (const r of reps) {
    const k = normName(r.name); if (seen.has(k)) continue;
    const isCur = k === normName(current);
    if (!r.active && !isCur) continue;
    if (!isCur && branchId != null && r.branchId != null && r.branchId !== branchId) continue;
    seen.add(k); out.push({ value: r.name, label: r.name, hint: r.phone || undefined });
  }
  for (const n of [current, ...extra]) { const k = normName(n); if (k && !seen.has(k)) { seen.add(k); out.push({ value: n.trim(), label: n.trim() }); } }
  return out;
}

export type RepSales = { name: string; invoices: number; net: number };
/** صافي مبيعات كل مندوب (بدون ضريبة) من فواتير الفترة؛ «بدون مندوب» تُجمَّع بمفتاح فارغ. */
export function summarizeByRep(rows: { salesperson: string | null; total: number; tax: number }[]): RepSales[] {
  const m = new Map<string, RepSales>();
  for (const r of rows) {
    const k = normName(r.salesperson); const c = m.get(k) ?? { name: (r.salesperson ?? "").trim(), invoices: 0, net: 0 };
    c.invoices += 1; c.net = Math.round((c.net + (r.total - r.tax)) * 100) / 100; m.set(k, c);
  }
  return [...m.values()].sort((a, b) => b.net - a.net);
}
