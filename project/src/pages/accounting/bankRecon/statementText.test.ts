import { describe, expect, it } from "vitest";
import { parseStatementText } from "./statementText";

describe("parseStatementText", () => {
  it("يستنتج الإشارة من تغيّر الرصيد المتسلسل", () => {
    const t = ["01/12/2026 افتتاحي 10,000.00 10,000.00", "02/12/2026 تحويل وارد 2,500.00 12,500.00", "03/12/2026 مورد 1,200.50 11,299.50", "04/12/2026 شراء 99.50 11,200.00"].join("\n");
    const r = parseStatementText(t);
    expect(r.lines.map((l) => l.amount)).toEqual([10000, 2500, -1200.5, -99.5]);
    expect(r.chainBroken).toBe(0);
  });
  it("كشف الأحدث أولًا يُعاد ترتيبه زمنيًا", () => {
    const t = ["2026-12-03 سحب 100.00 900.00", "2026-12-02 إيداع 500.00 1,000.00", "2026-12-01 إيداع 500.00 500.00"].join("\n");
    const r = parseStatementText(t);
    expect(r.lines.map((l) => l.date)).toEqual(["2026-12-01", "2026-12-02", "2026-12-03"]);
    expect(r.lines.map((l) => l.amount)).toEqual([500, 500, -100]);
  });
  it("بلا رصيد: الإشارة من كلمات البيان، والمجهول يُعدّ غير مؤكد", () => {
    const r = parseStatementText(["01/12/2026 رسوم بنكية 15.00", "02/12/2026 إيداع نقدي 300.00", "03/12/2026 عملية 40.00"].join("\n"));
    expect(r.lines.map((l) => l.amount)).toEqual([-15, 300, 40]);
    expect(r.uncertain).toBe(1);
  });
  it("الأرقام العربية والقوسان السالبان، وعكس الإشارة", () => {
    const r = parseStatementText("٠١/١٢/٢٠٢٦ دفعة (١٬٢٠٠.٠٠)");
    expect(r.lines[0].amount).toBe(-1200);
    expect(parseStatementText("01/12/2026 إيداع 50.00", true).lines[0].amount).toBe(-50);
  });
  it("يتجاهل الأسطر بلا تاريخ ويُبلغ عن كسر السلسلة", () => {
    const r = parseStatementText(["كشف حساب رقم 123", "01/12/2026 إيداع 100.00 100.00", "02/12/2026 سحب 30.00 90.00"].join("\n"));
    expect(r.lines).toHaveLength(2); expect(r.chainBroken).toBe(1);
    expect(parseStatementText("لا شيء هنا").error).toBe("NO_LINES");
  });
});
