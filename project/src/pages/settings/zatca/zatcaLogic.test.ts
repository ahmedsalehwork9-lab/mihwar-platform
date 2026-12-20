import { describe, expect, it } from "vitest";
import { addressGaps, branchState, docSummary, friendlyError, otpValid, type UnitView } from "./zatcaLogic";

const u = (o: Partial<UnitView>): UnitView => ({ id: 1, branch_id: 73, environment: "production", status: "active", icv_last: 0, activated_at: null, ...o });
describe("zatcaLogic", () => {
  it("OTP: ستة أرقام فقط", () => { expect(otpValid("123456")).toBe(true); expect(otpValid(" 123456 ")).toBe(true); expect(otpValid("12345")).toBe(false); expect(otpValid("12345a")).toBe(false); });
  it("جاهزية العنوان: فرع دلة الحالي ينقصه كل شيء عدا المدينة والسجل", () => {
    expect(addressGaps({ street_name: null, building_number: null, district: null, postal_code: null, city: "الدمام", commercial_registration: "7007095305" })).toEqual(["street", "building", "district", "postal"]);
    expect(addressGaps({ street_name: "عمر بن الخطاب", building_number: "8372", district: "صناعية دلة", postal_code: "32444", city: "الدمام", commercial_registration: "7007095305" })).toEqual([]);
    expect(addressGaps({ street_name: "x", building_number: "837", district: "y", postal_code: "3244", city: "z", commercial_registration: "1" })).toEqual(["building", "postal"]);
    expect(addressGaps(null)).toContain("crn");
  });
  it("حالة الفرع", () => {
    expect(branchState([]).state).toBe("none");
    expect(branchState([u({ status: "compliance" })]).state).toBe("in_progress");
    expect(branchState([u({ environment: "sandbox" })]).state).toBe("sandbox");
    expect(branchState([u({ environment: "sandbox" }), u({ id: 2, environment: "production" })]).state).toBe("active");
    expect(branchState([u({ status: "revoked" })]).state).toBe("none");
  });
  it("تلخيص المستندات", () => {
    expect(docSummary([{ branch_id: 1, status: "reported" }, { branch_id: 1, status: "cleared" }, { branch_id: 1, status: "error" }, { branch_id: 1, status: "signed" }, { branch_id: 1, status: "rejected" }])).toEqual({ total: 5, reported: 2, pending: 2, rejected: 1 });
  });
  it("رسائل الخطأ", () => {
    expect(friendlyError("ZATCA_ONBOARD_COMPLIANCE_FAILED: HTTP 400 {\"code\":\"Invalid-OTP\"}", true)).toContain("OTP");
    expect(friendlyError("forbidden: only", false)).toContain("owner");
    expect(friendlyError("ZATCA_INVALID_INPUT: building number (4 digits) is required", true)).toContain("building number");
  });
});
