import { describe, expect, it } from "vitest";
import { canDo } from "./permModel";

describe("canDo — readOnly", () => {
  const base = { pages: null, actions: null } as const;
  it("read-only blocks create/edit/delete/approve but keeps export", () => {
    for (const a of ["create", "edit", "delete", "approve"] as const) expect(canDo({ ...base, readOnly: true }, "accounting", a)).toBe(false);
    expect(canDo({ ...base, readOnly: true }, "accounting", "export")).toBe(true);
  });
  it("platform admin is never read-only; normal user unaffected", () => {
    expect(canDo({ ...base, isAdmin: true, readOnly: true }, "accounting", "create")).toBe(true);
    expect(canDo({ ...base }, "accounting", "create")).toBe(true);
  });
});
