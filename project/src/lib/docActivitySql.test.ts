import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sql = readFileSync("supabase/proposals/20261228_doc_activity.sql", "utf8");
const rb = readFileSync("supabase/proposals/20261228_doc_activity_rollback.sql", "utf8");

describe("سجل نشاط المستندات (SQL)", () => {
  it("جدول للإلحاق فقط بـRLS ولا كتابة مباشرة", () => {
    expect(sql).toContain("enable row level security"); expect(sql).toContain("revoke all on public.gl_doc_activity from anon, authenticated"); expect(sql).toContain("grant select on public.gl_doc_activity to authenticated");
    expect(sql).toContain("append-only"); expect(sql).toMatch(/before update or delete on public\.gl_doc_activity/);
  });
  it("التريغر لا يعطّل العملية ويغطي المستندات السبعة", () => {
    expect(sql).toContain("exception when others then"); expect(sql).toContain("raise warning");
    for (const t of ["gl_sales_invoices", "gl_purchase_invoices", "gl_sales_quotations", "gl_purchase_orders", "gl_goods_receipts", "gl_delivery_notes", "gl_goods_issues"]) expect(sql).toContain(`'${t}'`);
    expect(sql).toContain("after insert or update");
  });
  it("دالة الحدث: تتحقق من المنشأة والقراءة فقط والأحداث المسموحة", () => {
    expect(sql).toContain("gl__assert_org(p_org)"); expect(sql).toContain("is_read_only()"); expect(sql).toContain("can_access_branch"); expect(sql).toContain("'printed', 'shared_whatsapp', 'shared_email', 'shared_file', 'pdf_downloaded'");
    expect(sql).toContain("grant execute on function public.gl_doc_activity_note");
  });
  it("التراجع يزيل التريغرات والدوال والجدول فقط", () => {
    expect(rb).toContain("drop table if exists public.gl_doc_activity"); expect(rb).toContain("drop function if exists public.gl__doc_activity()"); expect(rb).not.toMatch(/drop table if exists public\.gl_(sales|purchase|goods|delivery)/);
  });
});
