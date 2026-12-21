import { describe, expect, it } from "vitest";
import { branchBalances, buildNames, buildReadme, colWidths, docItems, enrichLines, headerLabel, labelHeader, partyBalances, trialBalance } from "./exportBook";
import { excelDate, flattenRow } from "./exportLogic";

const accounts = [
  { id: 1, code: "1", name: "الأصول", type: "asset", parent_id: null, is_group: true },
  { id: 2, code: "11", name: "الصندوق", type: "asset", parent_id: 1, is_group: false },
  { id: 3, code: "4", name: "إيرادات", type: "revenue", parent_id: null, is_group: false },
  { id: 4, code: "12", name: "عميل أ", type: "asset", parent_id: 1, is_group: false },
];
const entries = [{ id: 10, date: "2025-12-30", status: "posted" }, { id: 11, date: "2026-01-05", status: "posted" }, { id: 12, date: "2026-01-06", status: "draft" }, { id: 13, date: "2026-02-01", status: "posted" }];
const lines = [
  { id: 1, entry_id: 10, account_id: 2, debit: 100, credit: 0, branch_id: 73 }, { id: 2, entry_id: 10, account_id: 3, debit: 0, credit: 100, branch_id: 73 },
  { id: 3, entry_id: 11, account_id: 4, debit: 50, credit: 0, branch_id: null }, { id: 4, entry_id: 11, account_id: 3, debit: 0, credit: 50, branch_id: null },
  { id: 5, entry_id: 12, account_id: 2, debit: 999, credit: 0 }, { id: 6, entry_id: 13, account_id: 2, debit: 20, credit: 0 }, { id: 7, entry_id: 13, account_id: 4, debit: 0, credit: 20 },
];

describe("excelDate", () => {
  it("يحوّل اليوم والطابع الزمني بتوقيت الرياض", () => {
    expect(excelDate("2026-01-01")).toEqual({ t: "n", v: 46023, z: "yyyy-mm-dd" });
    expect(excelDate("2026-01-01T22:00:00Z")?.v).toBeCloseTo(46024 + 1 / 24, 5);
    expect(excelDate("abc")).toBeNull();
  });
  it("flattenRow يحوّل أعمدة التاريخ فقط", () => {
    const r = flattenRow({ date: "2026-01-01", created_at: "2026-01-01T00:00:00Z", name: "2026-01-01", validate: "2026-01-01" });
    expect(typeof r.date).toBe("object"); expect(typeof r.created_at).toBe("object"); expect(r.name).toBe("2026-01-01"); expect(r.validate).toBe("2026-01-01");
  });
});
describe("trialBalance", () => {
  it("الرصيد الأول والحركة والختامي ويتجاهل المسودة ويجمّع الأب ويتوازن", () => {
    const { rows, totals } = trialBalance(accounts, entries, lines, "2026-01-01", "2026-12-31", true);
    const cash = rows.find((r) => r.account_code === "11")!;
    expect(cash.opening_debit).toBe(100); expect(cash.period_debit).toBe(20); expect(cash.closing_debit).toBe(120);
    const parent = rows.find((r) => r.account_code === "1")!;
    expect(parent.closing_debit).toBe(150); expect(parent.level).toBe(0);
    expect(rows.find((r) => r.account_code === "11")!.level).toBe(1);
    expect(totals.balanced).toBe(true); expect(totals.entries).toBe(3); expect(totals.periodDebit).toBe(70); expect(totals.periodCredit).toBe(70);
  });
  it("بلا بداية: كل شيء حركة، ويحدّ بتاريخ النهاية", () => {
    const { totals } = trialBalance(accounts, entries, lines, null, "2026-01-31", false);
    expect(totals.openingNet).toBe(0); expect(totals.periodDebit).toBe(150); expect(totals.periodCredit).toBe(150);
  });
  it("يكتشف عدم التوازن", () => {
    const bad = [...lines, { id: 9, entry_id: 11, account_id: 2, debit: 5, credit: 0 }];
    expect(trialBalance(accounts, entries, bad, null, "2026-12-31", true).totals.balanced).toBe(false);
  });
});
describe("balances", () => {
  const n = buildNames(accounts, [{ id: 5, name: "عميل أ" }], [{ id: 73, shop_name: "دلة" }]);
  it("أرصدة الفروع مع (بدون فرع)", () => {
    const r = branchBalances(accounts, entries, lines, "2026-12-31", n, "(بدون فرع)", true);
    expect(r.some((x) => x.branch_name === "دلة" && x.account_code === "11" && x.balance === 100)).toBe(true);
    expect(r.some((x) => x.branch_name === "(بدون فرع)")).toBe(true);
  });
  it("أرصدة الأطراف: عميل مدين، مورد بالعكس", () => {
    const parties = [{ id: 5, name: "عميل أ", type: "customer", account_id: 4 }, { id: 6, name: "مورد", type: "supplier", account_id: 4 }, { id: 7, name: "بلا حساب", type: "customer", account_id: null }];
    const r = partyBalances(parties, accounts, entries, lines, "2026-12-31", true);
    expect(r).toHaveLength(2); expect(r.find((x) => x.party_id === 5)!.balance).toBe(30); expect(r.find((x) => x.party_id === 6)!.balance).toBe(-30);
  });
  it("enrichLines يضيف الأسماء بعد المعرّف", () => {
    const [x] = enrichLines([{ id: 1, account_id: 2, branch_id: 73, party_id: 5, debit: 1 }], n, "—");
    expect(Object.keys(x).slice(0, 5)).toEqual(["id", "account_code", "account_name", "party_name", "branch_name"]); expect(x.branch_name).toBe("دلة");
  });
});
describe("docItems/ترويسات/تعريف", () => {
  it("سطر لكل بند", () => {
    const n = buildNames([], [], [{ id: 73, shop_name: "دلة" }]);
    const r = docItems([{ label: "فاتورة", noKey: "invoice_no", yearKey: "invoice_year", partyKey: "customer_name", rows: [{ invoice_no: 5, invoice_year: 2026, date: "2026-01-01", branch_id: 73, customer_name: "ع", items: [{ description: "أ", qty: 2, unit_price: 10, line_total: 20 }, { description: "ب", qty: 1 }] }] }], n, "—");
    expect(r).toHaveLength(2); expect(r[0].doc_no).toBe("5/2026"); expect(r[1].line_no).toBe(2); expect(r[0].branch_name).toBe("دلة");
  });
  it("ترويسات عربية وعرض أعمدة", () => {
    expect(headerLabel("debit", true)).toBe("مدين"); expect(headerLabel("zzz", true)).toBe("zzz"); expect(labelHeader([["debit"], [1]], false)[0][0]).toBe("debit");
    expect(colWidths([["a", "bbbbbbbbbbbb"], [1, 2]])[1]).toBe(14);
  });
  it("README يحوي الفحوص", () => {
    const r = buildReadme({ ar: false, orgName: "X", generatedAt: "t", from: null, to: "2026-12-31", sheets: [{ name: "s", rows: 3 }], checks: [{ label: "bal", value: "Yes" }], notes: ["n"] });
    expect(r.flat().includes("bal")).toBe(true); expect(r.flat().includes("n")).toBe(true);
  });
});
