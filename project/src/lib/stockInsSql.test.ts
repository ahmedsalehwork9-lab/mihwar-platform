import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sql = readFileSync("supabase/proposals/20261228_stock_ins.sql", "utf8");
const rb = readFileSync("supabase/proposals/20261228_stock_ins_rollback.sql", "utf8");

describe("سند إدخال المخزون (SQL)", () => {
  it("جدولان بـRLS للقراءة فقط ولا كتابة مباشرة", () => {
    expect(sql).toContain("enable row level security"); expect(sql).toContain("revoke all on public.gl_stock_ins from anon, authenticated"); expect(sql).toContain("revoke all on public.gl_stock_in_items from anon, authenticated");
    expect(sql).toContain("grant select on public.gl_stock_ins to authenticated"); expect(sql).not.toMatch(/grant (insert|update|delete)/i);
    expect(sql).toContain("as restrictive for select");
  });
  it("الإنشاء يفحص المنشأة والقراءة فقط والصلاحية والفرع ويمنع حساب المخزون نفسه", () => {
    expect(sql).toContain("gl__assert_org"); expect(sql).toContain("is_read_only()"); expect(sql).toContain("has_perm('inventory', 'create')"); expect(sql).toContain("can_access_branch"); expect(sql).toContain("credit account cannot be the inventory account");
    expect(sql).toContain("idempotency_key");
  });
  it("الكمية صحيحة والتكلفة غير سالبة ومتوسط التكلفة مرجّح كفاتورة المشتريات", () => {
    expect(sql).toContain("v_qty <> trunc(v_qty)"); expect(sql).toContain("unit_cost >= 0"); expect(sql).toContain("round((pr.quantity * pr.price + v_qty * v_unit) / v_nq, 2)"); expect(sql).toContain("'stock_in'");
  });
  it("الإلغاء بصلاحية الحذف ولا يُنقص تحت الصفر ويسجل قيدًا عكسيًا", () => {
    expect(sql).toContain("has_perm('inventory', 'delete')"); expect(sql).toContain("pr.quantity < it.qty"); expect(sql).toContain("'reversal'");
    expect(sql).toContain("grant execute on function public.gl_stock_in_create"); expect(sql).toContain("grant execute on function public.gl_stock_in_cancel");
  });
  it("لا يعدّل جداول قائمة عدا ما يلزم، والتراجع يزيل كائنات السند فقط", () => {
    expect(sql).not.toMatch(/alter\s+table\s+(?!public\.gl_stock_ins\b|public\.gl_stock_in_items\b)/i); expect(sql).not.toMatch(/delete from public\.(products|gl_journal)/i);
    expect(rb).toContain("drop table if exists public.gl_stock_ins"); expect(rb).not.toMatch(/drop table if exists public\.(products|gl_journal|gl_stock_moves|gl_price_history)/);
  });
});
