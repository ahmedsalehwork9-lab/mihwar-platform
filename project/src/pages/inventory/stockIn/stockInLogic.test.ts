import { describe, expect, it } from "vitest";
import { IN_ERROR_TXT, buildStockInPayload, inLabel, inTotals, matchStockIn, mergeInLines, newAvgCost, parseCost, parseWhole, reasonText, suggestCredit, totalValue, validateStockIn, type InRow } from "./stockInLogic";

const item = (id: number, qty = 10, cost = 10) => ({ id, code: `C${id}`, name: `صنف ${id}`, qty, cost });
const base = { branch: 72, reason: "found" as const, account: 5, date: "2026-12-28", lines: [{ item: item(1), qty: 2, unitCost: 10 }] };
const row = (o: Partial<InRow> = {}): InRow => ({ id: 1, no: 7, year: 2026, branchId: 72, branchName: "الثقبة", date: "2026-12-28", reason: "gift", source: "المورد س", creditAccountId: 5, notes: "", status: "posted", total: 100, createdAt: "", cancelReason: "", ...o });

describe("سند إدخال المخزون", () => {
  it("يقبل سندًا سليمًا ويرفض النواقص", () => {
    expect(validateStockIn(base)).toBeNull();
    expect(validateStockIn({ ...base, branch: null })).toBe("no-branch"); expect(validateStockIn({ ...base, reason: "" })).toBe("no-reason"); expect(validateStockIn({ ...base, account: null })).toBe("no-account");
    expect(validateStockIn({ ...base, date: "" })).toBe("no-date"); expect(validateStockIn({ ...base, lines: [] })).toBe("no-lines");
    expect(IN_ERROR_TXT["bad-qty"].ar).toContain("صحيح");
  });
  it("الكمية عدد صحيح موجب والتكلفة غير سالبة", () => {
    expect(validateStockIn({ ...base, lines: [{ item: item(1), qty: 1.5, unitCost: 1 }] })).toBe("bad-qty"); expect(validateStockIn({ ...base, lines: [{ item: item(1), qty: 0, unitCost: 1 }] })).toBe("bad-qty");
    expect(validateStockIn({ ...base, lines: [{ item: item(1), qty: 1, unitCost: -1 }] })).toBe("bad-cost"); expect(validateStockIn({ ...base, lines: [{ item: item(1), qty: 1, unitCost: 0 }] })).toBeNull();
  });
  it("قراءة الكمية والتكلفة بالأرقام الهندية", () => {
    expect(parseWhole("٥")).toBe(5); expect(parseWhole("2.5")).toBeNull(); expect(parseWhole("0")).toBeNull(); expect(parseWhole("")).toBeNull();
    expect(parseCost("١٢٫٥")).toBe(12.5); expect(parseCost("0")).toBe(0); expect(parseCost("-1")).toBeNull(); expect(parseCost("abc")).toBeNull(); expect(parseCost("1.23456")).toBe(1.2346);
  });
  it("متوسط التكلفة كما في الخادم", () => {
    expect(newAvgCost(10, 10, 10, 20)).toBe(15); expect(newAvgCost(5, 0, 5, 10)).toBe(5); expect(newAvgCost(0, 8, 4, 12)).toBe(12); expect(newAvgCost(-3, 8, 5, 12)).toBe(12);
    expect(newAvgCost(10, 10, 10, 0)).toBe(5); expect(newAvgCost(3, 10, 1, 10)).toBe(10);
  });
  it("الإجمالي ودمج الأسطر", () => {
    expect(totalValue([{ item: item(1), qty: 3, unitCost: 2.5 }, { item: item(2), qty: 1, unitCost: 0.335 }])).toBe(7.84);
    const m = mergeInLines([{ item: item(1), qty: 1, unitCost: 5 }, { item: item(1), qty: 2, unitCost: 5 }, { item: item(1), qty: 4, unitCost: 6 }]);
    expect(m.map((l) => [l.qty, l.unitCost])).toEqual([[3, 5], [4, 6]]);
  });
  it("حمولة الإنشاء", () => {
    const p = buildStockInPayload({ ...base, branch: 72, reason: "found", account: 5 }, " جرد ", " ملاحظة ", "k");
    expect(p).toMatchObject({ branch_id: 72, reason: "found", credit_account_id: 5, source: "جرد", notes: "ملاحظة", idempotency_key: "k", items: [{ product_id: 1, qty: 2, unit_cost: 10 }] });
  });
  it("التسمية والبحث والمجاميع واقتراح الحساب", () => {
    expect(inLabel(7, 2026)).toBe("IN-2026-0007"); expect(reasonText("gift", "ar")).toContain("هدية");
    expect(matchStockIn(row(), "IN-2026-0007")).toBe(true); expect(matchStockIn(row(), "المورد")).toBe(true); expect(matchStockIn(row(), "xyz")).toBe(false);
    expect(inTotals([row(), row({ status: "cancelled", total: 50 })])).toEqual({ count: 2, cancelled: 1, value: 100 });
    expect(suggestCredit("found", [{ id: 1, name: "إيراد" }, { id: 2, name: "فروق جرد المخزون" }])).toBe(2); expect(suggestCredit("other", [{ id: 1, name: "فروق جرد" }])).toBeNull(); expect(suggestCredit("found", [{ id: 1, name: "x" }])).toBeNull();
  });
});
