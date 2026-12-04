// =============================================================
// src/pages/sales/targets/targetsLogic.ts
// أهداف المبيعات والعمولات: صافي مبيعات المندوب (فواتير − مرتجعات، بدون الضريبة) مقابل هدفه الشهري.
// العمولة = صافي المبيعات × نسبة العمولة، + نسبة مكافأة إضافية على الصافي عند بلوغ الهدف. تقرير فقط (لا قيود).
// =============================================================
export type Target = { id: number; branchId: number | null; salesperson: string; month: string; target: number; commissionPct: number; bonusPct: number; notes: string };
export type SaleDoc = { kind: "invoice" | "return"; branchId: number | null; salesperson: string | null; netAmount: number; date: string };

export const norm = (s: string | null | undefined): string => (s ?? "").trim().replace(/\s+/g, " ").toLowerCase();
const r2 = (x: number): number => Math.round(x * 100) / 100;
/** أول يوم في الشهر YYYY-MM-01 من أي تاريخ/شهر. */
export const monthStart = (d: string): string => `${d.slice(0, 7)}-01`;
export const monthEnd = (m: string): string => { const [y, mo] = m.split("-").map(Number); return new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10); };

export type PersonRow = {
  key: string; salesperson: string; branchId: number | null; targetId: number | null; target: number; invoices: number; returns: number; net: number;
  achievement: number | null; reached: boolean; commissionPct: number; bonusPct: number; commission: number; bonus: number; totalCommission: number; hasTarget: boolean;
};
export type Totals = { target: number; net: number; commission: number; people: number; reached: number; unassigned: number };

/** يحسب صفًا لكل (مندوب، فرع الهدف). هدف الفرع null يشمل كل الفروع. من لا هدف له يظهر بعمولة صفر. */
export function computeCommissions(targets: Target[], docs: SaleDoc[], month: string): { rows: PersonRow[]; totals: Totals } {
  const ts = targets.filter((t) => t.month === month);
  const rows: PersonRow[] = []; const usedDoc = new Set<number>();
  const sum = (pred: (d: SaleDoc) => boolean, kind: "invoice" | "return"): number => {
    let a = 0; docs.forEach((d, i) => { if (d.kind === kind && pred(d)) { a += d.netAmount; usedDoc.add(i); } }); return r2(a);
  };
  for (const t of ts) {
    const match = (d: SaleDoc): boolean => norm(d.salesperson) === norm(t.salesperson) && (t.branchId == null || d.branchId === t.branchId);
    const inv = sum(match, "invoice"); const ret = sum(match, "return"); const net = r2(inv - ret);
    const reached = t.target > 0 && net >= t.target;
    const commission = r2(Math.max(0, net) * t.commissionPct / 100); const bonus = reached ? r2(Math.max(0, net) * t.bonusPct / 100) : 0;
    rows.push({ key: `t${t.id}`, salesperson: t.salesperson, branchId: t.branchId, targetId: t.id, target: t.target, invoices: inv, returns: ret, net, achievement: t.target > 0 ? Math.round((net / t.target) * 1000) / 10 : null,
      reached, commissionPct: t.commissionPct, bonusPct: t.bonusPct, commission, bonus, totalCommission: r2(commission + bonus), hasTarget: true });
  }
  // مندوبون لهم مبيعات بلا هدف (يُجمَّعون بالاسم)
  const rest = new Map<string, { name: string; inv: number; ret: number }>();
  let unassigned = 0;
  docs.forEach((d, i) => {
    if (usedDoc.has(i)) return;
    if (!norm(d.salesperson)) { unassigned += d.kind === "invoice" ? d.netAmount : -d.netAmount; return; }
    const k = norm(d.salesperson); const c = rest.get(k) ?? { name: (d.salesperson ?? "").trim(), inv: 0, ret: 0 };
    if (d.kind === "invoice") c.inv += d.netAmount; else c.ret += d.netAmount; rest.set(k, c);
  });
  for (const [k, c] of rest) rows.push({ key: `n${k}`, salesperson: c.name, branchId: null, targetId: null, target: 0, invoices: r2(c.inv), returns: r2(c.ret), net: r2(c.inv - c.ret), achievement: null, reached: false, commissionPct: 0, bonusPct: 0, commission: 0, bonus: 0, totalCommission: 0, hasTarget: false });
  rows.sort((a, b) => Number(b.hasTarget) - Number(a.hasTarget) || b.net - a.net || a.salesperson.localeCompare(b.salesperson));
  const withT = rows.filter((r) => r.hasTarget);
  return { rows, totals: { target: r2(withT.reduce((a, r) => a + r.target, 0)), net: r2(withT.reduce((a, r) => a + r.net, 0)), commission: r2(withT.reduce((a, r) => a + r.totalCommission, 0)), people: withT.length, reached: withT.filter((r) => r.reached).length, unassigned: r2(unassigned) } };
}

export type TargetErr = "NAME" | "TARGET" | "PCT" | "BONUS" | "MONTH";
export function validateTarget(t: { salesperson: string; month: string; target: string; commissionPct: string; bonusPct: string }): TargetErr | null {
  if (!t.salesperson.trim()) return "NAME";
  if (!/^\d{4}-\d{2}(-01)?$/.test(t.month)) return "MONTH";
  const n = Number(t.target); if (!Number.isFinite(n) || n < 0) return "TARGET";
  const c = Number(t.commissionPct); if (!Number.isFinite(c) || c < 0 || c > 100) return "PCT";
  const b = Number(t.bonusPct); if (!Number.isFinite(b) || b < 0 || b > 100) return "BONUS";
  return null;
}
export const TARGET_ERR_TXT: Record<TargetErr, { en: string; ar: string }> = {
  NAME: { en: "Enter the salesperson name.", ar: "أدخل اسم المندوب." }, MONTH: { en: "Choose the month.", ar: "اختر الشهر." },
  TARGET: { en: "Target must be zero or more.", ar: "الهدف يجب أن يكون صفرًا أو أكثر." }, PCT: { en: "Commission % must be between 0 and 100.", ar: "نسبة العمولة بين 0 و100." }, BONUS: { en: "Bonus % must be between 0 and 100.", ar: "نسبة المكافأة بين 0 و100." },
};
