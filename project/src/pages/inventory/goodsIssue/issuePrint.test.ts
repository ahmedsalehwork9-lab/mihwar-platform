import { describe, expect, it } from "vitest";
import { buildIssueHTML } from "./issuePrint";
import type { IssueRow } from "./issueLogic";

const row: IssueRow = { id: 1, no: 7, year: 2026, branchId: 72, branchName: "الثقبة", date: "2026-12-28", reason: "damaged", recipient: "خالد", debitAccountId: 5, notes: "كسر أثناء النقل", status: "posted", total: 20, createdAt: "", cancelReason: "" };
const org = { name: "محور", legal_name: null, tax_number: null, country: "SA" } as unknown as Parameters<typeof buildIssueHTML>[2];
const items = [{ id: 1, code: "BR-1", name: "فحمات", qty: 2, cost: 10 }];

describe("buildIssueHTML", () => {
  const html = buildIssueHTML(row, items, org, "SAR", "ar", "510101 تالف");
  it("shows number, branch, reason, account, recipient and item", () => {
    for (const s of ["GI-2026-0007", "الثقبة", "تالف / منتهي", "510101 تالف", "خالد", "فحمات"]) expect(html).toContain(s);
  });
  it("has the voucher title and notes", () => { expect(html).toContain("سند إخراج بضاعة"); expect(html).toContain("كسر أثناء النقل"); });
  it("uses cost labels, not selling price", () => { expect(html).toContain("التكلفة"); expect(html).toContain("إجمالي القيمة بالتكلفة"); expect(html).not.toContain("سعر البيع"); });
  it("english title and cancelled note", () => {
    const h = buildIssueHTML({ ...row, status: "cancelled", cancelReason: "خطأ إدخال" }, items, org, "SAR", "en", "x");
    expect(h).toContain("Goods Issue Voucher"); expect(h).toContain("خطأ إدخال");
  });
});
