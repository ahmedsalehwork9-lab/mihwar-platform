import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sql = readFileSync("supabase/proposals/20261228_price_lists.sql", "utf8");
const rb = readFileSync("supabase/proposals/20261228_price_lists_rollback.sql", "utf8");

describe("قوائم الأسعار (SQL)", () => {
  it("جداول بـRLS للقراءة فقط ولا كتابة مباشرة", () => {
    expect(sql).toContain("enable row level security"); expect(sql).toContain("revoke all on public.gl_price_lists, public.gl_price_list_rules from anon, authenticated"); expect(sql).toContain("grant select on public.gl_price_lists, public.gl_price_list_rules to authenticated");
  });
  it("الحفظ والحذف لمالك المنشأة أو المشرف ويرفضان القراءة فقط", () => {
    expect(sql).toContain("is_read_only()"); expect(sql).toContain("o.owner_id = v_uid"); expect(sql).toContain("is_admin()"); expect(sql).toContain("grant execute on function public.gl_price_list_save"); expect(sql).toContain("grant execute on function public.gl_price_list_delete");
  });
  it("قيود القواعد: نسبة ضمن -100..1000 وحد كمية موجب", () => {
    expect(sql).toContain("pct >= -100 and pct <= 1000"); expect(sql).toContain("min_qty > 0");
  });
  it("التراجع يزيل كائنات القوائم فقط", () => {
    expect(rb).toContain("drop table if exists public.gl_price_lists"); expect(rb).not.toMatch(/drop table if exists public\.gl_(sales|purchase|goods|delivery|journal)/);
  });
});
