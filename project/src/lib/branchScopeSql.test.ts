import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = resolve(__dirname, "../..");
const mig = readFileSync(resolve(root, "supabase/migrations/20261223160000_branch_scope.sql"), "utf8");
const rb = readFileSync(resolve(root, "sql/branch_scope_rollback.sql"), "utf8");
const listIn = (src: string, name: string): string[] => {
  const m = new RegExp(`${name}\\s+text\\[\\]\\s*:=\\s*array\\[([^\\]]+)\\]`).exec(src);
  return m ? [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]) : [];
};

describe("ملف SQL عزل الفروع", () => {
  const pol = listIn(mig, "pol_tables");
  const trg = listIn(mig, "trg_tables");
  const rbTables = [...(/array\[([^\]]+)\]/.exec(rb)?.[1] ?? "").matchAll(/'([^']+)'/g)].map((x) => x[1]);
  it("قائمة الجداول موجودة", () => { expect(pol.length).toBeGreaterThan(10); expect(trg.length).toBeGreaterThan(5); });
  it("المشغّلات ⊂ السياسات", () => { for (const t of trg) expect(pol, t).toContain(t); });
  it("التراجع يغطي كل جداول السياسات بالضبط", () => { expect([...rbTables].sort()).toEqual([...pol].sort()); });
  it("العملاء والموردون والحسابات خارج النطاق عمدًا", () => {
    for (const t of ["gl_parties", "gl_accounts", "gl_account_map"]) expect(pol).not.toContain(t);
  });
  it("لا يحتوي أمرًا يغيّر بيانات (حذف/تحديث/إدخال صفوف)", () => {
    const code = mig.replace(/--.*$/gm, "");
    expect(code).not.toMatch(/\b(delete\s+from|truncate|update\s+public\.\w+\s+set|insert\s+into)\b/i);
  });
  it("التراجع يحذف الدوال الثلاث", () => {
    for (const f of ["enforce_branch_scope", "branch_in_scope", "my_branch_scope"]) expect(rb).toContain(f);
  });
});
