import { describe, expect, it } from "vitest";
import { addressOf, buildHeader, forBranch, pickHq, type HdrShop } from "./printHeaderLogic";

const shops: HdrShop[] = [
  { id: 72, shop_name: "الثقبة", address: "صناعية الثقبة", city: "الخبر", phone: "051", is_active: true, shop_type: "branch", logo_url: "l72" },
  { id: 73, shop_name: "دلة", address: "32444 الدمام،صناعية دلة،عمر بن الخطاب", postal_code: "32444", building_number: "8372", street_name: "ش", district: "حي النور", city: "الدمام", phone: "052", is_active: true, shop_type: "branch", commercial_registration: "700" },
  { id: 77, shop_name: "المخزن", address: null, is_active: false, shop_type: "warehouse" },
];
const org = { name: "مجموعة سماء السابعة", legal_name: "مؤسسة سما السابعة التجارية", tax_number: "302173816500003" };

describe("ترويسة الطباعة", () => {
  it("addressOf: الحقل الحر ثم الوطني ثم null", () => {
    expect(addressOf({ address: " س " })).toBe("س");
    expect(addressOf({ address: "", street_name: "ش", building_number: "1", city: "ج" })).toBe("ش، 1، ج");
    expect(addressOf({ address: null })).toBeNull(); expect(addressOf(null)).toBeNull();
  });
  it("pickHq: المحدد صراحةً يغلب، وإلا الأكمل عنوانًا ولا يُختار مستودع", () => {
    expect(pickHq(shops, 72)?.id).toBe(72);
    expect(pickHq(shops, null)?.id).toBe(73);
    expect(pickHq(shops, 999)?.id).toBe(73);
    expect(pickHq([shops[2]], null)).toBeNull();
  });
  it("buildHeader: اسم المنشأة + عنوان المقر + رقم ضريبي من المنشأة", () => {
    const h = buildHeader(org, shops, 73);
    expect(h.shop_name).toBe("مجموعة سماء السابعة"); expect(h.address).toBe("32444 الدمام،صناعية دلة،عمر بن الخطاب");
    expect(h.tax_number).toBe("302173816500003"); expect(h.phone).toBe("052"); expect(h.commercial_registration).toBe("700");
    expect(h.logo_url).toBe("l72");
  });
  it("forBranch: الفرع المحدد يأخذ اسمه وعنوانه، وبدونه تبقى ترويسة المقر", () => {
    const h = buildHeader(org, shops, 73);
    const b = forBranch(h, "72"); expect(b.shop_name).toBe("الثقبة"); expect(b.address).toBe("صناعية الثقبة"); expect(b.phone).toBe("051");
    expect(forBranch(h, null).address).toBe(h.address);
    expect(forBranch(h, 555).address).toBe(h.address);
    expect(forBranch(null, 72)).toEqual({});
  });
});
