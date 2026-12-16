import { describe, expect, it } from "vitest";
import { ENTRY_ONLY_PAGES, isEntryBlocked } from "./readOnlyPages";

describe("isEntryBlocked", () => {
  it("blocks entry-only pages for read-only non-admins only", () => {
    for (const p of ENTRY_ONLY_PAGES) { expect(isEntryBlocked(p, true, false)).toBe(true); expect(isEntryBlocked(p, false, false)).toBe(false); expect(isEntryBlocked(p, true, true)).toBe(false); }
  });
  it("does not block list/report pages", () => {
    for (const p of ["accounting", "reports", "dashboard", "inventory", "parties"]) expect(isEntryBlocked(p, true, false)).toBe(false);
  });
});
