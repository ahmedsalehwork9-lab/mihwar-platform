import { describe, expect, it } from "vitest";
import { correctedEntryIds, orderChecks, runChecks, summarize, type IntegrityData, type IEntry, type ILine } from "./integrityLogic";
import type { GLAccount } from "../../lib/accountingDb";

const A = (id: number, code: string, type: string, is_group = false, parent_id: number | null = null, is_active = true): GLAccount => ({ id, organization_id: 1, code, name: `n${code}`, parent_id, type, is_group, is_active } as unknown as GLAccount);
const E = (id: number, no: number, o: Partial<IEntry> = {}): IEntry => ({ id, entry_no: no, entry_year: 2026, entry_type: "general", status: "posted", date: "2026-12-01", branch_id: null, reversed_of: null, reversed_by: null, ...o });
let lid = 1;
const L = (entry_id: number, account_id: number, debit: number, credit: number, o: Partial<ILine> = {}): ILine => ({ id: lid++, entry_id, account_id, debit, credit, party_id: null, branch_id: null, ...o });
const accounts = [A(1, "1", "asset", true), A(6, "1104", "asset", true, 1), A(482, "110401", "asset", false, 6), A(10, "110204", "asset", false, 1), A(20, "1103", "asset", true, 1), A(21, "110301", "asset", false, 20), A(30, "4101", "revenue"), A(31, "9999", "asset", false, 1, false)];
const base = (o: Partial<IntegrityData> = {}): IntegrityData => ({ accounts, entries: [], lines: [], treasuries: [], parties: [], warehouses: [], branchCount: 1, today: "2026-12-22", ...o });
const get = (cs: ReturnType<typeof runChecks>, id: string) => cs.find((c) => c.id === id)!;

describe("integrity checks", () => {
  it("clean data → no issues", () => {
    const d = base({ entries: [E(1, 1)], lines: [L(1, 482, 10, 0), L(1, 30, 0, 10)] });
    const cs = runChecks(d); expect(cs.every((c) => c.count === 0)).toBe(true); expect(summarize(cs).errors).toBe(0);
  });
  it("unbalanced entry", () => {
    const cs = runChecks(base({ entries: [E(1, 1)], lines: [L(1, 482, 10, 0), L(1, 30, 0, 9)] }));
    expect(get(cs, "unbalanced").count).toBe(1); expect(get(cs, "unbalanced").sample[0].amount).toBe(1);
  });
  it("direct posting on a group account (the 3.00 case)", () => {
    const cs = runChecks(base({ entries: [E(1, 1)], lines: [L(1, 6, 0, 3), L(1, 482, 3, 0)] }));
    const c = get(cs, "group_direct"); expect(c.count).toBe(1); expect(c.amount).toBe(3);
  });
  it("drafts are ignored", () => {
    const cs = runChecks(base({ entries: [E(1, 1, { status: "draft" })], lines: [L(1, 482, 10, 0)] }));
    expect(get(cs, "unbalanced").count).toBe(0);
  });
  it("inactive account with postings", () => {
    const cs = runChecks(base({ entries: [E(1, 1)], lines: [L(1, 31, 5, 0), L(1, 30, 0, 5)] })); expect(get(cs, "inactive_acct").count).toBe(1);
  });
  it("treasury view differs from ledger only when the account is shared", () => {
    const e = [E(1, 1)]; const ls = [L(1, 10, 100, 0, { branch_id: 73 }), L(1, 30, 0, 100)];
    const sole = base({ entries: e, lines: ls, treasuries: [{ id: 11, name: "Anma", branch_id: 77, account_id: 10, opening_balance: 0, is_active: true }] });
    expect(get(runChecks(sole), "treasury_vs_ledger").count).toBe(0);
    const shared = base({ entries: e, lines: ls, treasuries: [{ id: 11, name: "A", branch_id: 77, account_id: 10, opening_balance: 0, is_active: true }, { id: 12, name: "B", branch_id: 78, account_id: 10, opening_balance: 0, is_active: true }] });
    expect(get(runChecks(shared), "treasury_vs_ledger").count).toBe(2);
  });
  it("opening balance on treasury duplicates ledger", () => {
    const d = base({ entries: [E(1, 1, { entry_type: "opening" })], lines: [L(1, 10, 50, 0), L(1, 30, 0, 50)], treasuries: [{ id: 1, name: "T", branch_id: null, account_id: 10, opening_balance: 50, is_active: true }] });
    expect(get(runChecks(d), "treasury_vs_ledger").count).toBe(1);
  });
  it("inactive treasury holding a balance", () => {
    const d = base({ entries: [E(1, 1)], lines: [L(1, 10, 7, 0), L(1, 30, 0, 7)], treasuries: [{ id: 1, name: "SNB", branch_id: null, account_id: 10, opening_balance: 0, is_active: false }] });
    expect(get(runChecks(d), "treasury_inactive").count).toBe(1);
  });
  it("customer line without party / party on another account", () => {
    const d = base({ entries: [E(1, 1)], lines: [L(1, 21, 10, 0), L(1, 30, 0, 10), L(1, 10, 5, 0, { party_id: 9 }), L(1, 30, 0, 5)], parties: [{ id: 9, account_id: 21 }] });
    const cs = runChecks(d); expect(get(cs, "party_missing").count).toBe(1); expect(get(cs, "party_wrong_account").count).toBe(1);
  });
  it("opening entries are not flagged for missing party", () => {
    const d = base({ entries: [E(1, 1, { entry_type: "opening" })], lines: [L(1, 21, 10, 0), L(1, 30, 0, 10)] });
    expect(get(runChecks(d), "party_missing").count).toBe(0);
  });
  it("branch checks: header vs lines, and branch-less entries in multi-branch orgs", () => {
    const d = base({ branchCount: 3, entries: [E(1, 1, { branch_id: 72 }), E(2, 2)], lines: [L(1, 482, 3, 0, { branch_id: 73 }), L(1, 30, 0, 3, { branch_id: 72 }), L(2, 482, 4, 0), L(2, 30, 0, 4)] });
    const cs = runChecks(d); expect(get(cs, "branch_mismatch").count).toBe(1); expect(get(cs, "no_branch").count).toBe(1);
    expect(get(runChecks({ ...d, branchCount: 1 }), "no_branch").count).toBe(0);
  });
  it("duplicate numbers, orphan reversal and future dates", () => {
    const d = base({ entries: [E(1, 5), E(2, 5), E(3, 6, { reversed_by: 99 }), E(4, 7, { date: "2027-01-01" })], lines: [] });
    const cs = runChecks(d); expect(get(cs, "dup_numbers").count).toBe(1); expect(get(cs, "reversal_orphan").count).toBe(1); expect(get(cs, "future_dated").count).toBe(1);
  });
  it("warehouse inventory account must be a leaf", () => {
    const d = base({ warehouses: [{ id: 1, name: "W1", inventory_account_id: 6, is_active: true }, { id: 2, name: "W2", inventory_account_id: null, is_active: true }, { id: 3, name: "W3", inventory_account_id: 482, is_active: true }, { id: 4, name: "W4", inventory_account_id: 6, is_active: false }] });
    expect(get(runChecks(d), "warehouse_account").count).toBe(2);
  });
  it("orderChecks puts failing checks first, errors before warnings", () => {
    const cs = orderChecks(runChecks(base({ entries: [E(1, 1)], lines: [L(1, 31, 5, 0), L(1, 6, 0, 5)] })));
    expect(cs[0].sev).toBe("error"); expect(cs[0].count).toBeGreaterThan(0); expect(cs[cs.length - 1].count).toBe(0);
  });
  it("sample is capped", () => {
    const entries = Array.from({ length: 40 }, (_, i) => E(i + 1, i + 1)); const lines = entries.flatMap((e) => [L(e.id, 482, 5, 0), L(e.id, 30, 0, 4)]);
    const c = get(runChecks(base({ entries, lines })), "unbalanced"); expect(c.count).toBe(40); expect(c.sample.length).toBe(25);
  });
});

