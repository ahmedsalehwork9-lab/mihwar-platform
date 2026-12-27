// يحرس أمان هجرة استلام البضاعة: جدول/دالتان جديدان فقط، بلا كتابة مباشرة، ولا أثر على المخزون أو القيود.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
const strip = (s: string) => s.replace(/--.*$/gm, "");
const up = strip(readFileSync(resolve(__dirname, "../../supabase/migrations/20261226190000_goods_receipts.sql"), "utf8"));
const down = strip(readFileSync(resolve(__dirname, "../../sql/goods_receipts_rollback.sql"), "utf8"));

describe("SQL استلام البضاعة", () => {
  it("لا يمس أي جدول موجود: لا كتابة إلا على gl_goods_receipts، ولا حذف جداول", () => {
    expect(up).not.toMatch(/(insert into|update|delete from|alter table|truncate)\s+public\.(?!gl_goods_receipts\b)/i);
    expect(up).not.toMatch(/\bdrop\s+(table|column)\s+(?!if exists pg_temp\.)/i);
    expect(up).not.toMatch(/products|gl_stock_moves|gl_journal/i);
  });
  it("RLS مفعّلة والقراءة فقط؛ لا منح كتابة", () => {
    expect(up).toMatch(/enable row level security/i);
    expect(up).toMatch(/revoke all on public\.gl_goods_receipts from anon, authenticated/i);
    expect(up).toMatch(/grant select on public\.gl_goods_receipts to authenticated/i);
    expect(up).not.toMatch(/grant (insert|update|delete)/i);
  });
  it("الدالتان محميتان: security definer + منشأة + قراءة فقط + صلاحية + نطاق الفرع، ولا تُمنحان لـ anon", () => {
    expect((up.match(/security definer set search_path = public/gi) ?? []).length).toBe(2);
    expect((up.match(/gl__assert_org\(p_org\)/g) ?? []).length).toBe(2);
    expect((up.match(/is_read_only\(\)/g) ?? []).length).toBe(2);
    expect(up).toMatch(/has_perm\('purchase-orders', 'create'\)/);
    expect(up).toMatch(/has_perm\('purchase-orders', 'delete'\)/);
    expect((up.match(/branch_in_scope/g) ?? []).length).toBe(2);
    expect(up).toMatch(/revoke all on function public\.gl_grn_create\(bigint, bigint, date, jsonb, text\) from public, anon/i);
    expect(up).toMatch(/revoke all on function public\.gl_grn_cancel\(bigint, bigint, text\) from public, anon/i);
    expect(up).toMatch(/grant execute on function public\.gl_grn_create\(bigint, bigint, date, jsonb, text\) to authenticated/i);
    expect(up).toMatch(/grant execute on function public\.gl_grn_cancel\(bigint, bigint, text\) to authenticated/i);
  });
  it("يمنع تجاوز كمية الأمر والأسطر المكررة ويُسجَّل في التدقيق؛ الإلغاء بسبب ولا حذف", () => {
    expect(up).toMatch(/exceeds the ordered quantity/i);
    expect(up).toMatch(/duplicate lines/i);
    expect(up).toMatch(/gl__audit\(p_org, null, 'grn_create'/);
    expect(up).toMatch(/gl__audit\(p_org, null, 'grn_cancel'/);
    expect(up).toMatch(/reason required/i);
    expect(up).not.toMatch(/delete from/i);
  });
  it("التراجع يحذف الدالتين والجدول فقط", () => {
    expect(down).toMatch(/drop function if exists public\.gl_grn_create/i);
    expect(down).toMatch(/drop function if exists public\.gl_grn_cancel/i);
    expect(down).toMatch(/drop table if exists public\.gl_goods_receipts/i);
    expect(down).not.toMatch(/gl_purchase_orders|gl_purchase_invoices/i);
  });
});
