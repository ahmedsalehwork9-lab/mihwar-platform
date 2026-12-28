import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sql = readFileSync("supabase/proposals/20261228_item_fitment.sql", "utf8");
const rb = readFileSync("supabase/proposals/20261228_item_fitment_rollback.sql", "utf8");

describe("توافق المركبات (SQL)", () => {
  it("جدول بـRLS للقراءة فقط ولا كتابة مباشرة", () => {
    expect(sql).toContain("enable row level security"); expect(sql).toContain("revoke all on public.gl_item_fitment from anon, authenticated"); expect(sql).toContain("grant select on public.gl_item_fitment to authenticated");
    expect(sql).not.toMatch(/grant (insert|update|delete)/i);
  });
  it("الدالتان تفحصان المنشأة والقراءة فقط وصلاحية تعديل المخزون", () => {
    expect(sql).toContain("gl__assert_org"); expect(sql).toContain("is_read_only()"); expect(sql).toContain("has_perm('inventory', 'edit')");
    expect(sql).toContain("grant execute on function public.gl_fitment_set"); expect(sql).toContain("grant execute on function public.gl_fitment_import"); expect(sql).toContain("revoke all on function public.gl__fitment_guard");
  });
  it("الاستيراد إضافة فقط وحدّه 1000 صف، ولا يلمس جداول أخرى", () => {
    expect(sql).toContain("> 1000"); expect(sql).not.toMatch(/(update|delete from) public\.(products|gl_sales|gl_purchase|gl_journal)/i);
    const imp = sql.slice(sql.indexOf("function public.gl_fitment_import")); expect(imp).not.toMatch(/delete from/i);
  });
  it("قيود السنوات والحدود", () => {
    expect(sql).toContain("year_from between 1950 and 2100"); expect(sql).toContain("year_to >= year_from");
  });
  it("التراجع يزيل كائنات التوافق فقط", () => {
    expect(rb).toContain("drop table if exists public.gl_item_fitment"); expect(rb).not.toMatch(/drop table if exists public\.(products|gl_sales|gl_purchase|gl_journal)/);
  });
});

const fsql = readFileSync("supabase/proposals/20261228_org_features.sql", "utf8");
const frb = readFileSync("supabase/proposals/20261228_org_features_rollback.sql", "utf8");
describe("ميزات الشركة (SQL)", () => {
  it("الدالة تفحص الدخول والقراءة فقط والقائمة البيضاء ومالك المنصة/الشركة", () => {
    expect(fsql).toContain("is_read_only()"); expect(fsql).toContain("not in ('vehicle_fitment')"); expect(fsql).toContain("public.is_admin()"); expect(fsql).toContain("o.owner_id = v_uid");
    expect(fsql).toContain("grant execute on function public.gl_org_feature_set"); expect(fsql).toContain("revoke all on function public.gl_org_feature_set");
  });
  it("العمود افتراضيه مطفأ والتراجع يزيله فقط", () => {
    expect(fsql).toContain("default '{}'::jsonb"); expect(frb).toContain("drop column if exists features"); expect(frb).not.toMatch(/drop table/i);
  });
});
