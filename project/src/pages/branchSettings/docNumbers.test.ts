import { describe, expect, it } from "vitest";
import { invoiceLabel, invoiceLabelLong, normPrefix, returnLabelFor } from "./docNumbers";
import { DEFAULT_PREFS, validPrefs } from "./printPrefs";

describe("branch document number prefix", () => {
  it("normalises the prefix", () => { expect(normPrefix(" th-s! ")).toBe("THS"); expect(normPrefix("abcdefghi")).toBe("ABCDEF"); expect(normPrefix(null)).toBe(""); });
  it("keeps the old look without a prefix", () => {
    expect(invoiceLabel(21, 2026)).toBe("21"); expect(invoiceLabelLong(21, 2026, "")).toBe("21/2026"); expect(returnLabelFor(3, 2026)).toBe("SR-2026-0003");
  });
  it("builds Odoo-like numbers with a prefix", () => {
    expect(invoiceLabel(21, 2026, "dal")).toBe("DAL/2026/00021"); expect(invoiceLabelLong(1, 2026, "THS")).toBe("THS/2026/00001"); expect(returnLabelFor(1, 2026, "ths")).toBe("RTHS/2026/00001");
  });
  it("stores the prefix in print prefs and drops junk", () => {
    const base = { ...DEFAULT_PREFS };
    expect(validPrefs({ ...base, invPrefix: "dal" })?.invPrefix).toBe("DAL");
    expect(validPrefs({ ...base, invPrefix: "!!" })?.invPrefix).toBeUndefined();
    expect(validPrefs(base)?.invPrefix).toBeUndefined();
  });
});
