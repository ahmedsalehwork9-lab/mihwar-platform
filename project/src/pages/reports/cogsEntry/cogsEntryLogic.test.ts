import { describe, expect, it } from "vitest";
import { cogsLines, cogsRef, costFromInvoices, costFromRatio, pickRoleAccount } from "./cogsEntryLogic";

describe("cogsEntryLogic", () => {
  it("pickRoleAccount: ربط الفرع يغلب ربط المؤسسة", () => {
    const rows = [{ role: "cogs", account_id: 51, branch_id: null }, { role: "cogs", account_id: 52, branch_id: 2 }, { role: "inventory", account_id: 11, branch_id: null }];
    expect(pickRoleAccount(rows, "cogs", 2)).toBe(52); expect(pickRoleAccount(rows, "cogs", 1)).toBe(51); expect(pickRoleAccount(rows, "inventory", 2)).toBe(11); expect(pickRoleAccount([], "cogs", 1)).toBeNull();
  });
  it("costFromInvoices: كمية × تكلفة، تتجاهل الملغاة والمسودة، وتحصي الناقص", () => {
    const costs = new Map([[1, 10], [2, 4.5]]);
    const r = costFromInvoices([
      { status: "posted", branch_id: 1, items: [{ product_id: 1, qty: 3 }, { product_id: 2, qty: 2 }, { product_id: 99, qty: 1 }, { description: "بلا صنف", qty: 1 }] },
      { status: "cancelled", branch_id: 1, items: [{ product_id: 1, qty: 100 }] }, { status: "draft", branch_id: 1, items: [{ product_id: 1, qty: 100 }] },
      { status: "posted", branch_id: 2, items: [{ product_id: 1, qty: 1 }] },
    ], costs);
    expect(r.byBranch.get(1)).toBe(39); expect(r.byBranch.get(2)).toBe(10); expect(r.missing).toBe(2); expect(r.lines).toBe(5);
  });
  it("costFromRatio: نسبة من صافي مبيعات كل فرع وغير الموزّع منفصل", () => {
    const r = costFromRatio([{ branch_id: 1, subtotal: 1000 }, { branch_id: 1, subtotal: 500 }, { branch_id: 2, subtotal: 200 }, { branch_id: null, subtotal: 80 }], 70);
    expect(r.byBranch.get(1)).toBe(1050); expect(r.byBranch.get(2)).toBe(140); expect(r.unassigned).toBe(80);
    expect(costFromRatio([{ branch_id: 1, subtotal: 100 }], 250).byBranch.get(1)).toBe(100);
  });
  it("cogsLines متوازنة ومرجع منع التكرار ثابت", () => {
    const l = cogsLines(123.456, 51, 11, 1, "x"); expect(l[0].debit).toBe(123.46); expect(l[1].credit).toBe(123.46); expect(l[0].account_id).toBe(51); expect(l[1].account_id).toBe(11);
    expect(cogsRef(1, "2026-12-01", "2026-12-09")).toBe("COGS:1:2026-12-01:2026-12-09");
  });
});
