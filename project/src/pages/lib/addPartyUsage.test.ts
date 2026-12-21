import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ADD_PARTY_LABEL } from "../../components/ui/AddPartyButton";

// زر «مورد جديد» (المشتريات) و«عميل جديد» (المبيعات) يجب أن يستعملا المكوّن الموحّد ليبقيا متشابهين.
const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
describe("AddPartyButton usage", () => {
  it("purchases entry form uses the shared supplier button", () => {
    const s = read("../purchases/entry/PurchaseEntryForm.tsx");
    expect(s).toMatch(/<AddPartyButton kind="supplier"[\s\S]*?testId="pe-add-sup"/);
    expect(s).not.toContain("UserPlus");
  });
  it("sales invoice page uses the shared customer button", () => {
    const s = read("../sales/SalesInvoicePage.tsx");
    expect(s).toMatch(/<AddPartyButton kind="customer"[\s\S]*?testId="new-customer"/);
  });
  it("labels are bilingual and parallel", () => {
    expect(ADD_PARTY_LABEL.supplier).toEqual({ en: "New supplier", ar: "مورد جديد" });
    expect(ADD_PARTY_LABEL.customer).toEqual({ en: "New customer", ar: "عميل جديد" });
  });
});
