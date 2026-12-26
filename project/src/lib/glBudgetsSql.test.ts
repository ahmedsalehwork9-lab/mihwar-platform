// يحرس أمان هجرة الموازنات: جدول/دالة جديدان فقط، بلا كتابة مباشرة، والتراجع يمس الجديد وحده.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
const strip = (s: string) => s.replace(/--.*$/gm, "");
const up = strip(readFileSync(resolve(__dirname, "../../supabase/migrations/20261226170000_gl_budgets.sql"), "utf8"));
const down = strip(readFileSync(resolve(__dirname, "../../sql/gl_budgets_rollback.sql"), "utf8"));

describe("SQL الموازنات", () => {
  it("لا يمس القيود ولا الأرصدة: لا كتابة إلا على gl_budgets", () => {
    expect(up).not.toMatch(/(insert into|update|delete from|alter table|truncate)\s+public\.(?!gl_budgets\b)/i);
    expect(up).not.toMatch(/\bdrop\s+(table|column)\s+(?!if exists pg_temp\.)/i); // مسموح فقط حذف الجدول المؤقت
  });
  it("RLS مفعّلة والقراءة فقط للمستخدم؛ لا منح كتابة", () => {
    expect(up).toMatch(/enable row level security/i);
    expect(up).toMatch(/revoke all on public\.gl_budgets from anon, authenticated/i);
    expect(up).toMatch(/grant select on public\.gl_budgets to authenticated/i);
    expect(up).not.toMatch(/grant (insert|update|delete)/i);
  });
  it("الدالة محمية: security definer + search_path + منشأة + قراءة فقط + صلاحية، ولا تُمنح لـ anon", () => {
    expect(up).toMatch(/security definer set search_path = public/i);
    expect(up).toMatch(/gl__assert_org\(p_org\)/);
    expect(up).toMatch(/is_read_only\(\)/);
    expect(up).toMatch(/is_admin\(\) or public\.has_perm\('accounting', 'edit'\)/);
    expect(up).toMatch(/revoke all on function public\.gl_budget_save\(bigint, int, jsonb\) from public, anon/i);
    expect(up).toMatch(/grant execute on function public\.gl_budget_save\(bigint, int, jsonb\) to authenticated/i);
  });
  it("تتحقق من الحساب (تفصيلي وتابع للمنشأة) ومن الفرع ومن التكرار والحدود، وتُسجَّل في التدقيق", () => {
    expect(up).toMatch(/not coalesce\(x\.is_group, false\)/i);
    expect(up).toMatch(/sh\.organization_id = p_org/i);
    expect(up).toMatch(/duplicate cells/i);
    expect(up).toMatch(/cnt > 6000/i);
    expect(up).toMatch(/gl__audit\(p_org, null, 'budget_save'/i);
  });
  it("فهرس فريد يمنع تكرار الخلية (الفرع الفارغ = 0)", () => {
    expect(up).toMatch(/create unique index if not exists gl_budgets_uq[\s\S]*coalesce\(branch_id, 0\)/i);
  });
  it("التراجع يحذف الدالة والجدول فقط", () => {
    expect(down).toMatch(/drop function if exists public\.gl_budget_save\(bigint, int, jsonb\)/i);
    expect(down).toMatch(/drop table if exists public\.gl_budgets/i);
    expect(down).not.toMatch(/gl_journal|gl_accounts|delete from|update /i);
  });
});
