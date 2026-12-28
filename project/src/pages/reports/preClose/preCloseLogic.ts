// =============================================================
// preCloseLogic.ts — تقرير ما قبل إقفال الشهر: بضاعة مستلمة بلا فاتورة شراء، فواتير بيع لم تُسلَّم، وإخراج بضاعة بلا فاتورة.
// منطق نقيّ بلا React/قاعدة بيانات. للقراءة فقط: لا يغيّر مخزونًا ولا قيودًا.
// =============================================================
import { smartMatch } from "../../lib/smartSearch";
import { remainingLines, deliveryState, type InvoiceItemRaw, type DeliveryNote } from "../../sales/delivery/deliveryLogic";
import { grnNumber } from "../../purchases/orders/matchLogic";
import { poNumber, type PurchaseOrder } from "../../purchases/orders/poLogic";
import type { GrnRec } from "../../purchases/receipts/receiptsLogic";

const r2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;
const r3 = (n: number): number => Math.round((n + Number.EPSILON) * 1000) / 1000;

/** عدد الأيام بين تاريخين (yyyy-mm-dd)؛ لا يقل عن صفر. */
export function ageDays(date: string, asOf: string): number {
  const a = Date.parse(`${date.slice(0, 10)}T00:00:00Z`), b = Date.parse(`${asOf.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.max(0, Math.round((b - a) / 86400000));
}

export type Aging = "d0_30" | "d31_60" | "d60p";
export const agingOf = (days: number): Aging => (days <= 30 ? "d0_30" : days <= 60 ? "d31_60" : "d60p");

export type ReceivedRow = { key: string; label: string; date: string; poLabel: string; supplier: string; qty: number; value: number; age: number; aging: Aging; branchId: number | null };
/** استلامات فعّالة أمر شرائها لم يُربط بفاتورة شراء (ولم يُلغَ الأمر). */
export function receivedNotInvoiced(grns: GrnRec[], pos: PurchaseOrder[], asOf: string): ReceivedRow[] {
  const byId = new Map(pos.map((p) => [p.id, p] as const));
  const out: ReceivedRow[] = [];
  for (const g of grns) {
    if (g.status === "cancelled" || g.date > asOf) continue;
    const po = byId.get(g.po_id);
    if (!po || po.status === "cancelled" || po.purchase_invoice_id != null) continue;
    const qty = r3(g.items.reduce((s, i) => s + (Number(i.qty) || 0), 0));
    if (qty <= 0) continue;
    const value = r2(g.items.reduce((s, i) => s + (Number(i.qty) || 0) * (po.items[i.line]?.cost ?? 0), 0));
    const age = ageDays(g.date, asOf);
    out.push({ key: `grn-${g.id}`, label: grnNumber(g), date: g.date, poLabel: poNumber(po), supplier: po.supplier_name ?? "", qty, value, age, aging: agingOf(age), branchId: po.branch_id });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.key.localeCompare(b.key));
}

export type SalesInv = { id: number; invoice_no: number; invoice_year: number | null; date: string; customer_name: string | null; branch_id: number; total: number; source: string | null; items: InvoiceItemRaw[] };
export type UndeliveredRow = { key: string; label: string; date: string; customer: string; invoiced: number; delivered: number; remaining: number; state: "none" | "partial"; total: number; age: number; aging: Aging; branchId: number };
const invLabel = (i: Pick<SalesInv, "invoice_no" | "invoice_year">): string => `INV-${i.invoice_year ?? ""}-${String(i.invoice_no).padStart(4, "0")}`;

/** فواتير بيع مرحَّلة (غير نقطة البيع) بها أصناف مخزنية لم تُسلَّم كليًّا. المذكرات الملغاة لا تُحتسب. */
export function invoicedNotDelivered(invoices: SalesInv[], notes: Pick<DeliveryNote, "invoice_id" | "status" | "items">[], asOf: string): UndeliveredRow[] {
  const byInv = new Map<number, Pick<DeliveryNote, "invoice_id" | "status" | "items">[]>();
  for (const n of notes) { const a = byInv.get(n.invoice_id) ?? []; a.push(n); byInv.set(n.invoice_id, a); }
  const out: UndeliveredRow[] = [];
  for (const inv of invoices) {
    if ((inv.source ?? "") === "pos" || inv.date > asOf) continue;
    const lines = remainingLines(inv.items, byInv.get(inv.id) ?? []);
    const st = deliveryState(lines);
    if (st !== "none" && st !== "partial") continue;
    const invoiced = r3(lines.reduce((s, l) => s + l.invoiced, 0)), delivered = r3(lines.reduce((s, l) => s + l.delivered, 0)), remaining = r3(lines.reduce((s, l) => s + l.remaining, 0));
    const age = ageDays(inv.date, asOf);
    out.push({ key: `inv-${inv.id}`, label: invLabel(inv), date: inv.date, customer: inv.customer_name ?? "", invoiced, delivered, remaining, state: st, total: r2(Number(inv.total) || 0), age, aging: agingOf(age), branchId: inv.branch_id });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.key.localeCompare(b.key));
}

export type IssueLite = { id: number; issue_no: number; issue_year: number; branch_id: number; date: string; reason: string; recipient: string; status: string; total_cost: number };
export type IssueOutRow = { key: string; label: string; date: string; reason: string; recipient: string; total: number; branchId: number };
/** سندات الإخراج الفعّالة ضمن الفترة: بضاعة خرجت بلا فاتورة بيع (للمراجعة قبل الإقفال). */
export function issuesWithoutInvoice(issues: IssueLite[], from: string, to: string): IssueOutRow[] {
  return issues.filter((i) => i.status !== "cancelled" && i.date >= from && i.date <= to)
    .map((i) => ({ key: `gi-${i.id}`, label: `GI-${i.issue_year}-${String(i.issue_no).padStart(4, "0")}`, date: i.date, reason: i.reason, recipient: i.recipient, total: r2(Number(i.total_cost) || 0), branchId: i.branch_id }))
    .sort((a, b) => a.date.localeCompare(b.date) || a.key.localeCompare(b.key));
}

export type Summary = { received: { count: number; qty: number; value: number; old: number }; undelivered: { count: number; remaining: number; total: number; old: number }; issued: { count: number; total: number }; clean: boolean };
export function summarize(r: ReceivedRow[], u: UndeliveredRow[], g: IssueOutRow[]): Summary {
  const s: Summary = {
    received: { count: r.length, qty: r3(r.reduce((a, x) => a + x.qty, 0)), value: r2(r.reduce((a, x) => a + x.value, 0)), old: r.filter((x) => x.aging === "d60p").length },
    undelivered: { count: u.length, remaining: r3(u.reduce((a, x) => a + x.remaining, 0)), total: r2(u.reduce((a, x) => a + x.total, 0)), old: u.filter((x) => x.aging === "d60p").length },
    issued: { count: g.length, total: r2(g.reduce((a, x) => a + x.total, 0)) }, clean: false,
  };
  s.clean = !r.length && !u.length && !g.length;
  return s;
}

export function filterByBranch<T extends { branchId: number | null }>(rows: T[], branchId: number | null): T[] {
  return branchId == null ? rows : rows.filter((r) => r.branchId === branchId);
}
export const matchRow = (q: string, ...fields: (string | number | null | undefined)[]): boolean => smartMatch(q, ...fields.map((f) => (f == null ? "" : String(f))));

/** آخر يوم في الشهر (yyyy-mm-dd) وأول يوم فيه. */
export function monthBounds(ym: string): { from: string; to: string } {
  const [y, m] = ym.split("-").map(Number); const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${ym}-01`, to: `${ym}-${String(last).padStart(2, "0")}` };
}
