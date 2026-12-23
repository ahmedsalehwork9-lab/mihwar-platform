import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
const sql = readFileSync(resolve(__dirname, "../../sql/branch_account_guard.sql"), "utf8").replace(/--.*$/gm, "");
const rb = readFileSync(resolve(__dirname, "../../sql/branch_account_guard_rollback.sql"), "utf8").replace(/--.*$/gm, "");
describe("SQL منع حساب فرع آخر", () => {
  it("مشغّل قبل الإدراج على فواتير المبيعات، والدالة محمية وغير ممنوحة لأحد", () => {
    expect(sql).toMatch(/before insert on public\.gl_sales_invoices/i); expect(sql).toMatch(/security definer/i); expect(sql).toMatch(/set search_path = public/i);
    expect(sql).toMatch(/revoke all on function public\.gl__guard_branch_accounts\(\) from public, anon, authenticated/i);
  });
  it("يفحص أسطر قيد الفاتورة مقابل branch_id للحساب ويسمح بالحسابات المشتركة", () => {
    expect(sql).toMatch(/a\.branch_id is not null and a\.branch_id <> new\.branch_id/); expect(sql).toMatch(/new\.entry_id is null or new\.branch_id is null then return new/);
  });
  it("تجاوز الصيانة موجود، ولا يعدّل بيانات ولا دوال ترحيل", () => {
    expect(sql).toMatch(/app\.bypass_branch_account_guard/); expect(sql).not.toMatch(/\bupdate public\.|\bdelete from public\.|post_sales_invoice|post_pos_invoice/i);
  });
  it("rollback يحذف المشغّل والدالة فقط", () => { expect(rb).toMatch(/drop trigger if exists trg_branch_account_guard/); expect(rb).toMatch(/drop function if exists public\.gl__guard_branch_accounts/); expect(rb).not.toMatch(/drop table/i); });
});