describe("entries corrected by a reversal are excluded from quality checks", () => {
  // قيد 1 مصحَّح بالعكسي 2: كلاهما به مشاكل (فرع/طرف/مجموعة) لكنهما يصافران بعضهما
  const pair = (): IntegrityData => base({ branchCount: 3, entries: [E(1, 1, { reversed_by: 2 }), E(2, 2, { reversed_of: 1 }), E(3, 3)],
    lines: [L(1, 6, 3, 0), L(1, 21, 0, 3), L(2, 6, 0, 3), L(2, 21, 3, 0), L(3, 482, 1, 0), L(3, 30, 0, 1, { branch_id: 73 })] });
  it("correctedEntryIds needs both sides posted and present", () => {
    expect([...correctedEntryIds(pair().entries)].sort()).toEqual([1, 2]);
    expect(correctedEntryIds([E(1, 1, { reversed_by: 2 }), E(2, 2, { reversed_of: 1, status: "draft" })]).size).toBe(0);
    expect(correctedEntryIds([E(1, 1, { reversed_by: 99 })]).size).toBe(0);
  });
  it("group-account and party/branch findings of the pair disappear, other entries still checked", () => {
    const cs = runChecks(pair());
    expect(get(cs, "group_direct").count).toBe(0); expect(get(cs, "party_missing").count).toBe(0); expect(get(cs, "no_branch").count).toBe(1); // القيد 3 فقط
  });
  it("unbalanced reversed pair is excluded, an orphan reversal is still reported", () => {
    const d = base({ entries: [E(1, 1, { reversed_by: 2 }), E(2, 2, { reversed_of: 1 }), E(4, 4, { reversed_by: 77 })], lines: [L(1, 482, 5, 0), L(1, 30, 0, 4), L(2, 482, 0, 5), L(2, 30, 4, 0), L(4, 482, 2, 0), L(4, 30, 0, 1)] });
    const cs = runChecks(d); expect(get(cs, "unbalanced").count).toBe(1); expect(get(cs, "unbalanced").sample[0].ref).toContain("0004"); expect(get(cs, "reversal_orphan").count).toBe(1);
  });
  it("ledger balances still include the pair (treasury check unchanged)", () => {
    const d = base({ entries: [E(1, 1, { reversed_by: 2 }), E(2, 2, { reversed_of: 1 })], lines: [L(1, 10, 100, 0), L(1, 30, 0, 100), L(2, 10, 0, 100), L(2, 30, 100, 0)], treasuries: [{ id: 1, name: "T", branch_id: null, account_id: 10, opening_balance: 0, is_active: false }] });
    expect(get(runChecks(d), "treasury_inactive").count).toBe(0); // الصافي صفر
  });
});
