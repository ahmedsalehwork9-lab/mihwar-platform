// =============================================================
// branchGate.ts — بوابة الفرع للقيود اليدوية (منطق نقي): أسطر بلا فرع تُلغي دقة تقرير الفروع.
// الأسطر المستخدمة = التي لها حساب ومبلغ. السطر بلا فرع وليس للقيد فرع افتراضي = «ناقص».
// =============================================================
export type GateLine = { account_id: number | ""; debit: string; credit: string; branch_id: number | "" };
const amount = (s: string): number => Number(String(s).replace(/,/g, "")) || 0;
const used = (l: GateLine): boolean => l.account_id !== "" && (amount(l.debit) > 0 || amount(l.credit) > 0);

/** فهارس الأسطر المستخدمة التي لا فرع لها ولا فرع افتراضي للقيد. */
export function linesMissingBranch(lines: GateLine[], entryBranch: string, multiBranch: boolean): number[] {
  if (!multiBranch || entryBranch !== "") return [];
  const out: number[] = []; lines.forEach((l, i) => { if (used(l) && l.branch_id === "") out.push(i); });
  return out;
}
/** يملأ الأسطر الناقصة بفرع مقترح واحد (إن وُجد)؛ لا يمسّ سطرًا له فرع. */
export function fillMissingBranch<T extends GateLine>(lines: T[], entryBranch: string, multiBranch: boolean, branchId: number | null): T[] {
  if (branchId == null) return lines;
  const miss = new Set(linesMissingBranch(lines, entryBranch, multiBranch));
  return lines.map((l, i) => (miss.has(i) ? { ...l, branch_id: branchId } : l));
}
