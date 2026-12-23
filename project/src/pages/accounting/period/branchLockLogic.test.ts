import { describe, expect, it } from "vitest";
import { buildBranchRows, checkMessage, friendlyBranchLockError, isBranchPeriodError, validateThrough } from "./branchLockLogic";

describe("إقفال الفترة لكل فرع", () => {
  const today = "2026-12-23";
  it("التحقق: فارغ، صيغة، لم تنتهِ، ليست بعد الإقفال الحالي، سليم", () => {
    expect(validateThrough("", today, null)).toBe("empty");
    expect(validateThrough("23/12/2026", today, null)).toBe("bad_format");
    expect(validateThrough("2026-12-23", today, null)).toBe("not_ended");
    expect(validateThrough("2026-12-31", today, null)).toBe("not_ended");
    expect(validateThrough("2026-10-31", today, "2026-11-30")).toBe("not_after");
    expect(validateThrough("2026-11-30", today, "2026-11-30")).toBe("not_after");
    expect(validateThrough("2026-11-30", today, null)).toBeNull();
    expect(validateThrough("2026-12-22", today, "2026-11-30")).toBeNull();
  });
  it("رسائل عربي/إنجليزي", () => { expect(checkMessage("not_ended", true)).toContain("لم تنتهِ"); expect(checkMessage("empty", false)).toBe("Choose the closing date."); });
  it("صفوف الفروع مرتبة بالاسم، وغير المقفل null، والاسم الفارغ يستبدل برقم", () => {
    const rows = buildBranchRows([{ id: 73, name: "دلة" }, { id: 72, name: "الثقبة" }, { id: 5, name: "" }], new Map([[73, "2026-11-30"]]));
    expect(rows.find((r) => r.id === 73)?.lock).toBe("2026-11-30"); expect(rows.find((r) => r.id === 72)?.lock).toBeNull(); expect(rows.find((r) => r.id === 5)?.name).toBe("#5");
    expect(rows.map((r) => r.name)).toEqual([...rows.map((r) => r.name)].sort((a, b) => a.localeCompare(b, "ar")));
  });
  it("تحويل أخطاء قاعدة البيانات إلى رسائل مفهومة", () => {
    expect(friendlyBranchLockError("Could not find the function public.gl_branch_period_set_lock", true)).toContain("ترقية");
    expect(friendlyBranchLockError("only an administrator can change", false)).toContain("administrator");
    expect(friendlyBranchLockError("draft entries exist in the period (2)", true)).toContain("مسودة");
    expect(friendlyBranchLockError("شيء آخر", true)).toBe("شيء آخر");
    expect(isBranchPeriodError("branch period is closed through 2026-11-30")).toBe(true); expect(isBranchPeriodError("period is closed through 2026-10-31")).toBe(false);
  });
});
