import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sql = readFileSync("supabase/proposals/20261227_account_lock.sql", "utf8");
describe("account lock SQL", () => {
  it("defines the lock functions and guards", () => {
    for (const f of ["org_is_locked", "my_account_locked", "is_read_only", "guard_org_subscription", "platform_set_org_subscription"]) expect(sql).toContain(`function public.${f}`);
  });
  it("only the platform admin may change subscription", () => { expect(sql).toMatch(/not public\.is_admin\(\)/); });
  it("internal orgs are exempt and the rollback restores is_read_only", () => {
    expect(sql).toContain("coalesce(o.is_internal, false) = false");
    expect(readFileSync("supabase/proposals/20261227_account_lock_rollback.sql", "utf8")).toContain("function public.is_read_only()");
  });
});
