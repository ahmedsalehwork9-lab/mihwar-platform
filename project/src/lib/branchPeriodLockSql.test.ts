import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
const sql = readFileSync(resolve(__dirname, "../../sql/branch_period_lock.sql"), "utf8").replace(/--.*$/gm, "");
const rb = readFileSync(resolve(__dirname, "../../sql/branch_period_lock_rollback.sql"), "utf8").replace(/--.*$/gm, "");
describe("SQL إقفال الفترة لكل فرع", () => {
  it("الدوال محمية: security definer + search_path، والدالة العامة للمصادَقين فقط", () => {
    expect((sql.match(/security definer/gi) || []).length).toBeGreaterThanOrEqual(4); expect(sql).toMatch(/set search_path = public/i);
    expect(sql).toMatch(/revoke all on function public\.gl_branch_period_set_lock\(bigint, bigint, date, text\) from public, anon/i);
    expect(sql).toMatch(/grant execute on function public\.gl_branch_period_set_lock\(bigint, bigint, date, text\) to authenticated/i);
    expect(sql).toMatch(/revoke all on function public\.gl__check_period_branch\(bigint, date, bigint\) from public, anon, authenticated/i);
  });
  it("الجدول: RLS مفعّل، قراءة فقط للمصادَقين، لا سياسات كتابة", () => {
    expect(sql).toMatch(/enable row level security/i); expect(sql).toMatch(/revoke insert, update, delete on public\.gl_branch_period_locks from authenticated/i);
    expect(sql).not.toMatch(/create policy \w+ on public\.gl_branch_period_locks for (insert|update|delete|all)/i);
  });
  it("الكتابة للمدير فقط وبسبب إلزامي وتُدقَّق", () => {
    expect(sql).toMatch(/public\.is_admin\(\)/); expect(sql).toMatch(/a reason is required/); expect(sql).toMatch(/branch_period_close/); expect(sql).toMatch(/branch_period_reopen/); expect(sql).toMatch(/gl__audit/);
  });
  it("يحتفظ بإقفال المنشأة والتجاوز الصيانيّ ولا يمسّ بيانات القيود", () => {
    expect(sql).toMatch(/app\.bypass_period_lock/); expect((sql.match(/gl__check_period\(/g) || []).length).toBeGreaterThanOrEqual(6);
    expect(sql).not.toMatch(/\bupdate public\.gl_journal|\bdelete from public\.gl_journal|insert into public\.gl_journal_(entries|lines)/i);
  });
  it("الحارس يفحص فرع السطر عند الإضافة/التعديل/الحذف ونقل الفرع", () => {
    expect(sql).toMatch(/gl__check_period_branch\(e\.organization_id, e\.date, new\.branch_id\)/); expect(sql).toMatch(/gl__check_period_branch\(e\.organization_id, e\.date, old\.branch_id\)/);
    expect(sql).toMatch(/old\.branch_id is distinct from new\.branch_id/);
  });
  it("rollback يعيد الحارس القديم ويحذف دوال الفرع ولا يحذف الجدول", () => {
    expect(rb).toMatch(/drop function if exists public\.gl_branch_period_set_lock/); expect(rb).toMatch(/drop function if exists public\.gl__check_period_branch/);
    expect(rb).not.toMatch(/^\s*drop table/im); expect(rb).not.toMatch(/perform public\.gl__check_period_branch/);
  });
});
