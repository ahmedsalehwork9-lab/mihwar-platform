import { describe, expect, it } from "vitest";
import { completeTask, filterTasks, isOverdue, nextDue, sortTasks, taskCounts, type OfficeTask } from "./tasksLogic";
const T = new Date(2026, 11, 15);
const mk = (o: Partial<OfficeTask>): OfficeTask => ({ id: 1, organization_id: 1, title: "t", notes: null, due_on: null, priority: "normal", status: "open", recurrence: "none", party_id: null, ...o });
describe("nextDue", () => {
  it("steps", () => { expect(nextDue("2026-12-31", "daily")).toBe("2027-01-01"); expect(nextDue("2026-12-28", "weekly")).toBe("2027-01-04"); expect(nextDue("2026-12-15", "monthly")).toBe("2027-01-15"); expect(nextDue("2026-12-15", "yearly")).toBe("2027-12-15"); });
  it("clamps month end", () => { expect(nextDue("2027-01-31", "monthly")).toBe("2027-02-28"); expect(nextDue("2028-02-29", "yearly")).toBe("2029-02-28"); });
  it("none/invalid", () => { expect(nextDue("2026-12-15", "none")).toBeNull(); expect(nextDue(null, "daily")).toBeNull(); expect(nextDue("x", "daily")).toBeNull(); });
});
describe("completeTask", () => {
  it("closes non recurring", () => { expect(completeTask(mk({ due_on: "2026-12-10" }), T).status).toBe("done"); });
  it("recurring stays open and lands after today", () => { expect(completeTask(mk({ due_on: "2026-12-01", recurrence: "weekly" }), T)).toEqual({ status: "open", due_on: "2026-12-22" }); expect(completeTask(mk({ due_on: "2026-12-15", recurrence: "daily" }), T).due_on).toBe("2026-12-16"); });
});
describe("views", () => {
  const L = [mk({ id: 1, due_on: "2026-12-10" }), mk({ id: 2, due_on: "2026-12-15", priority: "high" }), mk({ id: 3, due_on: "2026-12-20" }), mk({ id: 4, status: "done", due_on: "2026-12-01" }), mk({ id: 5 })];
  it("counts", () => { expect(taskCounts(L, T)).toEqual({ open: 4, today: 1, overdue: 1, done: 1 }); });
  it("filters", () => { expect(filterTasks(L, "overdue", T).map((x) => x.id)).toEqual([1]); expect(filterTasks(L, "today", T).map((x) => x.id)).toEqual([2]); expect(filterTasks(L, "done", T).map((x) => x.id)).toEqual([4]); expect(filterTasks(L, "open", T).map((x) => x.id)).toEqual([1, 2, 3, 5]); });
  it("sort: date then priority; undated last; done never overdue", () => { expect(sortTasks([mk({ id: 1, due_on: "2026-12-20" }), mk({ id: 2, due_on: "2026-12-20", priority: "high" }), mk({ id: 3 })], T).map((x) => x.id)).toEqual([2, 1, 3]); expect(isOverdue(mk({ status: "done", due_on: "2026-01-01" }), T)).toBe(false); });
});
