// يحرس سكربت اعتماد الجرد الذري: دالة واحدة فقط، لا جداول ولا DDL على موجود، محمية بالمنشأة والقراءة فقط والصلاحية والفرع.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
const strip = (s: string) => s.replace(/--.*$/gm, "");
const up = strip(readFileSync(resolve(__dirname, "../../supabase/proposals/20261228_stocktake_apply.sql"), "utf8"));
const down = strip(readFileSync(resolve(__dirname, "../../supabase/proposals/20261228_stocktake_apply_rollback.sql"), "utf8"));

describe("SQL اعتماد الجرد الذري", () => {
  it("دالة واحدة فقط بلا جداول ولا DDL على موجود ولا حذف", () => {
    expect((up.match(/create or replace function/gi) ?? []).length).toBe(1);
    expect(up).not.toMatch(/\bcreate\s+table\b|\balter\s+table\b|\bdrop\s+|\btruncate\b/i);
    expect(up).not.toMatch(/delete\s+from/i);
  });
  it("security definer مع search_path ثابت وحمايات: مصادقة، منشأة، قراءة فقط، صلاحية، فرع", () => {
    expect(up).toMatch(/security definer set search_path = public, pg_temp/i);
    for (const re of [/auth\.uid\(\)/, /gl__assert_org\(p_org\)/, /is_read_only\(\)/, /has_perm\('inventory', 'edit'\)/, /can_access_branch\(/]) expect(up).toMatch(re);
  });
  it("تكتب فقط على products وgl_stock_moves وgl_journal_* (داخل الدالة) ولا تمس سواها", () => {
    const tables = new Set([...up.matchAll(/(?:insert into|update)\s+public\.(\w+)/gi)].map((m) => m[1]));
    expect([...tables].sort()).toEqual(["gl_journal_entries", "gl_journal_lines", "gl_stock_moves", "products"]);
  });
  it("لا تُمنح لـ anon", () => {
    expect(up).toMatch(/revoke all on function public\.gl_stocktake_apply\(bigint, jsonb\) from public, anon/i);
    expect(up).toMatch(/grant execute on function public\.gl_stocktake_apply\(bigint, jsonb\) to authenticated/i);
    expect(up).not.toMatch(/to anon/i);
  });
  it("التراجع يحذف الدالة فقط", () => { expect((down.match(/drop\s+/gi) ?? []).length).toBe(1); expect(down).toMatch(/drop function if exists public\.gl_stocktake_apply\(bigint, jsonb\)/); });
});
