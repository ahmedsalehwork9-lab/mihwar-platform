import { describe, it, expect, beforeEach, vi } from "vitest";
vi.mock("../../lib/supabase", () => ({ supabase: {} }));
import { memoryKV, setDefaultKV } from "../../../lib/offline/storage";
import { listOps, clearHandlers } from "../../../lib/offline/queue";
import { queueVoucher, voucherLabel } from "./offlineVoucher";

beforeEach(() => { setDefaultKV(memoryKV()); clearHandlers(); });

describe("offline voucher queue", () => {
  const p = { idempotency_key: "k-1", kind: "receipt" as const, date: "2026-11-30", treasury_account_id: 10, counter_account_id: 11, amount: 150.5, description: "d", notes: null, branch_id: 5, party_id: null };
  it("يحفظ السند في الطابور بنفس مفتاح التكرار ولا يكرره", async () => {
    await queueVoucher(1, p); await queueVoucher(1, p);
    const l = await listOps();
    expect(l).toHaveLength(1);
    expect(l[0].id).toBe("k-1");
    expect(l[0].type).toBe("voucher");
    expect(l[0].label).toBe(voucherLabel("receipt", 150.5, "2026-11-30"));
  });
});
