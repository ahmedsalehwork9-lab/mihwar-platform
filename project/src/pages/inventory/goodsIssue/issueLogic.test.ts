import { describe, expect, it } from "vitest";
import { ISSUE_ERROR_TXT, buildIssuePayload, issueLabel, issueTotals, matchIssue, reasonText, suggestAccount, validateIssue, type IssueRow } from "./issueLogic";

const item = (id: number, qty: number, cost = 10) => ({ id, code: `C${id}`, name: `صنف ${id}`, qty, cost });
const base = { branch: 72, reason: "maintenance" as const, account: 5, date: "2026-12-28", lines: [{ item: item(1, 10), qty: 2 }] };
const row = (o: Partial<IssueRow> = {}): IssueRow => ({ id: 1, no: 7, year: 2026, branchId: 72, branchName: "الثقبة", date: "2026-12-28", reason: "damaged", recipient: "خالد", debitAccountId: 5, notes: "", status: "posted", total: 100, createdAt: "", cancelReason: "", ...o });

describe("validateIssue", () => {
  it("يقبل سندًا سليمًا", () => expect(validateIssue(base)).toBeNull());
  it("يرفض بلا فرع/سبب/حساب/تاريخ/سطور", () => {
    expect(validateIssue({ ...base, branch: null })).toBe("no-branch");
    expect(validateIssue({ ...base, reason: "" })).toBe("no-reason");
    expect(validateIssue({ ...base, account: null })).toBe("no-account");
    expect(validateIssue({ ...base, date: "" })).toBe("no-date");
    expect(validateIssue({ ...base, lines: [] })).toBe("no-lines");
  });
  it("يرفض كمية صفرية أو فوق الرصيد", () => {
    expect(validateIssue({ ...base, lines: [{ item: item(1, 10), qty: 0 }] })).toBe("bad-qty");
    expect(validateIssue({ ...base, lines: [{ item: item(1, 3), qty: 4 }] })).toBe("over-stock");
  });
  it("لكل خطأ نص عربي وإنجليزي", () => { for (const k of Object.keys(ISSUE_ERROR_TXT) as (keyof typeof ISSUE_ERROR_TXT)[]) { expect(ISSUE_ERROR_TXT[k].ar).toBeTruthy(); expect(ISSUE_ERROR_TXT[k].en).toBeTruthy(); } });
});

describe("buildIssuePayload", () => {
  it("يدمج السطور المكررة ويقصّ النصوص ويحمل مفتاح التكرار", () => {
    const p = buildIssuePayload({ ...base, branch: 72, reason: "sample", account: 9, lines: [{ item: item(1, 10), qty: 2 }, { item: item(1, 10), qty: 1.5 }, { item: item(2, 5), qty: 1 }] }, "  أحمد ", "  ", "k1");
    expect(p).toEqual({ branch_id: 72, date: "2026-12-28", reason: "sample", recipient: "أحمد", debit_account_id: 9, notes: null, idempotency_key: "k1", items: [{ product_id: 1, qty: 3.5 }, { product_id: 2, qty: 1 }] });
  });
});

describe("labels / search / totals", () => {
  it("رقم السند", () => expect(issueLabel(7, 2026)).toBe("GI-2026-0007"));
  it("نص السبب بالعربية والإنجليزية", () => { expect(reasonText("damaged", "ar")).toBe("تالف / منتهي"); expect(reasonText("sample", "en")).toBe("Samples / promotion"); });
  it("البحث الذكي بالرقم والمستلم والسبب والفرع", () => {
    const r = row();
    expect(matchIssue(r, "GI-2026-0007")).toBe(true);
    expect(matchIssue(r, "خالد")).toBe(true);
    expect(matchIssue(r, "تالف")).toBe(true);
    expect(matchIssue(r, "الثقبة")).toBe(true);
    expect(matchIssue(r, "دلة")).toBe(false);
  });
  it("المجاميع لا تحسب الملغي", () => expect(issueTotals([row({ total: 100 }), row({ id: 2, total: 50, status: "cancelled" })])).toEqual({ count: 2, cancelled: 1, value: 100 }));
});

describe("suggestAccount", () => {
  const accs = [{ id: 1, name: "مصروف صيانة وورشة" }, { id: 2, name: "بضاعة تالفة" }, { id: 3, name: "إيجار" }, { id: 4, name: "مصروف عينات ودعاية" }];
  it("يقترح بمطابقة الاسم", () => { expect(suggestAccount("maintenance", accs)).toBe(1); expect(suggestAccount("damaged", accs)).toBe(2); expect(suggestAccount("sample", accs)).toBe(4); });
  it("لا اقتراح لسبب «أخرى» أو بلا تطابق", () => { expect(suggestAccount("other", accs)).toBeNull(); expect(suggestAccount("internal", accs)).toBeNull(); expect(suggestAccount("", accs)).toBeNull(); });
});
