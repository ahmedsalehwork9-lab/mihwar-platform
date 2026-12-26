import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
const sql = readFileSync(resolve(__dirname, "../../supabase/migrations/20261223120000_reorder_requests.sql"), "utf8").replace(/--.*$/gm, "");
const rb = readFileSync(resolve(__dirname, "../../sql/reorder_requests_rollback.sql"), "utf8").replace(/--.*$/gm, "");

describe("SQL طلبات إعادة الطلب", () => {
  it("فحص الفرع لا يرجع NULL: coalesce، ولا مقارنة مباشرة بـ store_id (كانت تتخطى فحص «غير مُسنَد»)", () => {
    expect(sql).toMatch(/select coalesce\(auth\.uid\(\) is not null and \(/i);
    expect(sql).toMatch(/\), false\)/);
    expect(sql).not.toMatch(/p_branch = \(select store_id/i);
    expect(sql).toMatch(/exists \(select 1 from public\.profiles pr where pr\.id = auth\.uid\(\) and pr\.store_id = p_branch\)/i);
  });
  it("لا كتابة مباشرة على الجدول: كل الصلاحيات تُسحب وتُمنح القراءة فقط", () => {
    expect(sql).toMatch(/revoke all on public\.gl_reorder_requests from anon, authenticated/i);
    expect(sql).toMatch(/grant select on public\.gl_reorder_requests to authenticated/i);
    expect(sql).not.toMatch(/grant (insert|update|delete)/i);
    expect(sql).toMatch(/enable row level security/i);
  });
  it("الدوال محمية: security definer + search_path، ولا تُمنح لـ anon", () => {
    expect((sql.match(/security definer set search_path = public/gi) ?? []).length).toBe(4);
    for (const f of ["gl__reorder_branch_ok\\(bigint\\)", "gl_reorder_request_create\\(bigint, bigint, jsonb, text\\)", "gl_reorder_request_decide\\(bigint, bigint, text, text\\)", "gl_reorder_request_cancel\\(bigint, bigint, text\\)"]) {
      expect(sql).toMatch(new RegExp(`revoke all on function public\\.${f} from public, anon`, "i"));
      expect(sql).toMatch(new RegExp(`grant execute on function public\\.${f} to authenticated`, "i"));
    }
  });
  it("طلب معلّق واحد لكل فرع، والأصناف والتكلفة تُقرأ من الخادم", () => {
    expect(sql).toMatch(/create unique index if not exists gl_reorder_one_pending[\s\S]*where status = 'pending'/i);
    expect(sql).toMatch(/p\.shop_id = p_branch/i);
    expect(sql).toMatch(/coalesce\(p\.price, 0\)/i);
  });
  it("التراجع يحذف الجدول والدوال فقط", () => {
    expect(rb).toMatch(/drop table if exists public\.gl_reorder_requests/i);
    expect((rb.match(/drop function if exists/gi) ?? []).length).toBe(4);
    expect(rb).not.toMatch(/gl_journal|gl_sales|delete from|update /i);
  });
});
