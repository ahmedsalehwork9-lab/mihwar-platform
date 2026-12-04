import { describe, expect, it } from "vitest";
import { checkParties, findParentAccount, normName, parsePartyRows } from "./partyImportLogic";

describe("partyImportLogic", () => {
  it("تطبيع الأسماء العربية", () => {
    expect(normName("  أحمد   الفاروقة ")).toBe(normName("احمد الفاروقه"));
    expect(normName("Ali  KHAN")).toBe("ali khan");
  });
  it("قراءة رؤوس عربية وإنجليزية", () => {
    const r = parsePartyRows([["الاسم", "الجوال", "مدة السداد"], ["شركة أ", "0500000000", "30"], ["", "", ""], ["شركة ب", "", ""]]);
    expect(r.headerOk).toBe(true); expect(r.rows.length).toBe(2);
    expect(r.rows[0].creditDays).toBe(30); expect(r.rows[1].creditDays).toBe(0); expect(r.rows[1].line).toBe(4);
  });
  it("بلا عمود اسم", () => {
    expect(parsePartyRows([["x", "y"], ["1", "2"]]).headerOk).toBe(false);
  });
  it("مدة سداد غير صحيحة وسطر بلا اسم", () => {
    const r = parsePartyRows([["name", "credit_days"], ["A", "-3"], ["", "5"], ["B", "2.5"]]);
    expect(r.rows.length).toBe(0); expect(r.issues.map((i) => i.kind)).toEqual(["bad_credit", "no_name", "bad_credit"]);
  });
  it("التكرار داخل الملف ومع الموجود", () => {
    const rows = parsePartyRows([["name"], ["شركة النور"], ["شركه النور"], ["مؤسسة س"], ["Existing Co"]]).rows;
    const c = checkParties(rows, ["existing co"]);
    expect(c.valid.map((x) => x.name)).toEqual(["شركة النور", "مؤسسة س"]);
    expect(c.issues.map((i) => i.kind).sort()).toEqual(["dup_in_file", "exists"]);
  });
  it("تنبيه صيغة الرقم الضريبي لا يتخطى الصف", () => {
    const rows = parsePartyRows([["name", "tax_number"], ["A", "123"], ["B", "300000000000003"]]).rows;
    const c = checkParties(rows, []);
    expect(c.valid.length).toBe(2); expect(c.issues.filter((i) => i.kind === "tax_format").length).toBe(1);
  });
  it("حساب الأب", () => {
    const accs = [{ id: 1, code: "1103", name: "x", type: "asset" }, { id: 2, code: "2101", name: "y", type: "liability" }];
    expect(findParentAccount(accs, "customer")?.id).toBe(1); expect(findParentAccount(accs, "supplier")?.id).toBe(2);
    expect(findParentAccount([{ id: 3, code: "9", name: "العملاء", type: "asset" }], "customer")?.id).toBe(3);
    expect(findParentAccount([], "customer")).toBeUndefined();
  });
});
