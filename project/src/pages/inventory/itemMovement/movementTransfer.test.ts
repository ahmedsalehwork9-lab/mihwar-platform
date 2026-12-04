import { describe, expect, it } from "vitest";
import { refLabel, typeLabel } from "./movementLogic";

describe("branch transfer movements", () => {
  it("labels transfer move types", () => {
    expect(typeLabel("transfer_out", "ar")).toBe("تحويل صادر"); expect(typeLabel("transfer_in", "en")).toBe("Transfer in");
    expect(typeLabel("transfer_cancel_in", "ar")).toContain("إلغاء تحويل");
  });
  it("references transfers as TR-id", () => expect(refLabel({ ref_type: "branch_stock_transfers", ref_id: 12 })).toBe("TR-12"));
});
