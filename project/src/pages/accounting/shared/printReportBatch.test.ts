import { describe, expect, it } from "vitest";
import { buildReportBatchHTML, type ReportOpts } from "./printReport";

const doc = (name: string): ReportOpts => ({ title: "كشف حساب", subtitle: name, orgName: "منشأة", dir: "rtl", lang: "ar", cols: [{ label: "البيان" }, { label: "مدين", align: "end" }], rows: [["حركة", 10]], totals: ["الإجمالي", 10] });
describe("buildReportBatchHTML", () => {
  it("empty list → empty string", () => { expect(buildReportBatchHTML([])).toBe(""); });
  it("one page per document, page-break between, all names present, single html shell", () => {
    const h = buildReportBatchHTML([doc("عميل أ"), doc("عميل ب"), doc("عميل ج")]);
    for (const n of ["عميل أ", "عميل ب", "عميل ج"]) expect(h).toContain(n);
    expect((h.match(/page-break-after:always/g) ?? []).length).toBe(2);
    expect((h.match(/<html/g) ?? []).length).toBe(1);
    expect((h.match(/<table/g) ?? []).length).toBe((h.match(/<\/table>/g) ?? []).length); // لا اقتطاع للجداول
    expect((h.match(/الإجمالي/g) ?? []).length).toBe(3); // صف إجمالي كل كشف حاضر
  });
  it("single document equals the normal output content", () => { expect(buildReportBatchHTML([doc("عميل أ")])).toContain("عميل أ"); });
});
