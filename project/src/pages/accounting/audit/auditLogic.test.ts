import { describe, expect, it } from "vitest";
import { actionLabel, actionTone, amountOf, dayEndRiyadh, dayStartRiyadh, diffUpdate, fmtRiyadh, jvRef, lockOf, reversalIdOf, summaryOf, totalDebit, type AuditRow } from "./auditLogic";

const L = (account_id: number, debit: number, credit: number, extra: Record<string, unknown> = {}) => ({ account_id, debit, credit, branch_id: 73, party_id: null, note: null, ...extra });
const row = (o: Partial<AuditRow>): AuditRow => ({ id: 1, entry_id: 5, action: "update", actor: "u1", at: "2026-12-20T10:00:00Z", before_data: null, after_data: null, reason: null, ...o });

describe("diffUpdate", () => {
  const before = { header: { date: "2026-12-10", description: "A", branch_id: 73, entry_type: "general" }, lines: [L(1, 100, 0), L(2, 0, 100)] };
  it("detects header changes and ignores unchanged / null-vs-empty", () => {
    const after = { header: { date: "2026-12-11", description: "A", branch_id: 73, entry_type: "general", notes: "" }, lines: [L(1, 100, 0), L(2, 0, 100)] };
    const d = diffUpdate(before, after); expect(d.header).toEqual([{ field: "date", before: "2026-12-10", after: "2026-12-11" }]); expect(d.added).toEqual([]); expect(d.removed).toEqual([]);
  });
  it("detects an amount change as one removed + one added pair", () => {
    const after = { header: before.header, lines: [L(1, 120, 0), L(2, 0, 100)] };
    const d = diffUpdate(before, after); expect(d.removed).toHaveLength(1); expect(d.added).toHaveLength(1); expect(d.debitBefore).toBe(100); expect(d.debitAfter).toBe(120);
  });
  it("handles duplicate identical lines as multiset", () => {
    const b = { header: {}, lines: [L(1, 5, 0), L(1, 5, 0), L(2, 0, 10)] }; const a = { header: {}, lines: [L(1, 5, 0), L(2, 0, 5)] };
    const d = diffUpdate(b, a); expect(d.removed).toHaveLength(2); expect(d.added).toHaveLength(1);
  });
  it("tolerates missing data", () => { expect(diffUpdate(null, undefined)).toEqual({ header: [], removed: [], added: [], debitBefore: 0, debitAfter: 0 }); });
});

describe("summaries", () => {
  it("period rows expose the lock dates", () => {
    const r = row({ action: "period_close", entry_id: null, before_data: { lock_through: null }, after_data: { lock_through: "2026-11-30" } });
    expect(lockOf(r)).toEqual({ before: null, after: "2026-11-30" }); expect(summaryOf(r, false, () => "")).toBe("— → 2026-11-30");
  });
  it("reverse rows point to the reversal entry", () => {
    const r = row({ action: "reverse", after_data: { reversal_entry: 589 } }); expect(reversalIdOf(r)).toBe(589);
    expect(summaryOf(r, true, (id) => (id === 589 ? "JV-2026-0400" : ""))).toContain("JV-2026-0400"); expect(reversalIdOf(row({ action: "post" }))).toBeNull();
  });
  it("create shows line count and total; update lists changed parts", () => {
    expect(summaryOf(row({ action: "create", after_data: { header: {}, lines: [L(1, 40, 0), L(2, 0, 40)] } }), false, () => "")).toBe("2 lines · 40");
    const u = row({ action: "update", before_data: { header: { date: "a" }, lines: [L(1, 10, 0)] }, after_data: { header: { date: "b" }, lines: [L(1, 12, 0)] } });
    const s = summaryOf(u, false, () => ""); expect(s).toContain("date"); expect(s).toContain("10 → 12");
  });
  it("amountOf prefers after then before", () => {
    expect(amountOf(row({ after_data: { lines: [L(1, 7, 0)] } }))).toBe(7); expect(amountOf(row({ action: "delete_draft", before_data: { lines: [L(1, 9, 0)] } }))).toBe(9); expect(amountOf(row({}))).toBeNull();
    expect(totalDebit({ lines: [L(1, 1.005, 0), L(2, 2, 0)] })).toBeCloseTo(3.01, 2);
  });
});

describe("labels, tones and Riyadh time", () => {
  it("labels in both languages and unknown actions pass through", () => { expect(actionLabel("reverse", true)).toBe("عكس"); expect(actionLabel("reverse", false)).toBe("Reversed"); expect(actionLabel("zzz", true)).toBe("zzz"); });
  it("tones", () => { expect(actionTone("reverse")).toBe("bad"); expect(actionTone("update")).toBe("warn"); expect(actionTone("post")).toBe("good"); expect(actionTone("create")).toBe("info"); });
  it("Riyadh day bounds and formatting", () => {
    expect(dayStartRiyadh("2026-12-20")).toBe("2026-12-20T00:00:00+03:00"); expect(dayEndRiyadh("2026-12-20")).toBe("2026-12-20T23:59:59.999+03:00");
    expect(fmtRiyadh("2026-12-20T21:30:00Z")).toBe("2026-12-21 00:30");
  });
  it("jv reference", () => { expect(jvRef({ entry_no: 7, entry_year: 2026 })).toBe("JV-2026-0007"); expect(jvRef(undefined)).toBe(""); });
});
