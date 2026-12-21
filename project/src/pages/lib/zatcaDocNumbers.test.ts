import { describe, expect, it } from "vitest";
import { debitNumber, idFromXml, invoiceNumber, normPrefix, returnNumber } from "../../../supabase/functions/_shared/zatca/doc-number";
import { invoiceLabel, normPrefix as uiNorm, returnLabelFor } from "../branchSettings/docNumbers";
import { debitLabel } from "../sales/debitNote/debitLogic";

// الرقم في XML الزكاة يجب أن يطابق حرفيًا الرقم المطبوع على المستند (مع بادئة الفرع)
describe("أرقام المستندات: XML = المطبوع", () => {
  const prefixes = ["DAL", "dal", " d-a l ", "TOOLONGPREFIX", "a1"];
  it("الفاتورة", () => { for (const p of prefixes) expect(invoiceNumber(73, 2026, 21, p)).toBe(invoiceLabel(21, 2026, p)); });
  it("المرتجع", () => { for (const p of prefixes) expect(returnNumber(73, 2026, 1, p)).toBe(returnLabelFor(1, 2026, p)); });
  it("إشعار المدين", () => { for (const p of prefixes) expect(debitNumber(73, 2026, 4, p)).toBe(debitLabel(4, 2026, p)); });
  it("تطبيع البادئة متطابق", () => { for (const p of prefixes) expect(normPrefix(p)).toBe(uiNorm(p)); });
  it("بلا بادئة: شكل فريد داخل المنشأة", () => {
    expect(invoiceNumber(73, 2026, 21)).toBe("73-2026-21"); expect(returnNumber(73, 2026, 1, "")).toBe("73-R-2026-1"); expect(debitNumber(73, 2026, 4, null)).toBe("73-D-2026-4");
    expect(debitLabel(7, 2026)).toBe("DN-2026-0007");
  });
  it("قراءة الرقم من XML المخزّن", () => {
    expect(idFromXml("<cbc:ProfileID>reporting:1.0</cbc:ProfileID>\n<cbc:ID>DAL/2026/00021</cbc:ID>\n<cbc:UUID>x</cbc:UUID>")).toBe("DAL/2026/00021");
    expect(idFromXml("<a/>")).toBeNull();
  });
});
