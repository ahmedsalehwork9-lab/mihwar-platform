import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sql = readFileSync("supabase/proposals/20261228_doc_attachments.sql", "utf8");
const rb = readFileSync("supabase/proposals/20261228_doc_attachments_rollback.sql", "utf8");

describe("مرفقات المستندات (SQL)", () => {
  it("جدول بـRLS وعزل الفروع ولا كتابة مباشرة", () => {
    expect(sql).toContain("enable row level security"); expect(sql).toContain("revoke all on public.gl_doc_attachments from anon, authenticated"); expect(sql).toContain("grant select on public.gl_doc_attachments to authenticated"); expect(sql).toContain("as restrictive for select");
  });
  it("الإضافة عبر دالة تتحقق من المنشأة والقراءة فقط والمسار والحجم", () => {
    expect(sql).toContain("gl__assert_org(p_org)"); expect(sql).toContain("is_read_only()"); expect(sql).toContain("can_access_branch"); expect(sql).toContain("grant execute on function public.gl_doc_attachment_add");
    expect(sql).toMatch(/\.\./); expect(sql).toMatch(/15\s*\*\s*1024\s*\*\s*1024|15728640/);
  });
  it("الإزالة منطقية بسبب ولا حذف للصف", () => {
    expect(sql).toContain("removed_at"); expect(sql).toContain("p_reason"); expect(sql).not.toMatch(/delete from public\.gl_doc_attachments/i);
  });
  it("التراجع يزيل كائنات المرفقات فقط", () => {
    expect(rb).toContain("drop table if exists public.gl_doc_attachments"); expect(rb).not.toMatch(/drop table if exists public\.gl_(sales|purchase|goods|delivery|journal)/);
  });
});
