import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { localizeFile, localizeHtml, localizeText, trSeg } from "./cafeI18n";

const AR = /[ء-ي]/;
const src = readFileSync(new URL("./cafeExports.ts", import.meta.url), "utf-8").split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
// أجزاء تُركَّب في الكود إلى جمل كاملة (تُختبر في «الأنماط الديناميكية») وبقايا التعابير النمطية — لا تُعدّ نصوصًا مستقلة
const FRAGMENTS = new Set(["ارتفع", "انخفض", "تحسّن ", "تراجع ", " نقطة", "نسبة العمولة ", " و ", "الإجمالي (", "القيمة (", "صافي المبيعات ("]);
const literals = [...new Set([...src.matchAll(/"([^"\n]*[ء-ي][^"\n]*)"/g)].map((m) => m[1]).filter((x) => !/[<>$\\_]/.test(x) && x.length > 1 && !FRAGMENTS.has(x) && !x.startsWith(")")))];
const htmlText = [...new Set([...src.matchAll(/>([^<>$\n"]*[ء-ي][^<>$\n"]*)</g)].map((m) => m[1]))];

describe("تغطية الترجمة: كل نص عربي في cafeExports له مقابل", () => {
  it("استخرجنا نصوصًا فعلًا", () => { expect(literals.length).toBeGreaterThan(80); expect(htmlText.length).toBeGreaterThan(8); });
  it("النصوص المكتوبة بين علامات اقتباس", () => {
    const miss = literals.filter((x) => AR.test(trSeg(x)));
    expect(miss).toEqual([]);
  });
  it("نصوص الـ HTML الثابتة", () => {
    const miss = htmlText.filter((x) => AR.test(trSeg(x)));
    expect(miss).toEqual([]);
  });
});

describe("الأنماط الديناميكية", () => {
  const cases: [string, string][] = [
    ["الفترة: 2026-12-01 إلى 2026-12-23 — 2026/12/23", "Period: 2026-12-01 to 2026-12-23 — 2026/12/23"],
    ["الشهر: 2026-12 — 2026/12/23", "Month: 2026-12 — 2026/12/23"],
    ["تنبيه تغيّر أسعار الأصناف (3 صنف)", "Item price change alert (3 items)"],
    ["ارتفع 12.50 بنسبة 4.2%", "Up 12.50 (4.2%)"],
    ["انخفض 1.00 بنسبة 0.5%", "Down 1.00 (0.5%)"],
    ["تحسّن 2.1 نقطة", "Improved 2.1 pts"],
    ["نسبة العمولة 18%", "Commission rate 18%"],
    ["التقرير المالي الشهري — الفرع", "Monthly financial report — Branch"],
    ["منصة محور — MIHWAR B2B Marketplace", "Mihwar platform — MIHWAR B2B Marketplace"],
    ["فبراير 2026 و ديسمبر 2026 — 2026/12/23", "February 2026 & December 2026 — 2026/12/23"],
    ["تقرير المشتريات — فرع الرياض", "Purchases report — فرع الرياض"],
    ["المبيعات الشهرية الفعلية (صافي)", "Actual monthly sales (net)"],
    ["صافي المبيعات (فبراير 2026)", "Net sales (February 2026)"],
    ["الإجمالي (SAR)", "Total (SAR)"],
    ["— تحويل وارد (مكتمل/جزئي)", "— Transfers in (complete/partial)"],
  ];
  for (const [a, e] of cases) it(a, () => expect(trSeg(a)).toBe(e));
  it("المجموع مع نقطتين وفواصل", () => { expect(trSeg(" · أقل يوم: ")).toBe(" · Lowest day: "); expect(trSeg("أعلى يوم: ")).toBe("Highest day: "); });
});

describe("localizeHtml", () => {
  const html = `<div dir="rtl" style="text-align:right"><td style="text-align:left">الفرع</td><td>مورد الرياض</td><td>الإجمالي</td></div>`;
  it("العربية كما هي", () => expect(localizeHtml(html, true)).toBe(html));
  it("الإنجليزية: ترجمة العناوين وقلب الاتجاه ومحاذاة النص", () => {
    const o = localizeHtml(html, false);
    expect(o).toContain('dir="ltr"'); expect(o).not.toContain('dir="rtl"');
    expect(o).toContain("text-align:left\"><td style=\"text-align:right\">Branch"); // الخارجي صار يسارًا والداخلي يمينًا
    expect(o).toContain(">Branch<"); expect(o).toContain(">Total<");
  });
  it("لا يمسّ بيانات المستخدم (اسم مورد يحوي كلمة من القاموس)", () => {
    expect(localizeHtml("<td>الفرع الأول</td>", false)).toBe("<td>الفرع الأول</td>");
    expect(localizeHtml("<td>مورد الرياض</td>", false)).toBe("<td>مورد الرياض</td>");
  });
  it("الأرقام والرموز لا تتغير", () => { expect(localizeHtml("<td>1,234.50 SAR</td>", false)).toBe("<td>1,234.50 SAR</td>"); });
});

describe("نص عادي واسم ملف", () => {
  it("رسالة", () => { expect(localizeText("اختر فرعًا واحدًا على الأقل.", false)).toBe("Select at least one branch."); expect(localizeText("اختر فرعًا واحدًا على الأقل.", true)).toBe("اختر فرعًا واحدًا على الأقل."); });
  it("اسم الملف", () => {
    expect(localizeFile("تسوية_عدة_فروع_2026-12-01_2026-12-23", false)).toBe("reconciliation_multi_branches_2026-12-01_2026-12-23");
    expect(localizeFile("التقرير_المالي_فرع_2026-12", false)).toBe("financial_report_branch_2026-12");
    expect(localizeFile("مشتريات_فرع_a", true)).toBe("مشتريات_فرع_a");
  });
});
