import { describe, it, expect, vi, beforeEach } from "vitest";

const rpc = vi.fn();
vi.mock("../lib/supabase", () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a) } }));
const handlers: Record<string, (op: { payload: unknown }) => Promise<unknown>> = {};
vi.mock("../../lib/offline/queue", () => ({
  enqueue: vi.fn(async () => undefined),
  isNetworkError: (m: string) => /fetch|network/i.test(m || ""),
  registerOfflineHandler: (k: string, h: (op: { payload: unknown }) => Promise<unknown>) => { handlers[k] = h; },
}));
import { receiveLocal, purchaseLabel, postPurchaseRpc, registerPurchaseOfflineHandler, PURCHASE_OP, type PurchaseOp, type PurchaseRpcPayload } from "./offlinePurchase";

const pl = { idempotency_key: "k", branch_id: 5, date: "2026-11-30", supplier_name: "م" } as unknown as PurchaseRpcPayload;
const op = (): { payload: PurchaseOp } => ({ payload: { orgId: 1, payload: pl, label: "L", total: 10 } });
registerPurchaseOfflineHandler();
const h = handlers[PURCHASE_OP];

describe("offlinePurchase", () => {
  beforeEach(() => rpc.mockReset());
  it("receiveLocal adds only positive qty for known products", () => {
    const all = [{ id: 1, quantity: 5 }, { id: 2, quantity: 1 }] as never[];
    const r = receiveLocal(all, [{ product_id: 1, qty: 3 }, { product_id: null, qty: 9 }, { product_id: 2, qty: 0 }]) as unknown as { id: number; quantity: number }[];
    expect(r.map((x) => x.quantity)).toEqual([8, 1]);
  });
  it("label", () => expect(purchaseLabel(null, 12.5, "2026-11-30")).toContain("مورد نقدي — 12.50"));
  it("rpc success / duplicate", async () => {
    rpc.mockResolvedValueOnce({ data: { ok: true, duplicate: false, invoice_no: 3, invoice_year: 2026 }, error: null });
    expect(await postPurchaseRpc(1, pl)).toEqual({ ok: true, duplicate: false, invoiceNo: 3, invoiceYear: 2026 });
    rpc.mockResolvedValueOnce({ data: { ok: true, duplicate: true }, error: null });
    expect(await h(op())).toEqual({ ok: true, warnings: ["رُفعت سابقًا — لم تتكرر"] });
  });
  it("network error retries; missing function and DB error fail permanently", async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { message: "Failed to fetch" } });
    expect(await h(op())).toMatchObject({ ok: false, retry: true });
    rpc.mockResolvedValueOnce({ data: null, error: { code: "PGRST202", message: "x" } });
    expect(await h(op())).toMatchObject({ ok: false, retry: false });
    rpc.mockResolvedValueOnce({ data: null, error: { message: "Account 13 is invalid" } });
    const r = (await h(op())) as { error: string; retry: boolean };
    expect(r.retry).toBe(false); expect(r.error).toContain("Account 13");
  });
});
