import { describe, expect, it } from "vitest";
import { buildTransferLines, isNetworkLike } from "./transferLogic";

const from = { account_id: 10, branch_id: 2, name: "شبكة مدى" }; const to = { account_id: 20, branch_id: 2, name: "البنك الأهلي" };
const sum = (l: { debit: number; credit: number }[]) => [l.reduce((s, x) => s + x.debit, 0), l.reduce((s, x) => s + x.credit, 0)];

describe("network settlement lines", () => {
  it("plain transfer without fee is the old 2-line entry", () => {
    const r = buildTransferLines({ from, to, amount: 1000 }); expect(r.ok).toBe(true);
    if (r.ok) { expect(r.lines).toHaveLength(2); expect(r.lines[0]).toMatchObject({ account_id: 20, debit: 1000 }); expect(r.lines[1]).toMatchObject({ account_id: 10, credit: 1000 }); }
  });
  it("fee splits the debit side and keeps the entry balanced", () => {
    const r = buildTransferLines({ from, to, amount: 1000, fee: { account_id: 55, amount: 8.5, label: "عمولة" } });
    expect(r.ok).toBe(true);
    if (r.ok) { expect(r.lines).toHaveLength(3); expect(r.lines[0].debit).toBe(991.5); expect(r.lines[1]).toMatchObject({ account_id: 55, debit: 8.5 }); const [d, c] = sum(r.lines); expect(d).toBe(c); }
  });
  it("rejects bad amount, fee ≥ amount, fee without account", () => {
    expect(buildTransferLines({ from, to, amount: 0 })).toEqual({ ok: false, error: "AMOUNT" });
    expect(buildTransferLines({ from, to, amount: 10, fee: { account_id: 5, amount: 10, label: "" } })).toEqual({ ok: false, error: "FEE" });
    expect(buildTransferLines({ from, to, amount: 10, fee: { account_id: null, amount: 1, label: "" } })).toEqual({ ok: false, error: "FEE_ACC" });
  });
  it("detects network-like treasuries", () => { expect(isNetworkLike("شبكة مدى")).toBe(true); expect(isNetworkLike("الصندوق", "pos")).toBe(true); expect(isNetworkLike("الصندوق")).toBe(false); });
});
