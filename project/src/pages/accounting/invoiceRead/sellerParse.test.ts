import { describe, expect, it } from "vitest";
import { findSeller, vatNumbers } from "./sellerParse";
import type { Cell } from "./tableParse";

const c = (t: string, x0: number, y0: number, w = 0.2): Cell => ({ t, x0, x1: x0 + w, y0, y1: y0 + 0.01, page: 1 });
// تخطيط فاتورة ضريبية: عمود المشتري (يسار) وعمود البائع (يمين)
const cells: Cell[] = [c("Seller", 0.6, 0.30, 0.3), c("Buyer", 0.1, 0.30, 0.3), c("سما الألوان للدعاية والاعلان", 0.6, 0.33, 0.3), c("مؤسسة او اس ام للخدمات التسويقية", 0.1, 0.33, 0.3),
  c("Building Number", 0.6, 0.36, 0.3), c("311313861500003", 0.6, 0.50, 0.3), c("315089746600003", 0.1, 0.50, 0.3)];

describe("sellerParse", () => {
  it("أرقام ضريبية: 15 رقمًا بين 3 و3 فقط، مع الأرقام الهندية", () => {
    expect(vatNumbers("VAT 311313861500003 x 123")).toEqual(["311313861500003"]); expect(vatNumbers("٣١١٣١٣٨٦١٥٠٠٠٠٣")).toEqual(["311313861500003"]); expect(vatNumbers("411313861500003")).toEqual([]);
  });
  it("يستبعد رقم منشأتنا ويأخذ اسم البائع من عموده", () => {
    expect(findSeller(cells, "", "315089746600003")).toEqual({ name: "سما الألوان للدعاية والاعلان", vat: "311313861500003" });
  });
  it("رقمان وبلا رقم منشأتنا: لا تخمين", () => { expect(findSeller(cells, "", null)).toBeNull(); });
  it("رقم واحد فقط يُقبل حتى بلا رقم منشأتنا؛ ولا اسم إن لم يُوجد عمود", () => {
    expect(findSeller([c("311313861500003", 0.5, 0.5)], "", null)).toEqual({ name: "", vat: "311313861500003" }); expect(findSeller([], "no vat", null)).toBeNull();
  });
});
