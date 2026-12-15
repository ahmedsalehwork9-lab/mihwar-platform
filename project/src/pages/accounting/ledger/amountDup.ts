// =============================================================
// amountDup.ts — تنبيه تكرار فاتورة المورد بالمبلغ (دوال نقية).
// يلتقط ما لا يلتقطه فحص الرقم: نفس المورد ونفس المبلغ خلال مدة قصيرة حتى لو الرقم مختلف أو فارغ أو أُدخلت من قناة أخرى.
// النافذة قصيرة (15 يومًا) كي لا تُنبَّه الدفعات الشهرية المتكررة (إيجار/اشتراك).
// =============================================================
export const AMOUNT_DUP_DAYS = 15;

export type SupplierCharge = { accountId: number; partyId: number | null; amount: number };
export type AmtCand = { id: number; entry_no: number; entry_year: number; date: string; status: string | null; reversed_by: number | null; reversed_of: number | null; account_id: number; party_id: number | null; credit: number };

const r2 = (n: number): number => Math.round((Number(n) || 0) * 100) / 100;

/** مديونيات المورد في القيد: أسطر دائنة على حسابات الموردين (تُجمع لكل حساب وطرف) */
export function supplierCharges(lines: { account_id: number | ""; credit: string | number; party_id?: number | null }[], isSupplier: (accId: number) => boolean): SupplierCharge[] {
  const m = new Map<string, SupplierCharge>();
  for (const l of lines) {
    if (l.account_id === "") continue; const id = Number(l.account_id); if (!isSupplier(id)) continue;
    const amt = r2(Number(l.credit)); if (!(amt > 0)) continue;
    const k = `${id}:${l.party_id ?? ""}`; const cur = m.get(k);
    if (cur) cur.amount = r2(cur.amount + amt); else m.set(k, { accountId: id, partyId: l.party_id ?? null, amount: amt });
  }
  return [...m.values()];
}

/** نافذة التاريخ [من، إلى] حول تاريخ القيد */
export function dateWindow(date: string, days = AMOUNT_DUP_DAYS): { from: string; to: string } | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const [y, m, d] = date.split("-").map(Number); const f = (n: number): string => { const t = new Date(Date.UTC(y, m - 1, d + n)); return t.toISOString().slice(0, 10); };
  return { from: f(-days), to: f(days) };
}

/** قيود سابقة بنفس المورد والمبلغ. تُستبعد: القيد الجاري، المعكوس وعكسه، وقيود طرف آخر على نفس حساب الموردين المجمَّع. */
export function amountDupMatches(cands: AmtCand[], want: SupplierCharge[], excludeId: number | null, skipIds: number[] = []): AmtCand[] {
  const seen = new Set<number>(); const out: AmtCand[] = [];
  for (const c of cands) {
    if (c.id === excludeId || skipIds.includes(c.id) || seen.has(c.id) || c.reversed_by != null || c.reversed_of != null) continue;
    const hit = want.some((w) => c.account_id === w.accountId && Math.abs(r2(c.credit) - w.amount) < 0.005 && !(w.partyId != null && c.party_id != null && c.party_id !== w.partyId));
    if (hit) { seen.add(c.id); out.push(c); }
  }
  return out;
}
