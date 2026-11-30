// =============================================================
// src/pages/accounting/goLiveLogic.ts
// الانتقال من التجربة إلى التشغيل الفعلي (Go-Live): تصفير أرصدة التجربة بقيد معاكس واحد (بلا حذف ولا تعديل لأي قيد)
// ثم إدخال أرصدة جديدة من شاشة الأرصدة الافتتاحية بتاريخ ما بعد التصفير. دوال نقية قابلة للاختبار.
// Trial → live: one offsetting entry zeroes every (account, party, branch) group; nothing is deleted or edited.
// =============================================================

export const GO_LIVE_MARK = "[GO-LIVE]";

export type GroupNet = { account_id: number; party_id: number | null; branch_id: number | null; cents: number };
export type ZeroLine = { account_id: number; party_id: number | null; branch_id: number | null; debit: number; credit: number; note: string };

const toCents = (n: number): number => Math.round((Number(n) || 0) * 100);
const key = (a: number, p: number | null, b: number | null) => `${a}|${p ?? ""}|${b ?? ""}`;

/** يجمّع سطور الدفتر (مدين − دائن) لكل (حساب، طرف، فرع) بالهللات لتفادي أخطاء الفاصلة العائمة. */
export function groupNets(rows: { account_id: number; party_id?: number | null; branch_id?: number | null; debit: number | string | null; credit: number | string | null }[]): GroupNet[] {
  const m = new Map<string, GroupNet>();
  for (const r of rows) {
    const k = key(r.account_id, r.party_id ?? null, r.branch_id ?? null);
    const g = m.get(k) ?? { account_id: r.account_id, party_id: r.party_id ?? null, branch_id: r.branch_id ?? null, cents: 0 };
    g.cents += toCents(Number(r.debit) || 0) - toCents(Number(r.credit) || 0);
    m.set(k, g);
  }
  return Array.from(m.values()).filter((g) => g.cents !== 0).sort((a, b) => a.account_id - b.account_id);
}

export type ZeroPlan = { ok: true; lines: ZeroLine[]; groups: number; totalDebit: number; totalCredit: number } | { ok: false; error: "UNBALANCED"; diffCents: number } | { ok: false; error: "NOTHING"; diffCents: 0 };

/** قيد التصفير: عكس صافي كل مجموعة. يُرفض إن لم يتوازن (لا نُخفي فرق الهللات). */
export function buildZeroPlan(groups: GroupNet[], note: string): ZeroPlan {
  const gs = groups.filter((g) => g.cents !== 0);
  if (!gs.length) return { ok: false, error: "NOTHING", diffCents: 0 };
  const sum = gs.reduce((s, g) => s + g.cents, 0);
  if (sum !== 0) return { ok: false, error: "UNBALANCED", diffCents: sum };
  const lines: ZeroLine[] = gs.map((g) => ({
    account_id: g.account_id, party_id: g.party_id, branch_id: g.branch_id, note,
    debit: g.cents < 0 ? -g.cents / 100 : 0, credit: g.cents > 0 ? g.cents / 100 : 0,
  }));
  const totalDebit = lines.reduce((s, l) => s + Math.round(l.debit * 100), 0) / 100;
  const totalCredit = lines.reduce((s, l) => s + Math.round(l.credit * 100), 0) / 100;
  return { ok: true, lines, groups: lines.length, totalDebit, totalCredit };
}

/** تاريخ آخر تصفير go-live (YYYY-MM-DD) من ملاحظات القيود المرحّلة غير المعكوسة، أو null. */
export function latestGoLiveDate(entries: { date: string; notes?: string | null; status?: string | null; reversed_by?: number | null }[]): string | null {
  let best: string | null = null;
  for (const e of entries) {
    if ((e.status ?? "posted") !== "posted" || e.reversed_by != null) continue;
    if (!(e.notes || "").includes(GO_LIVE_MARK)) continue;
    if (best == null || e.date > best) best = e.date;
  }
  return best;
}

export const dayAfter = (d: string): string => new Date(Date.parse(d + "T00:00:00Z") + 864e5).toISOString().slice(0, 10);
export const dayBefore = (d: string): string => new Date(Date.parse(d + "T00:00:00Z") - 864e5).toISOString().slice(0, 10);

/** القيود الافتتاحية «الحيّة» فقط: تلك التي بعد آخر تصفير. بلا تصفير → الكل. */
export function liveOpening<T extends { date: string }>(entries: T[], goLive: string | null): T[] {
  return goLive ? entries.filter((e) => e.date > goLive) : entries;
}
