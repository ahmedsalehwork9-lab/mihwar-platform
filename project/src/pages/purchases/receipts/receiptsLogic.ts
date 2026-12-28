// =============================================================
// src/pages/purchases/receipts/receiptsLogic.ts
// سندات استلام البضاعة (وثيقة فقط، لا تغيّر المخزون ولا القيود): دوال نقية بلا React/قاعدة بيانات.
// =============================================================
import { smartMatch } from "../../lib/smartSearch";
import { grnNumber, receivedByLine, type Grn } from "../orders/matchLogic";
import { poNumber, type PurchaseOrder } from "../orders/poLogic";

export type GrnRec = Grn & { po_id: number };
export type ReceiptRow = { grn: GrnRec; po: PurchaseOrder | undefined; label: string; poLabel: string; supplier: string; qty: number; value: number; lines: number };
export type ReceiptLine = { code: string; name: string; qty: number; ordered: number; receivedToDate: number; remaining: number; cost: number; value: number };
export type PendingPO = { po: PurchaseOrder; ordered: number; received: number; remaining: number; pct: number; late: boolean };

const r2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;
const r3 = (n: number): number => Math.round((n + Number.EPSILON) * 1000) / 1000;

/** أسطر السند مع التراكمي حتى هذا السند (الاستلامات الملغاة لا تُحتسب في التراكمي). */
export function receiptLines(g: GrnRec, po: PurchaseOrder | undefined, siblings: GrnRec[]): ReceiptLine[] {
  const upTo = siblings.filter((s) => s.po_id === g.po_id && s.id <= g.id);
  const cum = receivedByLine(upTo);
  return g.items.map((it) => {
    const p = po?.items[it.line];
    const ordered = p?.qty ?? 0;
    const to = r3(cum.get(it.line) ?? (g.status === "posted" ? it.qty : 0));
    const cost = p?.cost ?? 0;
    return { code: p?.code ?? "", name: p?.name ?? `#${it.line + 1}`, qty: it.qty, ordered, receivedToDate: to, remaining: Math.max(0, r3(ordered - to)), cost, value: r2(it.qty * cost) };
  });
}

export function toReceiptRow(g: GrnRec, po: PurchaseOrder | undefined): ReceiptRow {
  const qty = r3(g.items.reduce((s, i) => s + (Number(i.qty) || 0), 0));
  const value = r2(g.items.reduce((s, i) => s + (Number(i.qty) || 0) * (po?.items[i.line]?.cost ?? 0), 0));
  return { grn: g, po, label: grnNumber(g), poLabel: po ? poNumber(po) : `#${g.po_id}`, supplier: po?.supplier_name ?? "", qty, value, lines: g.items.length };
}

export function matchReceipt(r: ReceiptRow, q: string): boolean {
  return smartMatch(q, r.label, r.poLabel, r.supplier, r.grn.notes ?? "", r.grn.date, ...(r.po?.items ?? []).filter((_, i) => r.grn.items.some((x) => x.line === i)).flatMap((x) => [x.code, x.name]));
}

export type ReceiptTotals = { count: number; cancelled: number; qty: number; value: number };
export function receiptTotals(rows: ReceiptRow[]): ReceiptTotals {
  let qty = 0, value = 0, cancelled = 0;
  for (const r of rows) { if (r.grn.status === "cancelled") { cancelled++; continue; } qty += r.qty; value += r.value; }
  return { count: rows.length, cancelled, qty: r3(qty), value: r2(value) };
}

/** أوامر شراء مُرسَلة ما زال عليها كمية لم تُستلم (الاستلامات الملغاة لا تُحتسب). الأقدم أولًا. */
export function pendingPOs(pos: PurchaseOrder[], grns: GrnRec[], today: string): PendingPO[] {
  const out: PendingPO[] = [];
  for (const po of pos) {
    if (po.status !== "sent") continue;
    const rec = receivedByLine(grns.filter((g) => g.po_id === po.id));
    const ordered = r3(po.items.reduce((s, i) => s + i.qty, 0));
    const received = r3(po.items.reduce((s, _, k) => s + Math.min(po.items[k].qty, rec.get(k) ?? 0), 0));
    const remaining = r3(Math.max(0, ordered - received));
    if (remaining <= 0) continue;
    out.push({ po, ordered, received, remaining, pct: ordered > 0 ? Math.round((received / ordered) * 100) : 0, late: !!po.expected_date && po.expected_date < today });
  }
  return out.sort((a, b) => (a.po.expected_date ?? a.po.date).localeCompare(b.po.expected_date ?? b.po.date) || a.po.id - b.po.id);
}

export function matchPending(p: PendingPO, q: string): boolean {
  return smartMatch(q, poNumber(p.po), p.po.supplier_name ?? "", p.po.expected_date ?? "", ...p.po.items.flatMap((i) => [i.code, i.name]));
}
