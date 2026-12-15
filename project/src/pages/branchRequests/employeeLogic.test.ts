import { describe, expect, it } from "vitest";
import { branchSummary, draftOf, effectiveBranches, isDirty, matchesEmployee, parseEmployees, saveArgs, validateDraft, type Employee } from "./employeeLogic";

const E = (p: Partial<Employee> = {}): Employee => ({ id: "u1", full_name: "خالد الاسماعيل", email: "khaled@x.com", phone: null, is_active: true, read_only: false, store_id: 1, pages: ["dashboard", "accounting"], branches: [1, 2], ...p });
const ORG = [1, 2, 3];

describe("parseEmployees", () => {
  it("is defensive about shapes", () => {
    expect(parseEmployees(null)).toEqual([]); expect(parseEmployees([{ nope: 1 }, null])).toEqual([]);
    const [e] = parseEmployees([{ id: "a", full_name: 5, pages: ["x", 3], branches: ["2", "z"], is_active: false, read_only: true }]);
    expect(e).toMatchObject({ id: "a", full_name: null, pages: ["x"], branches: [2], is_active: false, read_only: true });
  });
});
describe("draft / validation", () => {
  it("detects all-branches and drops unknown pages", () => {
    expect(draftOf(E({ branches: [1, 2, 3] }), ORG).allBranches).toBe(true);
    expect(draftOf(E(), ORG).allBranches).toBe(false);
    expect(draftOf(E({ pages: ["dashboard", "admin"] }), ORG).pages).toEqual(["dashboard"]);
  });
  it("requires a page and a branch", () => {
    const d = draftOf(E(), ORG);
    expect(validateDraft(d, ORG)).toEqual({});
    expect(validateDraft({ ...d, pages: [] }, ORG).pages).toBeTruthy();
    expect(validateDraft({ ...d, branches: [], allBranches: false }, ORG).branches).toBeTruthy();
    expect(validateDraft({ ...d, branches: [], allBranches: true }, ORG)).toEqual({});
    expect(validateDraft({ ...d, allBranches: true }, [])).toMatchObject({ branches: expect.anything() });
  });
  it("effective branches never leave the org", () => {
    expect(effectiveBranches({ ...draftOf(E(), ORG), allBranches: false, branches: [2, 99] }, ORG)).toEqual([2]);
    expect(effectiveBranches({ ...draftOf(E(), ORG), allBranches: true }, ORG)).toEqual(ORG);
  });
});
describe("saveArgs / dirty", () => {
  it("builds server args, deduping and filtering pages", () => {
    const d = { ...draftOf(E(), ORG), pages: ["dashboard", "dashboard", "admin", "inventory"], readOnly: true, active: false, allBranches: true };
    expect(saveArgs(7, "u1", d, ORG)).toEqual({ p_org: 7, p_user: "u1", p_pages: ["dashboard", "inventory"], p_read_only: true, p_is_active: false, p_branches: ORG });
  });
  it("dirty only on real change", () => {
    const e = E(); const d = draftOf(e, ORG);
    expect(isDirty(e, d, ORG)).toBe(false);
    expect(isDirty(e, { ...d, pages: [...d.pages].reverse() }, ORG)).toBe(false);
    expect(isDirty(e, { ...d, readOnly: true }, ORG)).toBe(true);
    expect(isDirty(e, { ...d, allBranches: true }, ORG)).toBe(true);
  });
});
describe("search / summary", () => {
  it("matches name, email, phone tokens", () => {
    expect(matchesEmployee(E(), "خالد")).toBe(true); expect(matchesEmployee(E(), "khaled x.com")).toBe(true); expect(matchesEmployee(E(), "سعد")).toBe(false); expect(matchesEmployee(E(), "")).toBe(true);
  });
  it("branch summary", () => { expect(branchSummary(E({ branches: [1, 2, 3] }), ORG)).toBe("all"); expect(branchSummary(E(), ORG)).toBe(2); });
});
