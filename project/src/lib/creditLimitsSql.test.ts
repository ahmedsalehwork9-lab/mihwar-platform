import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
const sql = readFileSync(resolve(__dirname, "../../sql/credit_limits.sql"), "utf8").replace(/--.*$/gm, "");
const rb = readFileSync(resolve(__dirname, "../../sql/credit_limits_rollback.sql"), "utf8").replace(/--.*$/gm, "");
describe("SQL سقف البيع الآجل", () => {
  it("الجدول: RLS، قراءة فقط للمصادَقين، بلا سياسات كتابة، وفريد لكل (منشأة، مستخدم)", () => {
    expect(sql).toMatch(/enable row level security/i); expect(sql).toMatch(/revoke insert, update, delete on public\.gl_user_limits from authenticated/i);
    expect(sql).not.toMatch(/create policy \w+ on public\.gl_user_limits for (insert|update|delete|all)/i); expect(sql).toMatch(/create unique index if not exists gl_user_limits_uq/i);
  });
  it("الدوال محمية و search_path ثابت، والدوال الداخلية غير ممنوحة لأحد", () => {
    expect((sql.match(/security definer/gi) || []).length).toBeGreaterThanOrEqual(4); expect(sql).toMatch(/set search_path = public/i);
    expect(sql).toMatch(/revoke all on function public\.gl_set_credit_limit\(bigint, uuid, numeric\) from public, anon/i);
    expect(sql).toMatch(/grant execute on function public\.gl_set_credit_limit\(bigint, uuid, numeric\) to authenticated/i);
    expect(sql).toMatch(/revoke all on function public\.gl__enforce_credit_limit\(\) from public, anon, authenticated/i);
    expect(sql).toMatch(/revoke all on function public\.gl__effective_credit_limit\(bigint, uuid\) from public, anon, authenticated/i);
  });
  it("الكتابة للمدير أو مالك المنشأة فقط، وتُدقَّق، والمستخدم يتبع المنشأة", () => {
    expect(sql).toMatch(/is_admin\(\) or exists \(select 1 from public\.organizations o where o\.id = p_org and o\.owner_id = auth\.uid\(\)\)/); expect(sql).toMatch(/credit_limit_change/); expect(sql).toMatch(/does not belong to the organization/);
  });
  it("الفرض: مشغّل قبل الإدراج، يستثني المدير وغير المقيَّد وغياب المستخدم، ويحسب الآجل = الإجمالي − المدفوع", () => {
    expect(sql).toMatch(/before insert on public\.gl_sales_invoices/i); expect(sql).toMatch(/auth\.uid\(\) is null or public\.is_admin\(\) or public\.my_branch_scope\(\) is null then return new/);
    expect(sql).toMatch(/new\.total, 0\) - coalesce\(new\.paid_amount, 0\)/); expect(sql).toMatch(/credit limit exceeded/);
  });
  it("لا يلمس فواتير قائمة ولا دوال الترحيل", () => {
    expect(sql).not.toMatch(/\bupdate public\.gl_sales_invoices|\bdelete from public\.gl_sales_invoices|post_sales_invoice|post_pos_invoice/i);
  });
  it("rollback يحذف المشغّل والدوال ولا يحذف الجدول", () => {
    expect(rb).toMatch(/drop trigger if exists trg_credit_limit/); expect(rb).toMatch(/drop function if exists public\.gl_set_credit_limit/); expect(rb).not.toMatch(/^\s*drop table/im);
  });
});
