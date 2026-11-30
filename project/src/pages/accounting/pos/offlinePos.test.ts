import { describe, it, expect, vi, beforeEach } from "vitest";
vi.mock("../../lib/supabase", () => ({ supabase: { rpc: vi.fn() } }));
import { supabase } from "../../lib/supabase";
import { registerPosOfflineHandler, POS_OP } from "./offlinePos";
import { registerOfflineHandler } from "../../../lib/offline/queue";

vi.mock("../../../lib/offline/queue", async (orig) => {
  const m = await orig<typeof import("../../../lib/offline/queue")>();
  return { ...m, registerOfflineHandler: vi.fn() };
});

const op = { id: "k", type: POS_OP, label: "l", status: "pending" as const, createdAt: 1, attempts: 0, payload: { orgId: 1, offlineNo: "OFF-5-0001", total: 10, payload: { idempotency_key: "k" } } };

registerPosOfflineHandler();
const handler = (registerOfflineHandler as any).mock.calls[0][1] as (o: any) => Promise<any>;

describe("POS offline handler", () => {
  beforeEach(() => { vi.clearAllMocks(); });
  const get = async () => handler;
  it("نجاح مع تحذير المخزون السالب", async () => {
    const h = await get();
    (supabase.rpc as any).mockResolvedValue({ data: { negative_stock: ["صنف ب"] }, error: null });
    const r = await h(op);
    expect(r.ok).toBe(true); expect(r.warnings[0]).toContain("صنف ب");
  });
  it("خطأ شبكة → إعادة محاولة", async () => {
    const h = await get();
    (supabase.rpc as any).mockResolvedValue({ data: null, error: { message: "Failed to fetch" } });
    const r = await h(op); expect(r.ok).toBe(false); expect(r.retry).toBe(true);
  });
  it("رفض من الخادم → failed للمراجعة", async () => {
    const h = await get();
    (supabase.rpc as any).mockResolvedValue({ data: null, error: { message: "Payments total mismatch" } });
    const r = await h(op); expect(r.retry).toBe(false);
  });
  it("الدالة غير مُركَّبة PGRST202", async () => {
    const h = await get();
    (supabase.rpc as any).mockResolvedValue({ data: null, error: { code: "PGRST202", message: "x" } });
    const r = await h(op); expect(r.retry).toBe(false); expect(r.error).toContain("غير مُركَّبة");
  });
});
