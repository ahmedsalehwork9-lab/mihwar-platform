import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sql = readFileSync("supabase/proposals/20261228_supplier_item_links.sql", "utf8");
const rb = readFileSync("supabase/proposals/20261228_supplier_item_links_rollback.sql", "utf8");

describe("ربط أصناف الموردين (SQL)", () => {
  it("جدول بـRLS للقراءة فقط ولا كتابة مباشرة", () => {
    expect(sql).toContain("enable row level security"); expect(sql).toContain("revoke all on public.gl_supplier_item_links from anon, authenticated");
    expect(sql).toContain("grant select on public.gl_supplier_item_links to authenticated"); expect(sql).not.toMatch(/grant (insert|update|delete)/i);
  });
  it("الحفظ يفحص المنشأة والقراءة فقط والصلاحية وحساب المورد ويحد الدفعة", () => {
    expect(sql).toContain("gl__assert_org"); expect(sql).toContain("is_read_only()"); expect(sql).toContain("has_perm('purchase-invoices', 'create')");
    expect(sql).toContain("a.organization_id = p_org"); expect(sql).toContain("> 200"); expect(sql).toContain("on conflict (organization_id, supplier_account_id, desc_key)");
    expect(sql).toContain("grant execute on function public.gl_supplier_links_save");
  });
  it("لا يعدّل جدولًا قائمًا، والتراجع يزيل كائناته فقط", () => {
    expect(sql).not.toMatch(/alter\s+table\s+(?!public\.gl_supplier_item_links\b)/i); expect(rb).toContain("drop table if exists public.gl_supplier_item_links"); expect(rb).not.toMatch(/products|journal/);
  });
});
