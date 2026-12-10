/**
 * قيد تكلفة المبيعات (مسودة): مدين تكلفة المبيعات / دائن المخزون.
 * طريقتان: (1) من فواتير المبيعات = Σ كمية × تكلفة الصنف، (2) من قيود المبيعات اليومية = نسبة تكلفة × صافي مبيعاتها.
 * منطق نقي بلا شبكة؛ الإنشاء الفعلي في CogsEntryDialog (مسودات فقط، لا ترحيل تلقائي).
 */
export type RoleRow = { role: string; account_id: number; branch_id: number | null };
export type CostInvoice = { status?: string | null; branch_id: number | null; items?: Array<{ product_id?: number | null; qty?: number | null; description?: string | null }> | null };
export type CogsMethod = "invoice" | "ratio";
export type BranchCost = { branch_id: number; base: number; amount: number; note: string };

const r2 = (n: number): number => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const live = (s: string | null | undefined): boolean => { const v = (s || "").toLowerCase(); return v !== "cancelled" && v !== "void" && v !== "draft"; };

/** حساب الدور للفرع: ربط الفرع أولًا ثم ربط المؤسسة (branch_id = null). */
export function pickRoleAccount(rows: RoleRow[], role: "cogs" | "inventory", branchId: number | null): number | null {
  const own = rows.find((r) => r.role === role && branchId != null && r.branch_id === branchId);
  return own?.account_id ?? rows.find((r) => r.role === role && r.branch_id == null)?.account_id ?? null;
}

/** طريقة الفواتير: تكلفة كل فرع = Σ qty × تكلفة الصنف؛ الأصناف بلا product_id أو بلا تكلفة تُحصى كناقصة. */
export function costFromInvoices(invoices: CostInvoice[], costById: Map<number, number>): { byBranch: Map<number, number>; missing: number; lines: number } {
  const byBranch = new Map<number, number>(); let missing = 0; let lines = 0;
  for (const inv of invoices) {
    if (!live(inv.status) || inv.branch_id == null) continue;
    for (const it of inv.items || []) {
      const q = Number(it.qty) || 0; if (!q) continue; lines++;
      const c = it.product_id != null ? costById.get(Number(it.product_id)) : undefined;
      if (c == null || !(c > 0)) { missing++; continue; }
      byBranch.set(inv.branch_id, (byBranch.get(inv.branch_id) ?? 0) + q * c);
    }
  }
  return { byBranch: new Map([...byBranch].map(([k, v]) => [k, r2(v)] as const)), missing, lines };
}

/** طريقة النسبة: صافي مبيعات القيود اليومية لكل فرع × نسبة التكلفة. */
export function costFromRatio(journalRows: Array<{ branch_id: number | null; subtotal?: number | null }>, pct: number): { byBranch: Map<number, number>; base: Map<number, number>; unassigned: number } {
  const base = new Map<number, number>(); let unassigned = 0;
  for (const r of journalRows) { const v = Number(r.subtotal) || 0; if (r.branch_id == null) { unassigned += v; continue; } base.set(r.branch_id, (base.get(r.branch_id) ?? 0) + v); }
  const p = Math.max(0, Math.min(100, Number(pct) || 0)) / 100;
  return { byBranch: new Map([...base].map(([k, v]) => [k, r2(v * p)] as const)), base: new Map([...base].map(([k, v]) => [k, r2(v)] as const)), unassigned: r2(unassigned) };
}

/** مرجع منع التكرار لقيد الفرع والفترة. */
export const cogsRef = (branchId: number, from: string, to: string): string => `COGS:${branchId}:${from}:${to}`;

/** أسطر القيد: مدين تكلفة المبيعات / دائن المخزون بنفس المبلغ. */
export function cogsLines(amount: number, cogsAcc: number, invAcc: number, branchId: number, note: string): Array<{ account_id: number; debit: number; credit: number; branch_id: number; note: string; party_id: null }> {
  const a = r2(amount);
  return [{ account_id: cogsAcc, debit: a, credit: 0, branch_id: branchId, note, party_id: null }, { account_id: invAcc, debit: 0, credit: a, branch_id: branchId, note, party_id: null }];
}
