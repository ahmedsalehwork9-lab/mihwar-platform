import { describe, expect, it, vi } from "vitest";
vi.mock("../lib/supabase", () => ({ supabase: {} }));
import { cleanQuestion, sanitizeReply, MAX_QUESTION } from "./assistantLogic";
import { SOURCES } from "./builderSources";
import { norm, parseQuestion } from "./localAssistant";

const ask = (q: string, lang: "ar" | "en" = "ar") => parseQuestion(q, SOURCES, lang);

describe("assistant (local)", () => {
  it("تنظيف السؤال وقصه", () => {
    expect(cleanQuestion("  مبيعات   كل \n فرع ")).toBe("مبيعات كل فرع");
    expect(cleanQuestion("x".repeat(1000)).length).toBe(MAX_QUESTION);
  });
  it("تطبيع عربي وأرقام هندية", () => { expect(norm("أعلى ٥ فروع")).toBe("اعلي 5 فروع"); });
  it("مبيعات كل فرع هذا الشهر بأعمدة", () => {
    const r = ask("مبيعات كل فرع هذا الشهر برسم أعمدة");
    expect(r?.cfg.srcId).toBe("sales"); expect(r?.cfg.dim).toBe("branch"); expect(r?.cfg.chart).toBe("column"); expect(r?.range).toBe("month"); expect(r?.cfg.meas).toBe("total");
  });
  it("اتجاه شهري → خط على التاريخ", () => {
    const r = ask("اتجاه المبيعات شهريا");
    expect(r?.cfg.chart).toBe("line"); expect(r?.cfg.dim).toBe("date"); expect(r?.cfg.dateGroup).toBe("month");
  });
  it("أعلى 5 عملاء", () => {
    const r = ask("اعلى ٥ عملاء بالمبيعات");
    expect(r?.cfg.dim).toBe("customer"); expect(r?.cfg.topN).toBe(5); expect(r?.cfg.sortDir).toBe("desc");
  });
  it("الأكثر مبيعًا من الأصناف", () => {
    const r = ask("اكثر 10 اصناف مبيعا بالكمية");
    expect(r?.cfg.srcId).toBe("sales_items"); expect(r?.cfg.dim).toBe("product"); expect(r?.cfg.meas).toBe("qty"); expect(r?.cfg.topN).toBe(10);
  });
  it("إجمالي بلا تقسيم → مؤشر", () => {
    const r = ask("إجمالي المشتريات هذه السنة");
    expect(r?.cfg.srcId).toBe("purchases"); expect(r?.cfg.chart).toBe("kpi"); expect(r?.cfg.dim).toBe(""); expect(r?.range).toBe("year");
  });
  it("عدد الفواتير → COUNT", () => {
    const r = ask("عدد فواتير المبيعات لكل فرع");
    expect(r?.cfg.meas).toBe("__count"); expect(r?.cfg.agg).toBe("COUNT"); expect(r?.cfg.dim).toBe("branch");
  });
  it("متوسط + دائري + الشهر الماضي", () => {
    const r = ask("متوسط المشتريات لكل مورد دائري الشهر الماضي");
    expect(r?.cfg.agg).toBe("AVG"); expect(r?.cfg.dim).toBe("supplier"); expect(r?.cfg.chart).toBe("pie"); expect(r?.range).toBe("prev_month");
  });
  it("إنجليزي", () => {
    const r = ask("total sales by branch as column chart last month", "en");
    expect(r?.cfg.dim).toBe("branch"); expect(r?.cfg.chart).toBe("column"); expect(r?.range).toBe("prev_month"); expect(r?.explanation).toMatch(/Source/);
  });
  it("مخزون حسب التصنيف", () => {
    const r = ask("قيمة المخزون حسب التصنيف");
    expect(r?.cfg.srcId).toBe("inventory"); expect(r?.cfg.dim).toBe("category"); expect(r?.cfg.meas).toBe("value");
  });
  it("مصروفات حسب الحساب", () => {
    const r = ask("المصروفات حسب الحساب");
    expect(r?.cfg.srcId).toBe("expenses"); expect(r?.cfg.dim).toBe("account");
  });
  it("سؤال غير مفهوم أو فارغ", () => {
    expect(ask("ما هو لون السماء")).toBeNull(); expect(ask("   ")).toBeNull();
  });
  it("sanitizeReply يرفض مصدرًا مجهولًا", () => {
    expect(sanitizeReply({ srcId: "secrets" }, SOURCES)).toBeNull(); expect(sanitizeReply(null, SOURCES)).toBeNull();
  });
});
