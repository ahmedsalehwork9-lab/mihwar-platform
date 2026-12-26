// يحرس أن هجرة «موقع الرف» إضافة فقط وأن التراجع يمس العمود الجديد وحده.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const up = readFileSync(resolve(__dirname, "../../supabase/migrations/20261226150000_product_shelf_location.sql"), "utf8");
const down = readFileSync(resolve(__dirname, "../../sql/product_shelf_location_rollback.sql"), "utf8");
const code = (s: string) => s.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n").toLowerCase();

describe("product shelf_location SQL", () => {
  it("migration only adds a nullable column and a length check", () => {
    const c = code(up);
    expect(c).toContain("add column if not exists shelf_location text");
    expect(c).not.toMatch(/\b(delete|truncate|update|insert|drop)\b/);
    expect(c).not.toContain("not null");
  });
  it("rollback drops only the new constraint and column", () => {
    const c = code(down);
    expect(c).toContain("drop column if exists shelf_location");
    expect(c).not.toMatch(/\b(delete|truncate|update|insert)\b/);
    expect((c.match(/alter table/g) ?? []).length).toBe(2);
  });
});
