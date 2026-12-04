import { describe, it, expect } from "vitest";
import { buildReportHTML } from "./transferReportPrint";
import { reportTotals, toReportRows, type RawTransfer } from "./transferReport";

const raw: RawTransfer[] = [{ id: 1, no: 1, year: 2026, fromBranch: 1, toBranch: 2, fromName: "محور <A>", toName: "القاهرة", status: "received", sentAt: "2026-12-01T10:00:00Z",
  items: [{ code: "C1", name: "فلتر", qty: 2, received: 1, cost: 10 }] }];
describe("buildReportHTML", () => {
  const rows = toReportRows(raw);
  it("يطبع الصف والنقص ويهرّب HTML", () => {
    const h = buildReportHTML(rows, reportTotals(rows), { orgName: "م", from: "2026-12-01", to: "2026-12-04", currency: "SAR", lang: "ar" });
    expect(h).toContain("TR-2026-0001"); expect(h).toContain("محور &lt;A&gt;"); expect(h).not.toContain("<A>"); expect(h).toContain('dir="rtl"'); expect(h).toContain("20.00");
  });
  it("الإنجليزية LTR", () => {
    const h = buildReportHTML(rows, reportTotals(rows), { orgName: "O", from: "a", to: "b", currency: "SAR", lang: "en" });
    expect(h).toContain('dir="ltr"'); expect(h).toContain("Branch transfers report");
  });
});
