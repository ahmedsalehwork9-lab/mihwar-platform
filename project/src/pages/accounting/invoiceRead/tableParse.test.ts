import { describe, expect, it } from "vitest";
import fx from "./fixtures/synthPdf.cells.json";
import { locateNumber, locateText, numOf, parseItems, type Cell } from "./tableParse";

const cells = fx as Cell[];
const mk = (t: string, x: number, y: number, w = 0.05, page = 1): Cell => ({ t, x0: x, x1: x + w, y0: y, y1: y + 0.01, page });

describe("tableParse — جدول بنود الفاتورة", () => {
  it("numOf يقبل الأرقام الهندية وفواصل الآلاف ويرفض النصوص", () => {
    expect(numOf("1,231.65000")).toBe(1231.65); expect(numOf("١٢٠٧٥")).toBe(12075); expect(numOf("12 ab")).toBeNull(); expect(numOf("")).toBeNull();
  });
  it("PDF حقيقي بتخطيط RTL: بندان بكمية وسعر وضريبة صحيحة", () => {
    const r = parseItems(cells);
    expect(r.items).toHaveLength(2);
    const [a, b] = r.items;
    expect(a).toMatchObject({ qty: 12075, unitPrice: 0.68, taxable: 8211, vatRatePct: 15, vat: 1231.65, total: 9442.65, check: "all" });
    expect(b).toMatchObject({ qty: 6, unitPrice: 600, taxable: 3600, vatRatePct: 15, vat: 540, total: 4140, check: "all" });
    expect(a!.description).toContain("Round can"); expect(a!.description).toContain("350 ml"); expect(b!.description).toBe("Cliche");
    expect(a!.description).not.toContain("Total");
  });
  it("صفوف الإجماليات لا تصبح بنودًا ولا تلوّث وصف آخر بند", () => {
    const r = parseItems(cells);
    expect(r.items.every((x) => !/Taxable|Invoice|Amount Due/i.test(x.description))).toBe(true);
  });
  it("مربّع كل بند يقع داخل الصفحة ويغطي صف الأرقام والوصف", () => {
    const r = parseItems(cells);
    for (const it of r.items) { expect(it.box).not.toBeNull(); const bx = it.box!; expect(bx.x0).toBeGreaterThanOrEqual(0); expect(bx.x1).toBeLessThanOrEqual(1); expect(bx.y1).toBeGreaterThan(bx.y0); }
    expect(r.items[0]!.box!.y0).toBeLessThan(r.items[1]!.box!.y0);
  });
  it("تحديد مواضع الإجماليات والنص في المستند", () => {
    const r = parseItems(cells);
    const tot = locateNumber(cells, 13582.65, { belowPage: r.lastRowBottom!.page, belowY: r.lastRowBottom!.y0 });
    expect(tot).not.toBeNull(); expect(tot!.y0).toBeGreaterThan(r.lastRowBottom!.y0);
    expect(locateNumber(cells, 999999)).toBeNull();
    expect(locateText(cells, "INV/2026/00996")).not.toBeNull(); expect(locateText(cells, "zz")).toBeNull();
  });
  it("تخطيط LTR بخصم وسعر وكمية صحيحين: الكمية من عمود العنوان", () => {
    const c: Cell[] = [mk("Qty", 0.3, 0.2), mk("Unit price", 0.45, 0.2), mk("Net", 0.6, 0.2), mk("VAT %", 0.7, 0.2), mk("VAT", 0.8, 0.2), mk("Total", 0.9, 0.2),
      mk("Brake pad set", 0.05, 0.25, 0.2), mk("1000", 0.3, 0.25), mk("5.00", 0.45, 0.25), mk("5,000.00", 0.6, 0.25), mk("15%", 0.7, 0.25), mk("750.00", 0.8, 0.25), mk("5,750.00", 0.9, 0.25)];
    const r = parseItems(c);
    expect(r.items).toHaveLength(1); expect(r.items[0]).toMatchObject({ qty: 1000, unitPrice: 5, taxable: 5000, vat: 750, total: 5750, check: "all" });
  });
  it("خصم على السطر: الخاضع = الكمية×السعر − الخصم", () => {
    const c: Cell[] = [mk("Qty", 0.3, 0.2), mk("Price", 0.45, 0.2), mk("Item A", 0.05, 0.25, 0.2), mk("10", 0.3, 0.25), mk("20.00", 0.45, 0.25), mk("20.00", 0.55, 0.25), mk("180.00", 0.65, 0.25), mk("15", 0.75, 0.25), mk("27.00", 0.8, 0.25), mk("207.00", 0.9, 0.25)];
    const r = parseItems(c);
    expect(r.items).toHaveLength(1); expect(r.items[0]).toMatchObject({ qty: 10, unitPrice: 20, discount: 20, taxable: 180, total: 207 });
  });
  it("بندان في صفحتين مختلفتين، وصف متعدد الأسطر", () => {
    const c: Cell[] = [mk("Qty", 0.3, 0.1), mk("Price", 0.45, 0.1),
      mk("Oil filter", 0.05, 0.15, 0.2, 1), mk("OEM 8-9437", 0.05, 0.165, 0.2, 1), mk("2", 0.3, 0.157, 0.05, 1), mk("50.00", 0.45, 0.157, 0.05, 1), mk("100.00", 0.6, 0.157, 0.05, 1), mk("15", 0.7, 0.157, 0.05, 1), mk("15.00", 0.8, 0.157, 0.05, 1), mk("115.00", 0.9, 0.157, 0.05, 1),
      mk("Air filter", 0.05, 0.1, 0.2, 2), mk("3", 0.3, 0.1, 0.05, 2), mk("10.00", 0.45, 0.1, 0.05, 2), mk("30.00", 0.6, 0.1, 0.05, 2), mk("15", 0.7, 0.1, 0.05, 2), mk("4.50", 0.8, 0.1, 0.05, 2), mk("34.50", 0.9, 0.1, 0.05, 2)];
    const r = parseItems(c);
    expect(r.items.map((x) => x.qty)).toEqual([2, 3]); expect(r.items[0]!.description).toBe("Oil filter OEM 8-9437"); expect(r.items[1]!.box!.page).toBe(2);
  });
  it("نص بلا جدول أو أرقام غير متسقة لا يُنتج بنودًا", () => {
    expect(parseItems([mk("Hello", 0.1, 0.1), mk("12", 0.2, 0.1), mk("13", 0.3, 0.1), mk("99", 0.4, 0.1)]).items).toEqual([]);
    expect(parseItems([]).items).toEqual([]);
  });
});
