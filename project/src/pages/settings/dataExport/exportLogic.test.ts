import { describe, expect, it } from "vitest";
import { canExportData, exportFileName, flattenRow, safeText, sheetName, toAoa, toCell } from "./exportLogic";

describe("exportLogic", () => {
  it("toCell stringifies objects and truncates long text", () => {
    expect(toCell({ a: 1 })).toBe('{"a":1}'); expect(toCell(null)).toBeNull(); expect(toCell(5)).toBe(5);
    const long = toCell("x".repeat(40000)) as string; expect(long.length).toBeLessThan(32767); expect(long.endsWith("[truncated]")).toBe(true);
  });
  it("safeText neutralises formula injection but leaves numbers and normal text", () => {
    expect(safeText("=SUM(A1)")).toBe("'=SUM(A1)"); expect(safeText("@x")).toBe("'@x"); expect(safeText("-5 desc")).toBe("'-5 desc");
    expect(safeText("حساب")).toBe("حساب"); expect(safeText(-5)).toBe(-5);
  });
  it("flattenRow skips keys and protects text", () => {
    expect(flattenRow({ id: 1, name: "=cmd", lines: [1], x: undefined }, ["lines"])).toEqual({ id: 1, name: "'=cmd", x: null });
  });
  it("toAoa unions keys", () => {
    expect(toAoa([{ a: 1 }, { b: 2, a: 3 }])).toEqual([["a", "b"], [1, null], [3, 2]]);
    expect(toAoa([])).toEqual([[]]);
  });
  it("sheetName / file name are safe", () => {
    expect(sheetName("a/b:c?")).toBe("a_b_c_"); expect(sheetName("x".repeat(50)).length).toBe(31);
    expect(exportFileName("مؤسسة سماء/السابعة", "2026-12-15")).toBe("مؤسسة_سماء_السابعة-backup-2026-12-15.xlsx");
    expect(exportFileName("///", "d")).toBe("export-backup-d.xlsx");
  });
});

describe("canExportData", () => {
  it("مدير المنصة يصدّر دائمًا", () => expect(canExportData(true, null, "u1")).toBe(true));
  it("مالك المنشأة يصدّر", () => expect(canExportData(false, "u1", "u1")).toBe(true));
  it("غير المالك لا يصدّر ولو كان متعدد الفروع", () => expect(canExportData(false, "u2", "u1")).toBe(false));
  it("بيانات ناقصة = رفض", () => { expect(canExportData(false, null, "u1")).toBe(false); expect(canExportData(false, "u1", undefined)).toBe(false); });
});
