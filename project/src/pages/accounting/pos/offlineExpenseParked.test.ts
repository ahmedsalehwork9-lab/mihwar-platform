import { describe, it, expect, vi, beforeEach } from "vitest";

const rpc = vi.fn(); const from = vi.fn();
vi.mock("../../lib/supabase", () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a), from: (...a: unknown[]) => from(...a) } }));
const handlers: Record<string, (op: { payload: unknown }) => Promise<unknown>> = {};
let ops: { type: string; status: string; payload: unknown }[] = [];
const removed: string[] = [];
vi.mock("../../../lib/offline/queue", () => ({
  enqueue: vi.fn(async (type: string, payload: unknown) => { ops.push({ type, status: "pending", payload }); }),
  listOps: async () => ops, removeOp: async (id: string) => { removed.push(id); },
  newOpId: () => "key-1", isNetworkError: (m: string) => /fetch|network/i.test(m || ""),
  registerOfflineHandler: (k: string, h: (op: { payload: unknown }) => Promise<unknown>) => { handlers[k] = h; },
}));
const store: Record<string, unknown> = {};
vi.mock("../../../lib/offline/cache", () => ({
  saveCache: vi.fn(async (k: string, d: unknown) => { store[k] = d; }),
  loadCache: vi.fn(async (k: string) => (k in store ? { data: store[k] } : null)),
  cacheKey: (...p: unknown[]) => p.join(":"),
}));
import { registerShiftExpenseHandler, queuedExpensesTotal, SHIFT_EXPENSE_OP, type ShiftExpenseOp } from "./offlineShiftExpense";
import { registerParkedOfflineHandlers, parkLocally, dropLocalParked, loadLocalParked, unparkLater, PARK_OP, UNPARK_OP, localParkedKey, serverParkedKey, type ParkOp } from "./offlineParked";
import { estimateShiftSummary } from "./offlinePosLogic";

registerShiftExpenseHandler(); registerParkedOfflineHandlers();
const expOp = (p: Partial<ShiftExpenseOp["payload"]>, status = "pending") => ({ type: SHIFT_EXPENSE_OP, status, payload: { orgId: 1, label: "L", payload: { idempotency_key: "k", shift_id: 5, branch_id: 1, date: "2026-11-30", amount: 10, reason: null, expense_account_id: 2, cash_account_id: 3, ...p } } as ShiftExpenseOp });

describe("shift expense offline", () => {
  beforeEach(() => { rpc.mockReset(); ops = []; for (const k of Object.keys(store)) delete store[k]; });
  it("queued total counts only pending expenses of the shift (real id or local key)", async () => {
    ops = [expOp({ amount: 10 }), expOp({ amount: 5.5 }), expOp({ amount: 99 }, "failed"), expOp({ shift_id: 9, amount: 40 }), expOp({ shift_id: null, shift_local_key: "lk", amount: 7 })];
    expect(await queuedExpensesTotal({ id: 5 })).toBe(15.5);
    expect(await queuedExpensesTotal({ id: -1, local_key: "lk" })).toBe(7);
  });
  it("estimate subtracts queued expenses from expected cash", () => {
    const r = estimateShiftSummary({ count: 1, cashCollected: 100, cardCollected: 0, creditTotal: 0, salesTotal: 100, expenses: 5, expected: 0 }, 50, [], 20);
    expect(r.expenses).toBe(25); expect(r.expected).toBe(125);
  });
  it("handler: pending local shift fails; success; network retry; db error", async () => {
    const h = handlers[SHIFT_EXPENSE_OP];
    expect(await h(expOp({ shift_id: null, shift_local_key: "nope" }))).toMatchObject({ ok: false, retry: false });
    rpc.mockResolvedValueOnce({ data: { ok: true, duplicate: false }, error: null });
    expect(await h(expOp({}))).toEqual({ ok: true });
    rpc.mockResolvedValueOnce({ data: null, error: { message: "Failed to fetch" } });
    expect(await h(expOp({}))).toMatchObject({ retry: true });
    rpc.mockResolvedValueOnce({ data: null, error: { message: "Shift is closed" } });
    expect(await h(expOp({}))).toMatchObject({ ok: false, retry: false });
    expect(rpc.mock.calls[0][1].p.shift_local_key).toBeUndefined();
  });
});

describe("parked offline", () => {
  beforeEach(() => { from.mockReset(); ops = []; removed.length = 0; for (const k of Object.keys(store)) delete store[k]; });
  const data = { items: [{ productId: 1, qty: 1, disc: 0 }], discount: "0", custId: "" as const, payType: "cash" };
  it("park locally adds a negative-id entry + queue op; drop cancels the op", async () => {
    const it = await parkLocally(1, 2, { cashier: "c", label: "L", data });
    expect(it.id).toBeLessThan(0); expect(it.data.opKey).toBe("key-1");
    expect(ops[0].type).toBe(PARK_OP); expect((await loadLocalParked(1, 2)).length).toBe(1);
    await dropLocalParked(1, 2, it);
    expect(removed).toEqual(["key-1"]); expect((await loadLocalParked(1, 2)).length).toBe(0);
  });
  it("park handler skips insert when opKey already exists, otherwise inserts and clears local entry", async () => {
    const op = { payload: { orgId: 1, branch_id: 2, cashier: "c", label: "L", data: { ...data, opKey: "key-1" }, localId: -5 } as ParkOp };
    store[localParkedKey(1, 2)] = [{ id: -5 }, { id: -6 }];
    const chain = (res: unknown) => ({ select: () => ({ eq: () => ({ eq: () => ({ limit: async () => res }) }) }) });
    from.mockReturnValueOnce(chain({ data: [{ id: 9 }], error: null }));
    expect(await handlers[PARK_OP](op)).toEqual({ ok: true });
    expect(store[localParkedKey(1, 2)]).toEqual([{ id: -6 }]);
    const insert = vi.fn(async () => ({ error: null }));
    from.mockReturnValueOnce(chain({ data: [], error: null })).mockReturnValueOnce({ insert });
    expect(await handlers[PARK_OP](op)).toEqual({ ok: true });
    expect(insert).toHaveBeenCalledTimes(1);
    from.mockReturnValueOnce(chain({ data: [], error: null })).mockReturnValueOnce({ insert: async () => ({ error: { message: "Failed to fetch" } }) });
    expect(await handlers[PARK_OP](op)).toMatchObject({ ok: false, retry: true });
  });
  it("unpark later queues a delete and hides the entry from the server-list cache", async () => {
    store[serverParkedKey(1, 2)] = [{ id: 7 }, { id: 8 }];
    await unparkLater(1, 2, 7);
    expect(ops[0].type).toBe(UNPARK_OP); expect(store[serverParkedKey(1, 2)]).toEqual([{ id: 8 }]);
    from.mockReturnValueOnce({ delete: () => ({ eq: async () => ({ error: null }) }) });
    expect(await handlers[UNPARK_OP]({ payload: { parkedId: 7 } })).toEqual({ ok: true });
  });
});
