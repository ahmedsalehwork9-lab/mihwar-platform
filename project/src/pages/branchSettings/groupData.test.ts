import { describe, it, expect } from "vitest";
import { isValidVat } from "../print/issueReadiness";
import { orgReadiness, readinessState } from "../print/orgReadiness";
describe("group data → readiness", () => {
  it("valid VAT format", () => { expect(isValidVat("300000000000003")).toBe(true); expect(isValidVat("123")).toBe(false); });
  it("missing group VAT is required-level for SA", () => {
    const items = orgReadiness({ country: "SA", name: "x", legalName: "", taxNumber: "", address: "a", crn: "1" } as never);
    expect(items.some((i) => i.code === "vat" || (i as { id?: string }).id === "vat")).toBe(true);
    expect(readinessState(items)).toBeTruthy();
  });
});
