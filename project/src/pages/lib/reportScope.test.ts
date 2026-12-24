import { describe, expect, it } from "vitest";
import { reportScope } from "./reportScope";

const branches = [{ id: 72, name: "سماء سابعة الثقبة" }, { id: 73, name: "سماء سابعة دلة" }];
const shop = { shop_name: "سماء سابعة الثقبة", address: "صناعية الثقبة" };
const ORG = "مؤسسة سماء السابعة التجارية";

describe("reportScope: ترويسة التقرير", () => {
  it("كل الفروع ⇒ اسم المنشأة بلا عنوان فرع", () => {
    expect(reportScope({ orgName: ORG, shop, branchId: null, branches })).toEqual({ name: ORG, address: null });
  });
  it("فرع محدد هو فرع المستخدم ⇒ اسمه وعنوانه", () => {
    expect(reportScope({ orgName: ORG, shop, branchId: 72, branches })).toEqual({ name: "سماء سابعة الثقبة", address: "صناعية الثقبة" });
  });
  it("فرع محدد آخر ⇒ اسمه بلا عنوان الفرع الحالي", () => {
    expect(reportScope({ orgName: ORG, shop, branchId: 73, branches })).toEqual({ name: "سماء سابعة دلة", address: null });
  });
  it("فرع واحد أو بلا قائمة فروع ⇒ السلوك القديم", () => {
    expect(reportScope({ orgName: ORG, shop, branchId: null, branches: [branches[0]] })).toEqual({ name: "سماء سابعة الثقبة", address: "صناعية الثقبة" });
    expect(reportScope({ orgName: ORG, shop: null, branchId: null, branches: undefined })).toEqual({ name: ORG, address: null });
  });
  it("فرع غير موجود في القائمة ⇒ السلوك القديم", () => {
    expect(reportScope({ orgName: ORG, shop, branchId: 999, branches }).name).toBe("سماء سابعة الثقبة");
  });
});
