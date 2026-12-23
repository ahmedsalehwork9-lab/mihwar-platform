import { beforeEach, describe, expect, it, vi } from "vitest";

const state: { rpc: { data: unknown; error: unknown }; tables: Record<string, unknown[]> } = { rpc: { data: null, error: null }, tables: {} };
vi.mock("../lib/supabase", () => {
  const chain = (table: string) => { const c: Record<string, unknown> = {}; const t = { then: (r: (v: unknown) => unknown) => r({ data: state.tables[table] ?? [], error: null }) };
    for (const k of ["select", "eq", "in", "order", "limit"]) c[k] = () => c; return Object.assign(c, t); };
  return { supabase: { rpc: vi.fn(async () => state.rpc), from: (t: string) => chain(t) } };
});

const U = (id: string) => ({ id, full_name: id, email: `${id}@x.com`, role: "employee", is_active: true });

describe("fetchBranchUsers", () => {
  beforeEach(() => { state.rpc = { data: null, error: null }; state.tables = {}; });
  it("يستخدم الدالة الآمنة متى أعادت مستخدمين", async () => {
    const { fetchBranchUsers } = await import("./branchApi");
    state.rpc = { data: [U("a"), U("b")], error: null }; state.tables = { profiles: [U("z")] };
    expect((await fetchBranchUsers(72)).map((u) => u.id)).toEqual(["a", "b"]);
  });
  it("الدالة غير منفَّذة (خطأ) → القراءة المباشرة كما كانت", async () => {
    const { fetchBranchUsers } = await import("./branchApi");
    state.rpc = { data: null, error: { message: "function not found" } }; state.tables = { user_branches: [], profiles: [U("z")] };
    expect((await fetchBranchUsers(72)).map((u) => u.id)).toEqual(["z"]);
  });
  it("الدالة أعادت فارغًا → القراءة المباشرة", async () => {
    const { fetchBranchUsers } = await import("./branchApi");
    state.rpc = { data: [], error: null }; state.tables = { user_branches: [], profiles: [U("me")] };
    expect((await fetchBranchUsers(72)).map((u) => u.id)).toEqual(["me"]);
  });
});

describe("setupBranchAccounting", () => {
  it("ينجح ويعيد ما أُنشئ", async () => {
    const { setupBranchAccounting } = await import("./branchApi");
    state.rpc = { data: { created: [{ role: "revenue", code: "4108" }], kept: ["cash"], relinked: [] }, error: null };
    const r = await setupBranchAccounting(90);
    expect(r).toEqual({ ok: true, created: [{ role: "revenue", code: "4108" }], kept: ["cash"], relinked: [] });
  });
  it("يميّز غياب الدالة (لم تُنفَّذ بعد) عن باقي الأخطاء", async () => {
    const { setupBranchAccounting } = await import("./branchApi");
    state.rpc = { data: null, error: { message: "Could not find the function public.setup_branch_accounting(p_branch) in the schema cache", code: "PGRST202" } };
    expect(await setupBranchAccounting(90)).toMatchObject({ ok: false, missing: true });
    state.rpc = { data: null, error: { message: "غير مصرّح" } };
    expect(await setupBranchAccounting(90)).toMatchObject({ ok: false, missing: false, error: "غير مصرّح" });
  });
});
