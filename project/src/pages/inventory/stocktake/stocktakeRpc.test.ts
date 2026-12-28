import { describe, it, expect, vi, beforeEach } from "vitest";
type Res = { data: unknown; error: { code?: string; message?: string } | null };
const state = { rpc: (async () => ({ data: null, error: null })) as (n: string, a: unknown) => Promise<Res>, calls: [] as { n: string; a: unknown }[], legacy: 0 };
vi.mock("../../lib/supabase", () => ({
  supabase: {
    rpc: async (n: string, a: unknown) => { state.calls.push({ n, a }); return state.rpc(n, a); },
    from: () => { state.legacy++; return { select: () => ({ eq: () => ({ single: async () => ({ data: { quantity: 0, price: 0 }, error: null }) }) }), insert: () => ({ select: () => ({ single: async () => ({ data: { id: 1 }, error: null }) }) }), update: () => ({ eq: () => ({ select: async () => ({ data: [{ id: 1 }], error: null }) }) }) }; },
  },
}));
vi.mock("../../lib/accountingDb", () => ({ createEntry: vi.fn() }));
import { applyStocktake, STOCKTAKE_ERR } from "./stocktakeApi";

const rows = [{ item: { id: 5, name: "فحمات" }, actual: 10 }, { item: { id: 6, name: "زيت" }, actual: 3 }, { item: { id: 7, name: "لم يُعدّ" }, actual: null }] as never;
const args = (o: Record<string, unknown> = {}) => ({ orgId: 1, branchId: 72, no: "CNT-1", reason: "جرد سنوي", date: "2026-12-28", userId: null, gl: { inventoryAccountId: 976, counterAccountId: 500 }, rows, ...o }) as never;
beforeEach(() => { state.calls = []; state.legacy = 0; });

describe("applyStocktake — الدالة الذرية", () => {
  it("يرسل الصفوف المعدودة فقط مع الحسابات ويحوّل النتيجة", async () => {
    state.rpc = async () => ({ data: { ok: true, applied: [{ id: 5, name: "فحمات", delta: 2, value: 20 }], failed: [{ id: 6, error: "ERR_NOT_IN_BRANCH" }], skipped: 0, entry_id: 99 }, error: null });
    const r = await applyStocktake(args());
    expect(state.calls).toHaveLength(1); expect(state.calls[0].n).toBe("gl_stocktake_apply");
    const p = (state.calls[0].a as { p: Record<string, unknown> }).p;
    expect(p).toMatchObject({ branch_id: 72, no: "CNT-1", post_gl: true, inventory_account_id: 976, counter_account_id: 500, rows: [{ product_id: 5, actual: 10 }, { product_id: 6, actual: 3 }] });
    expect(r.applied).toEqual([{ id: 5, name: "فحمات", delta: 2, value: 20 }]);
    expect(r.failed).toEqual([{ id: 6, name: "زيت", error: "ERR_NOT_IN_BRANCH" }]);
    expect(r.entryId).toBe(99); expect(r.skipped).toBe(1); expect(state.legacy).toBe(0);
  });
  it("بلا قيد: post_gl=false وحسابات null", async () => {
    state.rpc = async () => ({ data: { applied: [], failed: [], skipped: 2, entry_id: null }, error: null });
    await applyStocktake(args({ gl: null }));
    expect((state.calls[0].a as { p: Record<string, unknown> }).p).toMatchObject({ post_gl: false, inventory_account_id: null, counter_account_id: null });
  });
  it("دالة غير موجودة → الطريقة السابقة", async () => {
    state.rpc = async () => ({ data: null, error: { code: "PGRST202", message: "Could not find the function" } });
    const r = await applyStocktake(args({ gl: null })); expect(state.legacy).toBeGreaterThan(0); expect(r.applied.length + r.failed.length + r.skipped).toBeGreaterThan(0);
  });
  it("خطأ حقيقي من الخادم → كل الصفوف فاشلة ولا رجوع للطريقة السابقة (لا كتابة جزئية)", async () => {
    state.rpc = async () => ({ data: null, error: { code: "42501", message: "no permission to apply a stock count" } });
    const r = await applyStocktake(args());
    expect(state.legacy).toBe(0); expect(r.applied).toHaveLength(0); expect(r.failed.map((x) => x.id)).toEqual([5, 6]); expect(r.failed[0].error).toContain("no permission"); expect(r.skipped).toBe(1);
  });
  it("بلا فرع محدد → الطريقة السابقة مباشرة", async () => {
    await applyStocktake(args({ branchId: null, gl: null })); expect(state.calls).toHaveLength(0); expect(state.legacy).toBeGreaterThan(0);
  });
  it("رموز الأخطاء الجديدة لها نص عربي وإنجليزي", () => { for (const k of ["ERR_QTY_INVALID", "ERR_NOT_IN_BRANCH"]) { expect(STOCKTAKE_ERR[k].ar).toBeTruthy(); expect(STOCKTAKE_ERR[k].en).toBeTruthy(); } });
});
