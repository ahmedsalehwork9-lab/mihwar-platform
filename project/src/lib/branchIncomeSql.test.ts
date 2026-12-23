import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const apply = readFileSync(resolve(__dirname, "../../sql/branch_income_accounts.sql"), "utf8").replace(/--.*$/gm, "");
const back = readFileSync(resolve(__dirname, "../../sql/branch_income_accounts_rollback.sql"), "utf8").replace(/--.*$/gm, "");

describe("SQL فصل عناصر قائمة الدخل", () => {
  it("إضافات وربط فقط: لا حذف ولا حذف جدول ولا لمس للقيود", () => {
    expect(apply).not.toMatch(/\bdelete\b|\btruncate\b|\bdrop\b|\balter\b/i);
    expect(apply).not.toMatch(/gl_journal_(entries|lines)|gl_sales_|gl_stock_moves/i);
  });
  it("كل شيء داخل معاملة واحدة وآمن للإعادة", () => {
    expect(apply.match(/\bbegin;/gi)?.length).toBe(1); expect(apply.match(/\bcommit;/gi)?.length).toBe(1);
    expect(apply).toMatch(/not exists/i);
  });
  it("التراجع لا يحذف حسابًا مرحَّلًا عليه", () => {
    expect(back).toMatch(/not exists \(select 1 from public\.gl_journal_lines/i);
    expect(back).not.toMatch(/delete from public\.gl_journal|truncate|drop/i);
  });
  it("الحسابات الجديدة والربط يغطيان الفروع الثلاثة", () => {
    for (const c of ["4105", "4106", "4107", "5103", "5104", "5105"]) expect(apply).toContain(`'${c}'`);
    for (const b of ["72", "73", "80"]) expect(apply).toContain(b);
  });
});
