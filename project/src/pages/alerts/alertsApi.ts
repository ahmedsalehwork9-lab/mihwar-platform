// =============================================================
// src/pages/alerts/alertsApi.ts — قراءة فقط. بحث المخزون من الخادم (حدّ 1000 صف للاستعلام الواحد → تصفح بالصفحات).
// =============================================================
import { supabase } from "../lib/supabase";
import type { DraftEntry, RecurringDue, StockRow, TransferEvent } from "./alertsLogic";

const PAGE = 1000; const MAX_PAGES = 5;
const COLS = "id, product_name, product_code, quantity, min_quantity, reorder_level";

async function paged(build: (from: number, to: number) => PromiseLike<{ data: unknown; error: unknown }>): Promise<{ rows: StockRow[]; truncated: boolean }> {
  const all: StockRow[] = [];
  for (let p = 0; p < MAX_PAGES; p++) {
    const { data, error } = await build(p * PAGE, p * PAGE + PAGE - 1); if (error) throw error;
    const rows = (data as StockRow[]) || []; all.push(...rows); if (rows.length < PAGE) return { rows: all, truncated: false };
  }
  return { rows: all, truncated: true };
}
/** أصناف الفرع التي كميتها ≤ الحد الافتراضي + كل صنف له حد خاص (لمقارنته محليًا). */
export async function fetchStockRows(shopId: number, def: number): Promise<{ rows: StockRow[]; truncated: boolean }> {
  const [a, b] = await Promise.all([
    paged((f, t) => supabase.from("products").select(COLS).eq("shop_id", shopId).lte("quantity", def).order("id").range(f, t)),
    paged((f, t) => supabase.from("products").select(COLS).eq("shop_id", shopId).or("min_quantity.gt.0,reorder_level.gt.0").order("id").range(f, t)),
  ]);
  const m = new Map<number, StockRow>(); for (const r of [...a.rows, ...b.rows]) m.set(r.id, r);
  return { rows: [...m.values()], truncated: a.truncated || b.truncated };
}
export async function fetchDraftEntries(orgId: number, branchId: number | null): Promise<DraftEntry[]> {
  let q = supabase.from("gl_journal_entries").select("id, entry_no, entry_year, date, description, status").eq("organization_id", orgId).eq("status", "draft").order("date", { ascending: true }).limit(500);
  if (branchId != null) q = q.eq("branch_id", branchId);
  const { data, error } = await q; if (error) throw error; return (data as DraftEntry[]) || [];
}

/** القيود المتكررة النشطة (قراءة فقط): الموعد القادم ونهاية التكرار. الفرع اختياري لتقييد الرؤية. */
export async function fetchRecurringDue(orgId: number, branchId: number | null): Promise<RecurringDue[]> {
  let q = supabase.from("gl_journal_recurring").select("id, name, next_run, end_date, is_active, branch_id").eq("organization_id", orgId).eq("is_active", true).order("next_run", { ascending: true }).limit(500);
  if (branchId != null) q = q.or(`branch_id.is.null,branch_id.eq.${branchId}`);
  const { data, error } = await q; if (error) throw error; return (data as RecurringDue[]) || [];
}

/** التحويلات بين الفروع: كل ما بانتظار الاستلام + ما حدث خلال 30 يومًا. قراءة فقط. */
export async function fetchTransferEvents(orgId: number): Promise<TransferEvent[]> {
  const since = new Date(Date.now() - 30 * 86400000).toISOString();
  const { data, error } = await supabase.from("branch_stock_transfers")
    .select("id, transfer_no, transfer_year, from_branch, to_branch, status, sent_at, received_at, items:branch_stock_transfer_items(qty, received_qty)")
    .eq("organization_id", orgId).or(`status.eq.sent,sent_at.gte.${since}`).order("id", { ascending: false }).limit(300);
  if (error) throw error;
  const rows = (data as Record<string, unknown>[]) || [];
  const ids = [...new Set(rows.flatMap((r) => [Number(r.from_branch), Number(r.to_branch)]))];
  const names = new Map<number, string>();
  if (ids.length) { const { data: sh } = await supabase.from("shops").select("id, shop_name").in("id", ids); for (const x of (sh as { id: number; shop_name: string }[]) || []) names.set(Number(x.id), x.shop_name); }
  return rows.map((r): TransferEvent => {
    const items = (r.items as { qty: number; received_qty: number | null }[]) || [];
    const sentQty = items.reduce((a, i) => a + (Number(i.qty) || 0), 0);
    const got = r.status === "received" ? items.reduce((a, i) => a + (i.received_qty == null ? Number(i.qty) || 0 : Number(i.received_qty) || 0), 0) : null;
    return { id: Number(r.id), no: Number(r.transfer_no), year: Number(r.transfer_year), fromBranch: Number(r.from_branch), toBranch: Number(r.to_branch),
      fromName: names.get(Number(r.from_branch)) ?? `#${r.from_branch}`, toName: names.get(Number(r.to_branch)) ?? `#${r.to_branch}`,
      status: r.status as TransferEvent["status"], sentAt: String(r.sent_at ?? ""), receivedAt: (r.received_at as string | null) ?? null, sentQty, receivedQty: got };
  });
}
