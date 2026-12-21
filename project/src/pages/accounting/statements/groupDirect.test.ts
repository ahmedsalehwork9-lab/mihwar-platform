import { describe, expect, it } from "vitest";
import { buildBalance, buildIncome, buildTreeRows, countsAsLine } from "./statementsLogic";
import type { GLAccount } from "../../lib/accountingDb";

const acc = (id: number, code: string, type: string, is_group: boolean, parent_id: number | null): GLAccount =>
  ({ id, organization_id: 1, code, name: code, name_en: null, parent_id, type, is_group, is_active: true, created_at: "", branch_id: null }) as unknown as GLAccount;
const accounts = [
  acc(1, "1", "asset", true, null), acc(6, "1104", "asset", true, 1), acc(482, "110401", "asset", false, 6),
  acc(10, "2101", "liability", false, null), acc(11, "3101", "equity", false, null), acc(12, "4101", "revenue", false, null),
];

describe("direct balance on a group account", () => {
  it("countsAsLine: leaf always, group only with a balance", () => {
    expect(countsAsLine(accounts[1], 0)).toBe(false);
    expect(countsAsLine(accounts[1], -3)).toBe(true);
    expect(countsAsLine(accounts[2], 0)).toBe(true);
  });
  it("balance sheet stays balanced when a group carries a direct balance", () => {
    const m = new Map<number, number>([[482, 100], [6, -3], [10, 50], [11, 20], [12, 27]]);
    const b = buildBalance(accounts, m);
    expect(b.totAssets).toBe(97); expect(b.diff).toBe(0); expect(b.balanced).toBe(true);
  });
  it("income statement counts a group revenue balance", () => {
    const rev = [acc(20, "41", "revenue", true, null), acc(21, "4101", "revenue", false, 20)];
    const i = buildIncome(rev, new Map([[20, 5], [21, 10]]), null);
    expect(i.revenue.total).toBe(15);
  });
  it("tree total includes the group's direct balance", () => {
    const t = buildTreeRows(accounts, (id) => ({ 482: 100, 6: -3 } as Record<number, number>)[id] || 0, null, { pred: (a) => a.type === "asset", minDepth: 1, collapsed: new Set(), level: null, showZero: false });
    expect(t.total).toBe(97);
    expect(t.rows.find((r) => r.account.id === 6)?.value).toBe(97);
  });
});
