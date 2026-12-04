import { describe, expect, it } from "vitest";
import { buildSchema, cleanQuestion, extractJson, parseEnvelope, sanitizeReply, MAX_QUESTION, type SrcLite } from "./assistantLogic";

const srcs: SrcLite[] = [{ id: "sales", en: "Sales", ar: "المبيعات", fields: [
  { key: "branch", en: "Branch", ar: "الفرع", type: "category" }, { key: "date", en: "Date", ar: "التاريخ", type: "date" }, { key: "total", en: "Total", ar: "الإجمالي", type: "currency", measure: true } ] }];

describe("assistantLogic", () => {
  it("المخطط بلا بيانات", () => {
    const s = buildSchema(srcs);
    expect(s[0].fields.map((f) => f.key)).toEqual(["branch", "date", "total"]); expect(s[0].fields[2].measure).toBe(true);
    expect(JSON.stringify(s)).not.toMatch(/rows|value/);
  });
  it("تنظيف السؤال وقصه", () => {
    expect(cleanQuestion("  مبيعات   كل \n فرع ")).toBe("مبيعات كل فرع");
    expect(cleanQuestion("x".repeat(1000)).length).toBe(MAX_QUESTION);
  });
  it("استخراج JSON من سور markdown", () => {
    expect(extractJson("هنا:\n```json\n{\"a\":1}\n```")).toEqual({ a: 1 });
    expect(extractJson("لا شيء")).toBeNull(); expect(extractJson("{bad json}")).toBeNull();
  });
  it("رد صالح", () => {
    const r = sanitizeReply({ cfg: { srcId: "sales", chart: "column", dim: "branch", meas: "total", agg: "SUM", topN: 5 }, range: "month", explanation: "ok" }, srcs);
    expect(r?.cfg.chart).toBe("column"); expect(r?.cfg.topN).toBe(5); expect(r?.range).toBe("month");
  });
  it("حقل مختلق يُصلَح لا ينهار", () => {
    const r = sanitizeReply({ srcId: "sales", chart: "hologram", dim: "ghost", meas: "ghost", agg: "DROP" }, srcs);
    expect(r?.cfg.chart).toBe("bar"); expect(r?.cfg.dim).toBe("branch"); expect(r?.cfg.meas).toBe("total"); expect(r?.cfg.agg).toBe("SUM");
  });
  it("مصدر غير معروف يُرفض والنطاق المجهول يُتجاهل", () => {
    expect(sanitizeReply({ srcId: "secrets", chart: "bar" }, srcs)).toBeNull();
    expect(sanitizeReply({ srcId: "sales", range: "forever" }, srcs)?.range).toBeNull();
    expect(sanitizeReply(null, srcs)).toBeNull();
  });
  it("غلاف رد الدالة", () => {
    expect(parseEnvelope({ text: "```json\n{\"srcId\":\"sales\"}\n```" })).toEqual({ srcId: "sales" });
    expect(parseEnvelope("{\"a\":2}")).toEqual({ a: 2 });
    expect(parseEnvelope({ srcId: "sales" })).toEqual({ srcId: "sales" });
  });
});
