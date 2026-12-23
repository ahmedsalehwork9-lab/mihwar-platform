import { describe, it, expect, beforeEach } from "vitest";
import { canGoBack, currentEntry, depthFromState, entryOf, initStack, moveTo, pushEntry } from "./navHistory";
import { __resetNavGuards, registerBackHandler, registerLeaveGuard, runBackHandlers, runLeaveGuards } from "./navGuards";

describe("navHistory", () => {
  it("القسم يُهمل خارج الحسابات", () => {
    expect(entryOf("sales-invoice", "treasury")).toEqual({ page: "sales-invoice", section: null });
    expect(entryOf("accounting", "treasury")).toEqual({ page: "accounting", section: "treasury" });
  });
  it("دفع/تكرار/رجوع/أمام/قطع الأمام", () => {
    let s = initStack(entryOf("dashboard", null)); expect(canGoBack(s)).toBe(false);
    s = pushEntry(s, entryOf("sales", null)); s = pushEntry(s, entryOf("sales", null)); expect(s.depth).toBe(1);
    s = pushEntry(s, entryOf("accounting", "treasury")); expect(s.depth).toBe(2);
    const b = moveTo(s, 1)!; expect(b.entry.page).toBe("sales"); s = b.stack; expect(canGoBack(s)).toBe(true);
    const f = moveTo(s, 2)!; expect(f.entry.section).toBe("treasury"); s = f.stack;
    s = moveTo(s, 0)!.stack; s = pushEntry(s, entryOf("inventory", null));
    expect(s.entries.map((e) => e.page)).toEqual(["dashboard", "inventory"]); expect(currentEntry(s).page).toBe("inventory");
  });
  it("moveTo يرفض الخارج والحالي", () => {
    const s = pushEntry(initStack(entryOf("a", null)), entryOf("b", null));
    expect(moveTo(s, 1)).toBeNull(); expect(moveTo(s, 5)).toBeNull(); expect(moveTo(s, -1)).toBeNull(); expect(moveTo(s, 0.5)).toBeNull();
  });
  it("depthFromState", () => {
    expect(depthFromState({ mw: 3 })).toBe(3); expect(depthFromState(null)).toBeNull(); expect(depthFromState({ mw: "1" })).toBeNull(); expect(depthFromState({ mw: -1 })).toBeNull();
  });
});

describe("navGuards", () => {
  beforeEach(() => __resetNavGuards());
  it("نافذة مفتوحة تُغلق أولًا (الأحدث أولًا)", () => {
    const log: string[] = [];
    registerBackHandler(() => { log.push("a"); return true; }); const off = registerBackHandler(() => { log.push("b"); return true; });
    expect(runBackHandlers()).toBe(true); expect(log).toEqual(["b"]); off(); expect(runBackHandlers()).toBe(true); expect(log).toEqual(["b", "a"]);
    __resetNavGuards(); expect(runBackHandlers()).toBe(false);
  });
  it("حرّاس المغادرة: كلهم يسمحون، والفشل يمنع، والخطأ لا يحبس", async () => {
    expect(await runLeaveGuards()).toBe(true);
    registerLeaveGuard(async () => true); expect(await runLeaveGuards()).toBe(true);
    const off = registerLeaveGuard(() => false); expect(await runLeaveGuards()).toBe(false); off();
    registerLeaveGuard(() => { throw new Error("x"); }); expect(await runLeaveGuards()).toBe(true);
  });
});
