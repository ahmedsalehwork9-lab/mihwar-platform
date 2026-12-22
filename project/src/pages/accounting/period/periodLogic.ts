// =============================================================
// src/pages/accounting/period/periodLogic.ts
// إقفال الفترات: جدول أشهر مع جاهزية كل شهر (مسودات/قيود غير متوازنة) وقواعد الإقفال وإعادة الفتح — منطق نقي.
// القاعدة: الإقفال متسلسل؛ يُقفل أول شهر مفتوح بعد انتهائه، وتُعاد فتح آخر شهر مُقفل فقط.
// =============================================================
import type { IEntry, ILine } from "../integrity/integrityLogic";

export type MonthRow = { ym: string; from: string; to: string; posted: number; drafts: number; unbalanced: number; closed: boolean; canClose: boolean; canReopen: boolean };

const z = (n: number) => String(n).padStart(2, "0");
export const monthEnd = (ym: string): string => { const [y, m] = ym.split("-").map(Number); return `${y}-${z(m)}-${z(new Date(Date.UTC(y, m, 0)).getUTCDate())}`; };
export const prevMonthEnd = (ym: string): string => { const [y, m] = ym.split("-").map(Number); const d = new Date(Date.UTC(y, m - 1, 0)); return `${d.getUTCFullYear()}-${z(d.getUTCMonth() + 1)}-${z(d.getUTCDate())}`; };
export const ymOf = (date: string): string => date.slice(0, 7);
export const nextYm = (ym: string): string => { const [y, m] = ym.split("-").map(Number); return m === 12 ? `${y + 1}-01` : `${y}-${z(m + 1)}`; };

/** كل الأشهر من أقدم قيد حتى شهر اليوم (تصاعديًا). */
export function monthsRange(minDate: string | null, today: string): string[] {
  if (!minDate) return [];
  const out: string[] = []; let cur = ymOf(minDate); const end = ymOf(today);
  while (cur <= end && out.length < 600) { out.push(cur); cur = nextYm(cur); }
  return out;
}

export function buildMonths(entries: IEntry[], lines: ILine[], lockThrough: string | null, today: string): MonthRow[] {
  const dates = entries.map((e) => e.date).filter(Boolean).sort();
  const ms = monthsRange(dates[0] ?? null, today);
  const sums = new Map<number, { d: number; c: number }>();
  for (const l of lines) { const s = sums.get(l.entry_id) || { d: 0, c: 0 }; s.d += Number(l.debit) || 0; s.c += Number(l.credit) || 0; sums.set(l.entry_id, s); }
  const stat = new Map<string, { posted: number; drafts: number; unbalanced: number }>();
  for (const e of entries) {
    const k = ymOf(e.date); const s = stat.get(k) || { posted: 0, drafts: 0, unbalanced: 0 };
    if (e.status === "posted") { s.posted++; const t = sums.get(e.id) || { d: 0, c: 0 }; if (Math.abs(t.d - t.c) > 0.005) s.unbalanced++; } else if (e.status === "draft") s.drafts++;
    stat.set(k, s);
  }
  const rows: MonthRow[] = ms.map((ym) => {
    const to = monthEnd(ym); const s = stat.get(ym) || { posted: 0, drafts: 0, unbalanced: 0 };
    return { ym, from: `${ym}-01`, to, ...s, closed: !!lockThrough && to <= lockThrough, canClose: false, canReopen: false };
  });
  const firstOpen = rows.find((r) => !r.closed);
  const lastClosed = [...rows].reverse().find((r) => r.closed);
  for (const r of rows) {
    r.canClose = r === firstOpen && r.to < today && r.drafts === 0;
    r.canReopen = r === lastClosed;
  }
  return rows;
}

/** سبب عدم إمكان إقفال شهر (للعرض)، أو null إن كان جاهزًا. */
export function closeBlocker(r: MonthRow, firstOpenYm: string | null, today: string): "not_first" | "not_ended" | "drafts" | null {
  if (r.closed) return null;
  if (firstOpenYm && r.ym !== firstOpenYm) return "not_first";
  if (r.to >= today) return "not_ended";
  if (r.drafts > 0) return "drafts";
  return null;
}

export function friendlyPeriodError(msg: string, ar: boolean): string {
  if (/gl_period_set_lock|schema cache|PGRST202|does not exist/i.test(msg)) return ar ? "يلزم تنفيذ ترقية قاعدة البيانات الخاصة بالإقفال أولًا." : "The period-lock database upgrade has not been applied yet.";
  if (/only an administrator/i.test(msg)) return ar ? "تغيير الإقفال للمدير فقط." : "Only an administrator can change the period lock.";
  if (/reason is required/i.test(msg)) return ar ? "السبب إلزامي." : "A reason is required.";
  if (/draft entries exist/i.test(msg)) return ar ? "توجد قيود مسودة ضمن الفترة؛ رحّلها أو احذفها أولًا." : "Draft entries exist in the period; post or delete them first.";
  return msg;
}
