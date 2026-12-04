import { describe, expect, it } from "vitest";
import { buildTransferHTML } from "./transferPrint";
import type { TransferRow } from "./transferLogic";

const row: TransferRow = { id: 1, no: 7, year: 2026, fromBranch: 1, toBranch: 2, fromName: "فرع الرياض", toName: "فرع جدة", status: "sent", total: 0, notes: "عاجل", sentAt: "2026-12-04T10:00:00Z", receivedAt: null };
const org = { name: "محور", legal_name: null, tax_number: null, country: "SA" } as unknown as Parameters<typeof buildTransferHTML>[2];

describe("buildTransferHTML", () => {
  const html = buildTransferHTML(row, [{ name: "فحمات", code: "BR-1", qty: 2, cost: 10, id: 1, received: null }], org, "SAR", "ar");
  it("shows number, both branches and item", () => {
    expect(html).toContain("TR-2026-0007"); expect(html).toContain("فرع الرياض"); expect(html).toContain("فرع جدة"); expect(html).toContain("فحمات");
  });
  it("states the transfer direction explicitly", () => { expect(html).toContain("من فرع «فرع الرياض» إلى فرع «فرع جدة»"); expect(buildTransferHTML(row, [], org, "SAR", "en")).toContain("From branch «فرع الرياض» to branch «فرع جدة»"); });
  it("uses cost labels without VAT columns", () => { expect(html).toContain("التكلفة"); expect(html).toContain("القيمة"); expect(html).not.toContain("سعر البيع"); expect(html).not.toContain("<th>الضريبة</th>"); expect(html).toContain("إجمالي القيمة بالتكلفة"); });
  it("states shortage per line on a partial receipt", () => {
    const h = buildTransferHTML({ ...row, status: "received", receivedAt: "2026-12-04T12:00:00Z" }, [{ name: "فحمات", code: "BR-1", qty: 2, cost: 10, id: 1, received: 1 }], org, "SAR", "ar");
    expect(h).toContain("مرسل 2، مستلم 1، النقص 1");
  });
  it("shows the transfer title and notes", () => { expect(html).toContain("سند تحويل مخزني"); expect(html).toContain("عاجل"); });
  it("english title", () => expect(buildTransferHTML(row, [], org, "SAR", "en")).toContain("Stock Transfer Note"));
});
