import { describe, it, expect, vi, beforeEach } from "vitest";

const rpc = vi.fn();
vi.mock("./supabase", () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a) } }));
const handlers: Record<string, (op: { payload: unknown }) => Promise<unknown>> = {};
vi.mock("../../lib/offline/queue", () => ({
  enqueue: vi.fn(async () => undefined), newOpId: () => "id",
  isNetworkError: (m: string) => /fetch|network/i.test(m || ""),
  registerOfflineHandler: (k: string, h: (op: { payload: unknown }) => Promise<unknown>) => { handlers[k] = h; },
}));
const store: Record<string, unknown> = {};
vi.mock("../../lib/offline/cache", () => ({
  saveCache: vi.fn(async (k: string, d: unknown) => { store[k] = d; }),
  loadCache: vi.fn(async (k: string) => (k in store ? { data: store[k] } : null)),
  cacheKey: (...p: unknown[]) => p.join(":"),
}));
import { isLocalId, newLocalId, remapInvoiceIds, resolveEntityId, registerEntityOfflineHandlers, appendToCachedList, appendToCachedArray, PARTY_OP, PRODUCT_OP, type EntityOp } from "./offlineEntities";

registerEntityOfflineHandlers();
const op = (kind: "party" | "product", localId: number) => ({ payload: { orgId: 1, kind, localId, payload: {}, label: "L" } as EntityOp });

describe("offlineEntities", () => {
  beforeEach(() => { rpc.mockReset(); for (const k of Object.keys(store)) delete store[k]; });
  it("local ids are negative and unique-ish", () => { const a = newLocalId(), b = newLocalId(); expect(isLocalId(a)).toBe(true); expect(a).not.toBe(b); expect(isLocalId(5)).toBe(false); });
  it("handler saves id mapping; remap replaces party/product/tender ids", async () => {
    rpc.mockResolvedValueOnce({ data: { ok: true, id: 77, duplicate: false }, error: null });
    expect(await handlers[PARTY_OP](op("party", -5))).toEqual({ ok: true });
    rpc.mockResolvedValueOnce({ data: { ok: true, id: 99, duplicate: false }, error: null });
    await handlers[PRODUCT_OP](op("product", -6));
    expect(await resolveEntityId("party", -5)).toBe(77);
    expect(await resolveEntityId("party", 12)).toBe(12);
    const r = await remapInvoiceIds({ party_id: -5, items: [{ product_id: -6 }, { product_id: 3 }], tenders: [{ party_id: -5 }, { party_id: null }] });
    expect(r).toEqual({ ok: true, payload: { party_id: 77, items: [{ product_id: 99 }, { product_id: 3 }], tenders: [{ party_id: 77 }, { party_id: null }] } });
  });
  it("remap fails clearly when the creation has not synced", async () => {
    const r = await remapInvoiceIds({ party_id: -1234, items: [] });
    expect(r.ok).toBe(false);
  });
  it("handler: network retry, missing function, db error", async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { message: "Failed to fetch" } });
    expect(await handlers[PARTY_OP](op("party", -1))).toMatchObject({ ok: false, retry: true });
    rpc.mockResolvedValueOnce({ data: null, error: { code: "PGRST202", message: "x" } });
    expect(await handlers[PRODUCT_OP](op("product", -1))).toMatchObject({ ok: false, retry: false });
    rpc.mockResolvedValueOnce({ data: null, error: { message: "Account is invalid" } });
    expect(await handlers[PARTY_OP](op("party", -1))).toMatchObject({ ok: false, retry: false });
  });
  it("append helpers add into cached lists without duplicates", async () => {
    store["k1"] = { pps: [{ id: 1 }] }; await appendToCachedList("k1", "pps", { id: -2 }); await appendToCachedList("k1", "pps", { id: -2 });
    expect((store["k1"] as { pps: unknown[] }).pps).toHaveLength(2);
    store["k2"] = [{ id: 1 }]; await appendToCachedArray("k2", { id: -3 }); expect(store["k2"]).toHaveLength(2);
    await appendToCachedArray("missing", { id: 1 }); expect("missing" in store).toBe(false);
  });
});
