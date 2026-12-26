import { describe, expect, it } from "vitest";
import { recurringAlerts, type RecurringDue } from "./alertsLogic";

const today = "2026-12-26";
const r = (o: Partial<RecurringDue>): RecurringDue => ({ id: 1, name: "إيجار", next_run: "2026-12-16", end_date: null, is_active: true, branch_id: null, ...o });
describe("recurringAlerts", () => {
  it("overdue → warning with days; ≥30 days → critical", () => {
    const a = recurringAlerts([r({})], today); expect(a).toHaveLength(1);
    expect(a[0]).toMatchObject({ cat: "recurring", kind: "rec_overdue", prio: "warning", days: 10, id: "rec:1", go: { page: "accounting", section: "journal" } });
    expect(recurringAlerts([r({ next_run: "2026-11-26" })], today)[0].prio).toBe("critical");
    expect(recurringAlerts([r({ next_run: "2026-11-27" })], today)[0].prio).toBe("warning");
  });
  it("due within 7 days → info; later → nothing", () => {
    expect(recurringAlerts([r({ next_run: "2026-12-26" })], today)[0]).toMatchObject({ kind: "rec_soon", prio: "info", days: 0 });
    expect(recurringAlerts([r({ next_run: "2027-01-02" })], today)[0]).toMatchObject({ kind: "rec_soon", days: 7 });
    expect(recurringAlerts([r({ next_run: "2027-01-03" })], today)).toHaveLength(0);
  });
  it("ignores inactive and finished (end_date before next run)", () => {
    expect(recurringAlerts([r({ is_active: false })], today)).toHaveLength(0);
    expect(recurringAlerts([r({ end_date: "2026-12-01" })], today)).toHaveLength(0);
    expect(recurringAlerts([r({ end_date: "2026-12-16" })], today)).toHaveLength(1);
  });
});
