// =============================================================
// src/pages/accounting/openingLogic.ts
// تعديل الأرصدة الافتتاحية بلا حذف ولا مساس بالتاريخ: الرصيد الحالي = مجموع القيود الافتتاحية المرحّلة غير المعكوسة،
// والحفظ يُنشئ قيد «تعديل افتتاحي» بالفروقات فقط. دوال نقية قابلة للاختبار — بلا قاعدة بيانات ولا React.
// Opening balances editing as a delta entry: history is never deleted or altered (pure logic).
// =============================================================
export type OpenLine = { account_id: number; debit: number | string | null; credit: number | string | null };
export type OpenEntry = { status?: string | null; reversed_by?: number | null; reversed_of?: number | null; lines?: OpenLine[] | null };
export type Nature = "debit" | "credit";
export type OpenAccount = { id: number; type: string; is_group: boolean; is_active?: boolean; parent_id?: number | null };

const r2 = (n: number): number => Math.round((Number(n) || 0) * 100) / 100;

/** صافي كل حساب (مدين − دائن) من القيود الافتتاحية المرحّلة. المسودات والمعكوسة وقيود العكس لا تُحتسب. */
export function netByAccount(entries: OpenEntry[]): Map<number, number> {
  const m = new Map<number, number>();
  for (const e of entries) {
    if (e.status != null && e.status !== "posted") continue;
    if (e.reversed_by != null || e.reversed_of != null) continue;
    for (const l of e.lines ?? []) m.set(l.account_id, r2((m.get(l.account_id) ?? 0) + (Number(l.debit) || 0) - (Number(l.credit) || 0)));
  }
  for (const [k, v] of m) if (Math.abs(v) < 0.005) m.delete(k);
  return m;
}

/** قيمة حقل الإدخال: الصافي بالاتجاه الطبيعي للحساب (موجب = على جهته الطبيعية، سالب = عكسها). */
export const formAmount = (net: number, nature: Nature): number => r2(nature === "debit" ? net : -net);
/** الصافي الموقَّع من قيمة حقل الإدخال. */
export const signedNet = (amount: number, nature: Nature): number => r2(nature === "debit" ? amount : -amount);

/** يحوّل الصافي إلى نصوص حقول الإدخال لكل الحسابات. */
export function toForm(net: Map<number, number>, natureOf: (id: number) => Nature): Record<number, string> {
  const out: Record<number, string> = {};
  for (const [id, v] of net) { const a = formAmount(v, natureOf(id)); if (Math.abs(a) >= 0.005) out[id] = String(a); }
  return out;
}

/** الصافي المطلوب من حقول الإدخال + سدّ الفرق في حساب الموازنة. plug>0 = المدين أكبر. */
export function desiredNet(balances: Record<number, string>, natureOf: (id: number) => Nature, balancingId: number | null): { net: Map<number, number>; plug: number } {
  const net = new Map<number, number>();
  for (const [k, raw] of Object.entries(balances)) {
    const amt = Number(raw); if (!Number.isFinite(amt) || Math.abs(amt) < 0.005) continue;
    const id = Number(k); net.set(id, r2((net.get(id) ?? 0) + signedNet(amt, natureOf(id))));
  }
  let d = 0, c = 0; for (const v of net.values()) { if (v > 0) d += v; else c += -v; }
  const plug = r2(d - c);
  if (Math.abs(plug) >= 0.005 && balancingId != null) net.set(balancingId, r2((net.get(balancingId) ?? 0) - plug));
  for (const [k, v] of net) if (Math.abs(v) < 0.005) net.delete(k);
  return { net, plug };
}

export type DeltaLine = { account_id: number; debit: number; credit: number };
/** فروقات الصافي (المطلوب − الحالي) كسطور قيد. المجموع متوازن إن كان الطرفان متوازنين. */
export function deltaLines(current: Map<number, number>, wanted: Map<number, number>): DeltaLine[] {
  const ids = new Set<number>([...current.keys(), ...wanted.keys()]); const out: DeltaLine[] = [];
  for (const id of [...ids].sort((a, b) => a - b)) {
    const d = r2((wanted.get(id) ?? 0) - (current.get(id) ?? 0)); if (Math.abs(d) < 0.005) continue;
    out.push(d > 0 ? { account_id: id, debit: d, credit: 0 } : { account_id: id, debit: 0, credit: -d });
  }
  return out;
}
export const isBalanced = (ls: DeltaLine[]): boolean => Math.abs(r2(ls.reduce((a, l) => a + l.debit - l.credit, 0))) < 0.005;

/** حسابات تجميعية عليها رصيد افتتاحي (لا تظهر في القائمة العادية) — تحتاج نقل الرصيد إلى حساب فرعي. */
export function groupHolders<T extends OpenAccount>(accounts: T[], net: Map<number, number>): T[] {
  return accounts.filter((a) => a.is_group && net.has(a.id));
}

/** كل الأحفاد القابلين للترحيل تحت حساب (غير تجميعيين ونشطين). */
export function postableDescendants<T extends OpenAccount>(accounts: T[], rootId: number): T[] {
  const kids = new Map<number, T[]>(); for (const a of accounts) if (a.parent_id != null) (kids.get(a.parent_id) ?? kids.set(a.parent_id, []).get(a.parent_id)!).push(a);
  const out: T[] = []; const seen = new Set<number>([rootId]); const stack = [rootId];
  while (stack.length) for (const c of kids.get(stack.pop()!) ?? []) { if (seen.has(c.id)) continue; seen.add(c.id); if (c.is_group) stack.push(c.id); else if (c.is_active !== false) out.push(c); }
  return out;
}

/** ينقل قيمة حقل من حساب إلى آخر (يُصفّر المصدر ويجمع في الهدف). */
export function moveAmount(balances: Record<number, string>, fromId: number, toId: number): Record<number, string> {
  if (fromId === toId) return balances;
  const a = Number(balances[fromId]) || 0; const next = { ...balances };
  next[toId] = String(r2((Number(next[toId]) || 0) + a)); delete next[fromId]; return next;
}
