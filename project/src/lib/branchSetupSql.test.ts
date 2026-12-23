import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
const raw = readFileSync(resolve(__dirname, "../../sql/branch_setup_rpc.sql"), "utf8");
const sql = raw.replace(/--.*$/gm, "");
const rb = readFileSync(resolve(__dirname, "../../sql/branch_setup_rpc_rollback.sql"), "utf8").replace(/--.*$/gm, "");
describe("SQL تجهيز حسابات الفرع", () => {
  it("آمنة: security definer، search_path، لا anon، للمصادَقين فقط", () => {
    expect(sql).toMatch(/security definer/i); expect(sql).toMatch(/set search_path/i);
    expect(sql).toMatch(/revoke all on function public\.setup_branch_accounting\(bigint\) from public, anon/i);
    expect(sql).toMatch(/grant execute on function public\.setup_branch_accounting\(bigint\) to authenticated/i);
  });
  it("الشروط: منشأة المستخدم، غير مقيَّد بفرع، ليس مخزنًا مركزيًا", () => {
    expect(sql).toMatch(/my_organizations\(\)/); expect(sql).toMatch(/my_branch_scope\(\) is not null/); expect(sql).toMatch(/shop_type, 'branch'\) = 'warehouse'/);
  });
  it("إضافات فقط: لا حذف ولا تعديل على القيود/الحركات/الحسابات القائمة", () => {
    expect(sql).not.toMatch(/\bdelete\b|\btruncate\b|\bdrop\b/i);
    expect(sql).not.toMatch(/gl_journal|gl_stock_moves|gl_sales_|gl_purchase_/i);
    expect(sql).not.toMatch(/update public\.gl_accounts/i);
    const updates = [...sql.matchAll(/update public\.(\w+)/gi)].map((m) => m[1]).sort();
    expect(updates).toEqual(["gl_account_map", "warehouses"]);
  });
  it("لا تنشئ بنكًا ولا ضريبة، وتنشئ خزنة نقدية فقط", () => {
    expect(sql).not.toMatch(/'bank'/); expect(sql).toMatch(/'cash'/); expect(sql).not.toMatch(/output_vat/);
  });
  it("Idempotent ومحميّة من التزامن (advisory lock)", () => { expect(sql).toMatch(/pg_advisory_xact_lock/); expect(sql).toMatch(/kept := kept/); });
  it("rollback يحذف الدالة فقط", () => { expect(rb.trim()).toBe("drop function if exists public.setup_branch_accounting(bigint);"); });
});
