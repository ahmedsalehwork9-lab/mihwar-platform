// =============================================================
// src/pages/inventory/branchTransfer/transferApi.ts
// قراءة الأصناف/السجل + استدعاء دوال send/receive/cancel_branch_transfer (RPC فقط، لا كتابة مباشرة).
// =============================================================
import { supabase } from "../../lib/supabase";
import type { StockItem, TransferRow, TransferStatus } from "./transferLogic";

const PAGE = 1000;
export async function fetchBranchItems(branchId: number): Promise<{ items: StockItem[]; error: string | null }> {
  const items: StockItem[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase.from("products").select("id, product_code, product_name, quantity, price")
      .eq("shop_id", branchId).order("product_name", { ascending: true }).order("id", { ascending: true }).range(from, from + PAGE - 1);
    if (error) return { items, error: error.message };
    const rows = (data as Record<string, unknown>[]) || [];
    for (const r of rows) items.push({ id: Number(r.id), code: String(r.product_code ?? ""), name: String(r.product_name ?? "—"), qty: Number(r.quantity) || 0, cost: Number(r.price) || 0 });
    if (rows.length < PAGE) break;
  }
  return { items, error: null };
}

export async function fetchTransfers(orgId: number, names: Map<number, string>): Promise<{ rows: TransferRow[]; error: string | null }> {
  const { data, error } = await supabase.from("branch_stock_transfers")
    .select("id, transfer_no, transfer_year, from_branch, to_branch, status, total_cost, notes, sent_at, received_at")
    .eq("organization_id", orgId).order("id", { ascending: false }).limit(500);
  if (error) return { rows: [], error: error.message };
  const rows = ((data as Record<string, unknown>[]) || []).map((r): TransferRow => ({
    id: Number(r.id), no: Number(r.transfer_no), year: Number(r.transfer_year), fromBranch: Number(r.from_branch), toBranch: Number(r.to_branch),
    fromName: names.get(Number(r.from_branch)) ?? `#${r.from_branch}`, toName: names.get(Number(r.to_branch)) ?? `#${r.to_branch}`,
    status: r.status as TransferStatus, total: Number(r.total_cost) || 0, notes: String(r.notes ?? ""), sentAt: String(r.sent_at ?? ""), receivedAt: (r.received_at as string | null) ?? null,
  }));
  return { rows, error: null };
}

export type TransferItemRow = { id: number; name: string; code: string; qty: number; cost: number; received: number | null };
export async function fetchTransferItems(id: number): Promise<TransferItemRow[]> {
  const { data } = await supabase.from("branch_stock_transfer_items").select("*").eq("transfer_id", id).order("id");
  return ((data as Record<string, unknown>[]) || []).map((r) => ({ id: Number(r.id), received: r.received_qty == null ? null : Number(r.received_qty), name: String(r.product_name ?? ""), code: String(r.product_code ?? ""), qty: Number(r.qty) || 0, cost: Number(r.unit_cost) || 0 }));
}

type Rpc = { ok: boolean; error: string | null; data: Record<string, unknown> | null };
async function rpc(fn: string, args: Record<string, unknown>): Promise<Rpc> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) return { ok: false, error: error.message, data: null };
  return { ok: true, error: null, data: (data as Record<string, unknown>) ?? null };
}
export const sendTransfer = (orgId: number, payload: Record<string, unknown>) => rpc("send_branch_transfer", { p_org: orgId, p: payload });
export const receiveTransfer = (orgId: number, id: number, received?: { item_id: number; qty: number }[]) =>
  rpc("receive_branch_transfer", received ? { p_org: orgId, p_id: id, p_received: received } : { p_org: orgId, p_id: id });
export const cancelTransfer = (orgId: number, id: number) => rpc("cancel_branch_transfer", { p_org: orgId, p_id: id });

/** تقرير التحويلات: تحويلات الفترة (حسب تاريخ الإرسال) مع أصنافها. قراءة فقط. */
export async function fetchTransferReport(orgId: number, from: string, to: string, names: Map<number, string>): Promise<{ list: import("./transferReport").RawTransfer[]; error: string | null }> {
  const { data, error } = await supabase.from("branch_stock_transfers")
    .select("id, transfer_no, transfer_year, from_branch, to_branch, status, sent_at, items:branch_stock_transfer_items(product_code, product_name, qty, received_qty, unit_cost)")
    .eq("organization_id", orgId).gte("sent_at", `${from}T00:00:00`).lte("sent_at", `${to}T23:59:59`).order("id", { ascending: false }).limit(1000);
  if (error) return { list: [], error: error.message };
  const list = ((data as Record<string, unknown>[]) || []).map((r) => ({
    id: Number(r.id), no: Number(r.transfer_no), year: Number(r.transfer_year), fromBranch: Number(r.from_branch), toBranch: Number(r.to_branch),
    fromName: names.get(Number(r.from_branch)) ?? `#${r.from_branch}`, toName: names.get(Number(r.to_branch)) ?? `#${r.to_branch}`,
    status: r.status as TransferStatus, sentAt: String(r.sent_at ?? ""),
    items: ((r.items as Record<string, unknown>[]) || []).map((i) => ({ code: String(i.product_code ?? ""), name: String(i.product_name ?? ""), qty: Number(i.qty) || 0, received: i.received_qty == null ? null : Number(i.received_qty), cost: Number(i.unit_cost) || 0 })),
  }));
  return { list, error: null };
}
