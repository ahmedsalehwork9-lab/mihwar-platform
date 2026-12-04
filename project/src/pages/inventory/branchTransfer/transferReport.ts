// =============================================================
// src/pages/inventory/branchTransfer/transferReport.ts
// تقرير التحويلات بين الفروع (سطر لكل صنف): مرسل/مستلم/نقص/قيمة. دوال نقية.
// =============================================================
import { smartMatch } from "../../lib/smartSearch";
import { r2, r3, transferLabel, type TransferStatus } from "./transferLogic";

export type ReportRow = {
  transferId: number; label: string; date: string; fromBranch: number; toBranch: number; fromName: string; toName: string; status: TransferStatus;
  code: string; name: string; sent: number; received: number | null; shortage: number; unitCost: number; sentValue: number; receivedValue: number;
};
export type RawTransfer = { id: number; no: number; year: number; fromBranch: number; toBranch: number; fromName: string; toName: string; status: TransferStatus; sentAt: string;
  items: { code: string; name: string; qty: number; received: number | null; cost: number }[] };

/** النقص يُحسب فقط للتحويل المستلم؛ الإرسال المعلّق والملغي بلا نقص. القيمة المستلمة صفر لغير المستلم. */
export function toReportRows(list: RawTransfer[]): ReportRow[] {
  const out: ReportRow[] = [];
  for (const t of list) for (const i of t.items) {
    const got = t.status === "received" ? (i.received ?? i.qty) : null;
    out.push({ transferId: t.id, label: transferLabel(t.no, t.year), date: (t.sentAt || "").slice(0, 10), fromBranch: t.fromBranch, toBranch: t.toBranch, fromName: t.fromName, toName: t.toName, status: t.status,
      code: i.code, name: i.name, sent: r3(i.qty), received: got == null ? null : r3(got), shortage: got == null ? 0 : r3(Math.max(0, i.qty - got)), unitCost: i.cost,
      sentValue: r2(i.qty * i.cost), receivedValue: got == null ? 0 : r2(got * i.cost) });
  }
  return out;
}

export type ReportFilter = { q: string; branch: number | null; status: TransferStatus | "all"; onlyShort: boolean };
export const DEFAULT_REPORT_FILTER: ReportFilter = { q: "", branch: null, status: "all", onlyShort: false };

export function filterReport(rows: ReportRow[], f: ReportFilter): ReportRow[] {
  return rows.filter((r) => (f.status === "all" || r.status === f.status) && (f.branch == null || r.fromBranch === f.branch || r.toBranch === f.branch)
    && (!f.onlyShort || r.shortage > 0) && smartMatch(f.q, r.label, r.code, r.name, r.fromName, r.toName));
}

export type ReportTotals = { lines: number; sent: number; received: number; shortage: number; sentValue: number; receivedValue: number; shortageValue: number };
export function reportTotals(rows: ReportRow[]): ReportTotals {
  const t: ReportTotals = { lines: rows.length, sent: 0, received: 0, shortage: 0, sentValue: 0, receivedValue: 0, shortageValue: 0 };
  for (const r of rows) { t.sent += r.sent; t.received += r.received ?? 0; t.shortage += r.shortage; t.sentValue += r.sentValue; t.receivedValue += r.receivedValue; t.shortageValue += r2(r.shortage * r.unitCost); }
  return { lines: t.lines, sent: r3(t.sent), received: r3(t.received), shortage: r3(t.shortage), sentValue: r2(t.sentValue), receivedValue: r2(t.receivedValue), shortageValue: r2(t.shortageValue) };
}
