import { beforeEach, describe, expect, it, vi } from "vitest";
const state: { rpc: { data: unknown; error: unknown }; rows: unknown[] } = { rpc: { data: null, error: null }, rows: [] };
vi.mock("./supabase", () => ({ supabase: { rpc: vi.fn(async () => state.rpc), from: () => { const c: Record<string, unknown> = {}; c.select = () => c; c.eq = () => Promise.resolve({ data: state.rows, error: null }); return c; } } }));
import { fetchCreditLimits, fetchMyCreditLimit, setCreditLimit } from "./creditLimit";

describe("واجهة سقف الآجل", () => {
  beforeEach(() => { state.rpc = { data: null, error: null }; state.rows = []; });
  it("السقف الفعّال: رقم، أو null عند عدم وجوده/خطأ/الدالة غير مُنفَّذة", async () => {
    state.rpc = { data: "2000.00", error: null }; expect(await fetchMyCreditLimit(1)).toBe(2000);
    state.rpc = { data: null, error: null }; expect(await fetchMyCreditLimit(1)).toBeNull();
    state.rpc = { data: null, error: { message: "Could not find the function" } }; expect(await fetchMyCreditLimit(1)).toBeNull();
  });
  it("قراءة السقوف تحوّل المبالغ إلى أرقام", async () => {
    state.rows = [{ user_id: null, max_credit_amount: "1000.00" }, { user_id: "u1", max_credit_amount: 500 }];
    expect(await fetchCreditLimits(1)).toEqual([{ user_id: null, max_credit_amount: 1000 }, { user_id: "u1", max_credit_amount: 500 }]);
  });
  it("تعيين السقف: ينجح أو يعيد رسالة الخطأ", async () => {
    expect(await setCreditLimit(1, null, 1000)).toEqual({ ok: true });
    state.rpc = { data: null, error: { message: "only an administrator" } }; expect(await setCreditLimit(1, "u1", 5)).toEqual({ ok: false, error: "only an administrator" });
  });
});
