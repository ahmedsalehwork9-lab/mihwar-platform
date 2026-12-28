import { describe, expect, it } from "vitest";
import { ENTRY_TYPE_FILTER_OPTS, ENTRY_TYPE_LABEL, ENTRY_TYPE_LABEL_EN, ENTRY_TYPE_OPTS, entryTypeLabel } from "./entryTypes";

describe("entryTypes", () => {
  it("لكل نوع اسم عربي وإنجليزي", () => {
    for (const k of ENTRY_TYPE_FILTER_OPTS) { expect(ENTRY_TYPE_LABEL[k], k).toBeTruthy(); expect(ENTRY_TYPE_LABEL_EN[k], k).toBeTruthy(); }
  });
  it("لا تكرار في الأنواع والأسماء متفرقة", () => {
    expect(new Set(ENTRY_TYPE_OPTS).size).toBe(ENTRY_TYPE_OPTS.length);
    const ar = ENTRY_TYPE_OPTS.map((k) => ENTRY_TYPE_LABEL[k]); expect(new Set(ar).size).toBe(ar.length);
  });
  it("الفلتر يضم كل أنواع القيود الموجودة فعلًا في قاعدة البيانات", () => {
    for (const k of ["general", "purchases", "sales", "opening", "payment", "receipt", "sales_return", "adjustment", "settlement", "payroll", "purchase_return", "prepaid", "depreciation", "stock_transfer"]) expect(ENTRY_TYPE_FILTER_OPTS).toContain(k);
  });
  it("الأنواع التي يقترحها النظام متاحة في النموذج", () => {
    expect(ENTRY_TYPE_OPTS).toContain("sales_return"); expect(ENTRY_TYPE_OPTS).toContain("purchase_return");
  });
  it("المولَّد من النظام يبقى خارج النموذج اليدوي", () => {
    expect(ENTRY_TYPE_OPTS).not.toContain("stock_transfer" as never); expect(ENTRY_TYPE_OPTS).not.toContain("reversal" as never);
  });
  it("اسم النوع: عربي، إنجليزي، وغير معروف بصيغة مقروءة", () => {
    expect(entryTypeLabel("sales_return", "ar")).toBe("مرتجع مبيعات");
    expect(entryTypeLabel("stock_transfer", "en")).toBe("Stock transfer");
    expect(entryTypeLabel("stock_issue", "en")).toBe("Goods issue"); expect(entryTypeLabel("stock_issue", "ar")).toBe("إخراج بضاعة"); expect(ENTRY_TYPE_FILTER_OPTS).toContain("stock_issue");
    expect(entryTypeLabel(null, "ar")).toBe("عام");
    expect(entryTypeLabel("some_new_kind", "en")).toBe("some new kind");
  });
  it("كل نوع يقترحه النظام موجود في قائمة النموذج (وإلا يُسقَط الاقتراح بصمت)", () => {
    for (const k of ["payment", "purchase_return", "purchases", "receipt", "sales", "sales_return"]) expect(ENTRY_TYPE_OPTS as string[]).toContain(k);
  });
});
