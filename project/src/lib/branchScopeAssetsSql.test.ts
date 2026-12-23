import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const strip = (f: string): string => readFileSync(resolve(__dirname, "../../sql", f), "utf8").replace(/--.*$/gm, "");
const apply = strip("branch_scope_assets.sql"); const back = strip("branch_scope_assets_rollback.sql");
const base = readFileSync(resolve(__dirname, "../../supabase/migrations/20261223160000_branch_scope.sql"), "utf8");

describe("SQL عزل الأصول والمدفوعات المقدّمة والقيود المتكررة", () => {
  it("لا يغيّر بيانات: لا insert/update/delete/truncate/drop table", () => {
    expect(apply).not.toMatch(/^\s*(insert\s+into|update\s+\S+\s+set|delete\s+from|truncate|drop\s+table|alter\s+table)\b/im);
  });
  it("يغطي الجداول الثلاثة ويعيد استخدام دوال branch_scope", () => {
    for (const t of ["gl_assets", "gl_prepaid", "gl_journal_recurring"]) { expect(apply).toContain(t); expect(back).toContain(t); }
    expect(apply).toMatch(/my_branch_scope\(\)/); expect(apply).toMatch(/enforce_branch_scope\(\)/);
    expect(base).toMatch(/function public\.my_branch_scope\(\)/i); expect(base).toMatch(/function public\.enforce_branch_scope\(\)/i);
  });
  it("السياسة مقيِّدة (restrictive) وبنفس صيغة السياسات المنفَّذة، وقابلة للإعادة والتراجع", () => {
    expect(apply).toMatch(/as restrictive for all to authenticated/);
    expect(apply).toMatch(/drop policy if exists branch_scope/); expect(apply).toMatch(/drop trigger if exists trg_branch_scope/);
    expect(back).toMatch(/drop policy if exists branch_scope/); expect(back).not.toMatch(/\bdelete\b|\btruncate\b/i);
    expect(apply.match(/\bbegin;/gi)?.length).toBe(1); expect(apply.match(/\bcommit;/gi)?.length).toBe(1);
  });
});
