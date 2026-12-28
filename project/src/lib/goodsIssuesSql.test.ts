// يحرس أمان سكربت سند الإخراج: جدولان ودالتان جديدة فقط، لا DDL على جدول موجود، قراءة فقط عبر RLS، والدالتان محميتان.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
const strip = (s: string) => s.replace(/--.*$/gm, "");
const up = strip(readFileSync(resolve(__dirname, "../../supabase/proposals/20261228_goods_issues.sql"), "utf8"));
const down = strip(readFileSync(resolve(__dirname, "../../supabase/proposals/20261228_goods_issues_rollback.sql"), "utf8"));

describe("SQL سند الإخراج", () => {
  it("لا DDL على أي جدول موجود، ولا حذف جداول أو أعمدة", () => {
    expect(up).not.toMatch(/alter\s+table\s+(?!public\.gl_goods_issues?\b|public\.gl_goods_issue_items\b)/i);
    expect(up).not.toMatch(/\b(drop\s+(table|column)|truncate)\b/i);
    expect((up.match(/create table if not exists public\.(\w+)/gi) ?? []).map((x) => x.split(".")[1]).sort()).toEqual(["gl_goods_issue_items", "gl_goods_issues"]);
  });
  it("RLS مفعّلة على الجدولين والقراءة فقط؛ لا منح كتابة", () => {
    expect((up.match(/enable row level security/gi) ?? []).length).toBe(2);
    expect(up).toMatch(/revoke all on public\.gl_goods_issues from anon, authenticated/i);
    expect(up).toMatch(/revoke all on public\.gl_goods_issue_items from anon, authenticated/i);
    expect(up).not.toMatch(/grant (insert|update|delete)/i);
    expect(up).toMatch(/restrictive for select[\s\S]*my_branch_scope/i);
  });
  it("الدالتان security definer مع search_path ثابت، ومحميتان بالمنشأة والقراءة فقط والصلاحية والفرع", () => {
    expect((up.match(/security definer set search_path = public, pg_temp/gi) ?? []).length).toBe(2);
    expect((up.match(/gl__assert_org\(p_org\)/g) ?? []).length).toBe(2);
    expect((up.match(/is_read_only\(\)/g) ?? []).length).toBe(2);
    expect(up).toMatch(/has_perm\('inventory', 'create'\)/);
    expect(up).toMatch(/has_perm\('inventory', 'delete'\)/);
    expect((up.match(/can_access_branch\(/g) ?? []).length).toBe(2);
  });
  it("لا تُمنح الدالتان لـ anon، وتُمنحان لـ authenticated فقط", () => {
    expect(up).toMatch(/revoke all on function public\.gl_goods_issue_create\(bigint, jsonb\) from public, anon/i);
    expect(up).toMatch(/revoke all on function public\.gl_goods_issue_cancel\(bigint, bigint, text\) from public, anon/i);
    expect(up).toMatch(/grant execute on function public\.gl_goods_issue_create\(bigint, jsonb\) to authenticated/i);
    expect(up).not.toMatch(/to anon/i);
  });
  it("الإلغاء لا يحذف: يعكس بقيد عكسي ويحدّث الحالة فقط، والقيد المرحّل الأصلي لا يُمس", () => {
    expect(up).not.toMatch(/delete\s+from\s+public\.(gl_journal|gl_stock_moves|products)/i);
    expect(up).not.toMatch(/update\s+public\.gl_journal_(entries|lines)\s+set\s+(?!status = 'posted')/i);
  });
  it("التراجع يحذف الدالتين والجدولين الجديدين فقط", () => {
    expect((down.match(/drop\s+/gi) ?? []).length).toBe(4);
    expect(down).toMatch(/drop function if exists public\.gl_goods_issue_cancel/);
    expect(down).toMatch(/drop function if exists public\.gl_goods_issue_create/);
    expect(down).toMatch(/drop table if exists public\.gl_goods_issue_items/);
    expect(down).toMatch(/drop table if exists public\.gl_goods_issues/);
  });
});
