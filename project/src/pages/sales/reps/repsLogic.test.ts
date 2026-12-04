import { describe, expect, it } from "vitest";
import { normName, repOptions, summarizeByRep, validateRep } from "./repsLogic";
import type { Rep } from "./repsApi";

const R = (id: number, name: string, active = true, branchId: number | null = null): Rep => ({ id, name, phone: null, branchId, commissionPct: 0, active, notes: null });

describe("repsLogic", () => {
  it("normName", () => { expect(normName("  أحمد   علي ")).toBe("أحمد علي"); expect(normName(null)).toBe(""); });
  it("validateRep", () => {
    expect(validateRep({ name: "x", commissionPct: "" })).toBeNull();
    expect(validateRep({ name: " ", commissionPct: "1" })).toBe("NAME");
    expect(validateRep({ name: "x", commissionPct: "101" })).toBe("PCT");
    expect(validateRep({ name: "x", commissionPct: "-1" })).toBe("PCT");
  });
  it("repOptions: نشط فقط + الحالي ولو موقوف + فلترة فرع", () => {
    const reps = [R(1, "علي"), R(2, "سالم", false), R(3, "منى", true, 5), R(4, "هدى", true, 7)];
    expect(repOptions(reps, 5, "").map((o) => o.value)).toEqual(["علي", "منى"]);
    expect(repOptions(reps, 5, "سالم").map((o) => o.value)).toContain("سالم");
    expect(repOptions(reps, null, "").map((o) => o.value)).toEqual(["علي", "منى", "هدى"]);
  });
  it("repOptions: اسم قديم غير مسجَّل يظهر ولا يتكرر", () => {
    expect(repOptions([R(1, "علي")], null, " علي ", ["قديم", "قديم"]).map((o) => o.value)).toEqual(["علي", "قديم"]);
  });
  it("summarizeByRep", () => {
    const s = summarizeByRep([{ salesperson: "علي", total: 115, tax: 15 }, { salesperson: " علي", total: 57.5, tax: 7.5 }, { salesperson: null, total: 23, tax: 3 }]);
    expect(s[0]).toMatchObject({ name: "علي", invoices: 2, net: 150 }); expect(s[1]).toMatchObject({ name: "", invoices: 1, net: 20 });
  });
});
