import { describe, it, expect, vi, beforeEach } from "vitest";

const rpc = vi.fn();
vi.mock("../lib/supabase", () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a) } }));
const handlers: Record<string, (op: { payload: unknown }) => Promise<unknown>> = {};
let ops: { type: string; status: string; payload: unknown }[] = [];
vi.mock("../../lib/offline/queue", () => ({
  enqueue: vi.fn(async () => undefined),
  listOps: async () => ops,
  isNetworkError: (m: string) => /fetch|network/i.test(m || ""),
  registerOfflineHandler: (k: string, h: (op: { payload: unknown }) => Promise<unknown>) => { handlers[k] = h; },
}));
vi.mock("../../lib/offline/cache", () => ({ saveCache: vi.fn(), loadCache: vi.fn(async () => ({ data: { 7: { 0: 1 } } })), cacheKey: (...p: unknown[]) => p.join(":") }));
import { buildReturnedMap, pendingReturnedQty, returnedQtyOffline, registerReturnOfflineHandlers, PURCHASE_RETURN_OP, SALES_RETURN_OP, type ReturnOp, type ReturnRpcPayload } from "./offlineReturns";

const pl = (inv: number, items: { original_item_index: number; qty: number }[]) => ({ idempotency_key: "k", original_invoice_id: inv, date: "2026-11-30", refund_mode: "cash", refund_account_id: 1, notes: null, items }) as ReturnRpcPayload;
const qop = (kind: "purchase" | "sales", inv: number, items: { original_item_index: number; qty: number }[], status = "pending") =>
  ({ type: kind === "purchase" ? PURCHASE_RETURN_OP : SALES_RETURN_OP, status, payload: { orgId: 1, kind, payload: pl(inv, items), label: "L", total: 5 } as ReturnOp });
registerReturnOfflineHandlers();

describe("offlineReturns", () => {
  beforeEach(() => { rpc.mockReset(); ops = []; });
  it("buildReturnedMap sums per invoice/item and skips non-posted", () => {
    const m = buildReturnedMap([
      { original_invoice_id: 7, status: "posted", items: [{ original_item_index: 0, qty: 1 }, { original_item_index: 1, qty: 2 }] },
      { original_invoice_id: 7, status: "posted", items: [{ original_item_index: 0, qty: 2 }] },
      { original_invoice_id: 7, status: "void", items: [{ original_item_index: 0, qty: 9 }] },
    ]);
    expect(m).toEqual({ 7: { 0: 3, 1: 2 } });
  });
  it("pending qty counts only pending ops of the same kind and invoice", async () => {
    ops = [qop("purchase", 7, [{ original_item_index: 0, qty: 2 }]), qop("purchase", 7, [{ original_item_index: 0, qty: 1 }], "failed"), qop("sales", 7, [{ original_item_index: 0, qty: 5 }]), qop("purchase", 8, [{ original_item_index: 0, qty: 4 }])];
    expect(await pendingReturnedQty("purchase", 7)).toEqual({ 0: 2 });
    expect(await returnedQtyOffline("purchase", 1, 7)).toEqual({ 0: 3 });   // 1 من النسخة + 2 من الطابور
  });
  it("handlers: success warning, network retry, missing function, db error", async () => {
    const h = handlers[SALES_RETURN_OP];
    const op = { payload: { orgId: 1, kind: "sales", payload: pl(7, []), label: "L", total: 5 } };
    rpc.mockResolvedValueOnce({ data: { ok: true, duplicate: false, warning: "COGS missing" }, error: null });
    expect(await h(op)).toEqual({ ok: true, warnings: ["لم يُعَد المخزون/التكلفة: COGS missing"] });
    rpc.mockResolvedValueOnce({ data: null, error: { message: "Failed to fetch" } });
    expect(await h(op)).toMatchObject({ ok: false, retry: true });
    rpc.mockResolvedValueOnce({ data: null, error: { code: "PGRST202", message: "x" } });
    expect(await h(op)).toMatchObject({ ok: false, retry: false });
    rpc.mockResolvedValueOnce({ data: null, error: { message: "Quantity exceeds the returnable amount" } });
    const r = (await h(op)) as { error: string; retry: boolean };
    expect(r.retry).toBe(false); expect(r.error).toContain("Quantity exceeds");
    expect(rpc).toHaveBeenLastCalledWith("post_sales_return", expect.anything());
  });
});
