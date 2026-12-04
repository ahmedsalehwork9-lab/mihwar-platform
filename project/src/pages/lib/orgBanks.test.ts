import { describe, expect, it } from "vitest";
import { ibanPretty, normIban, validateBank } from "./orgBanksLogic";

const base = { bank_name: "بنك الرياض", bank_name_en: null, account_holder: null, account_number: "3473984679940", iban: "", show_on_docs: true };
describe("orgBanks", () => {
  it("normalizes and formats IBAN", () => {
    expect(normIban("sa57 2000 0000")).toBe("SA5720000000");
    expect(ibanPretty("SA5720000000347398467994")).toBe("SA57 2000 0000 3473 9846 7994");
  });
  it("validates", () => {
    expect(validateBank(base)).toBeNull();
    expect(validateBank({ ...base, bank_name: " " })).not.toBeNull();
    expect(validateBank({ ...base, iban: "12345" })).not.toBeNull();
    expect(validateBank({ ...base, account_number: "", iban: "" })).not.toBeNull();
    expect(validateBank({ ...base, account_number: "", iban: "SA5720000003473984679940" })).toBeNull();
  });
});
