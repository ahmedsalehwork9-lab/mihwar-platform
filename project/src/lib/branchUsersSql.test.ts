import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
const sql = readFileSync(resolve(__dirname, "../../sql/branch_users_rpc.sql"), "utf8").replace(/--.*$/gm, "");
describe("SQL دالة مستخدمي الفرع", () => {
  it("آمنة: security definer، لا anon، ممنوحة للمصادَقين فقط", () => {
    expect(sql).toMatch(/security definer/i); expect(sql).toMatch(/set search_path/i);
    expect(sql).toMatch(/revoke all on function public\.branch_users\(bigint\) from public, anon/i);
    expect(sql).toMatch(/grant execute on function public\.branch_users\(bigint\) to authenticated/i);
  });
  it("لا تعمل لموظف فرع مقيَّد ولا لمنشأة أخرى", () => {
    expect(sql).toMatch(/my_branch_scope\(\) is null/); expect(sql).toMatch(/my_organizations\(\)/);
  });
  it("تُرجع حقولًا محدودة فقط (بلا كلمات مرور/توكنات) ولا تغيّر بيانات", () => {
    expect(sql).toMatch(/returns table \(id uuid, full_name text, email text, role text, is_active boolean\)/);
    expect(sql).not.toMatch(/\binsert\b|\bupdate\b|\bdelete\b|\btruncate\b/i);
  });
});
