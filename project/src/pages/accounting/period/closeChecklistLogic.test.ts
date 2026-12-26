import { describe, expect, it } from "vitest";
import { buildChecklist, checklistSummary, type CheckInputs } from "./closeChecklistLogic";

const base: CheckInputs = { ym: "2026-11", drafts: 0, unbalanced: 0, pendingApproval: 0, overdueRecurring: [], depreciation: { count: 0, amount: 0 }, prepaidDue: 0, openBankStatements: 0 };
const lv = (i: CheckInputs, id: string) => buildChecklist(i).find((x) => x.id === id)?.level;

describe("close checklist", () => {
  it("everything clean ⇒ ready, all ok", () => {
    const s = checklistSummary(buildChecklist(base));
    expect(s).toEqual({ block: 0, warn: 0, ok: 7, ready: true });
  });
  it("drafts block, others only warn", () => {
    expect(lv({ ...base, drafts: 2 }, "drafts")).toBe("block");
    expect(lv({ ...base, unbalanced: 1 }, "unbalanced")).toBe("warn");
    expect(lv({ ...base, pendingApproval: 3 }, "pending")).toBe("warn");
    expect(lv({ ...base, overdueRecurring: [{ name: "x", next_run: "2026-11-01" }] }, "recurring")).toBe("warn");
    expect(lv({ ...base, depreciation: { count: 2, amount: 100 } }, "depreciation")).toBe("warn");
    expect(lv({ ...base, prepaidDue: 1 }, "prepaid")).toBe("warn");
    expect(lv({ ...base, openBankStatements: 5 }, "bank")).toBe("warn");
  });
  it("unavailable checks (null) are skipped, not shown as ok", () => {
    const ids = buildChecklist({ ...base, pendingApproval: null, overdueRecurring: null, depreciation: null, prepaidDue: null, openBankStatements: null }).map((x) => x.id);
    expect(ids).toEqual(["drafts", "unbalanced"]);
  });
  it("summary counts block/warn/ok and readiness", () => {
    const s = checklistSummary(buildChecklist({ ...base, drafts: 1, openBankStatements: 2 }));
    expect(s.block).toBe(1); expect(s.warn).toBe(1); expect(s.ok).toBe(5); expect(s.ready).toBe(false);
  });
});
