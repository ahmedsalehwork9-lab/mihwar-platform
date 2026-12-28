import { describe, it, expect, vi, beforeEach } from "vitest";
const state = { rpc: (async () => ({ data: null, error: { code: "PGRST202", message: "Could not find the function public.gl_stocktake_apply" } })) as () => Promise<{ data: unknown; error: { code?: string; message?: string } | null }>, updRows: [{ id: 1 }] as { id: number }[], delOk: true, moves: [] as number[], deleted: [] as number[] };
vi.mock("../../lib/supabase", () => ({
  supabase: { rpc: async () => state.rpc(), from: (tbl: string) => {
    if (tbl === "products") return {
      select: () => ({ eq: () => ({ single: async () => ({ data: { quantity: 0, price: 0 }, error: null }) }) }),
      update: () => ({ eq: () => ({ select: async () => ({ data: state.updRows, error: null }) }) }),
    };
    return {
      insert: () => ({ select: () => ({ single: async () => { state.moves.push(7); return { data: { id: 7 }, error: null }; } }) }),
      delete: () => ({ eq: async (_c: string, id: number) => { state.deleted.push(id); return { error: state.delOk ? null : { message: "x" } }; } }),
    };
  } },
}));
vi.mock("../../lib/accountingDb", () => ({ createEntry: vi.fn() }));
import { applyStocktake } from "./stocktakeApi";
const args = { orgId: 1, branchId: 73, no: "CNT-1", reason: "t", date: "2026-12-17", userId: null, gl: null, rows: [{ item: { id: 5, name: "clip" }, actual: 10 }] } as never;
beforeEach(() => { state.updRows = [{ id: 1 }]; state.delOk = true; state.moves = []; state.deleted = []; });
describe("applyStocktake — silent RLS rejection", () => {
  it("applies when the balance update affects a row", async () => { const r = await applyStocktake(args); expect(r.applied).toHaveLength(1); expect(r.failed).toHaveLength(0); });
  it("0 rows updated → failed + movement removed (no false success)", async () => {
    state.updRows = []; const r = await applyStocktake(args);
    expect(r.applied).toHaveLength(0); expect(r.failed[0].error).toBe("ERR_QTY"); expect(state.deleted).toEqual([7]);
  });
  it("0 rows and movement cannot be removed → distinct error", async () => {
    state.updRows = []; state.delOk = false; const r = await applyStocktake(args); expect(r.failed[0].error).toBe("ERR_QTY_STALE_MOVE");
  });
});
