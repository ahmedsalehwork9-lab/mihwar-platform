import { describe, it, expect } from "vitest";
import { buildSchedule, dueItems, endOfMonthPlus, groupByDate, shiftAfterSkip, summarize, totalOf, validatePrepaid, type PrepaidLike, type PrepaidPeriod } from "./prepaidLogic";

const sum = (p: PrepaidPeriod[]) => Math.round(p.reduce((s, x) => s + x.amount * 100, 0)) / 100;
const PP = (id: number, over: Partial<PrepaidLike> = {}): PrepaidLike => ({ id, name: `p${id}`, total_amount: 1200, start_date: "2026-12-03", months: 12, prepaid_account_id: 1105, expense_account_id: 5201, branch_id: null, is_active: true, ...over });

describe("endOfMonthPlus", () => {
  it("آخر يوم في الشهر وعبور السنة وفبراير الكبيس", () => {
    expect(endOfMonthPlus("2026-12-03", 0)).toBe("2026-12-31");
    expect(endOfMonthPlus("2026-12-03", 1)).toBe("2027-01-31");
    expect(endOfMonthPlus("2027-01-31", 1)).toBe("2027-02-28");
    expect(endOfMonthPlus("2027-12-15", 2)).toBe("2028-02-29");
  });
});

describe("buildSchedule", () => {
  it("قابل للقسمة: أقساط متساوية ومجموعها = المبلغ", () => {
    const s = buildSchedule(1200, "2026-12-03", 12);
    expect(s).toHaveLength(12); expect(s.every((p) => p.amount === 100)).toBe(true); expect(sum(s)).toBe(1200);
    expect(s[0].due_date).toBe("2026-12-31"); expect(s[11].due_date).toBe("2027-11-30");
  });
  it("غير قابل للقسمة: 1000 على 3 أشهر والباقي على آخر قسط", () => {
    const s = buildSchedule(1000, "2026-12-01", 3);
    expect(s.map((p) => p.amount)).toEqual([333.33, 333.33, 333.34]); expect(sum(s)).toBe(1000);
  });
  it("لا يتجاوز المبلغ الكلي أبدًا لأي عدد أشهر", () => {
    for (const [t, m] of [[100, 7], [0.1, 3], [99999.99, 11], [5, 120]] as const) { const s = buildSchedule(t, "2026-01-15", m); expect(sum(s)).toBe(Math.round(t * 100) / 100); expect(s.every((p) => p.amount >= 0)).toBe(true); }
  });
  it("مدخلات غير صالحة تُرجع جدولًا فارغًا", () => {
    expect(buildSchedule(0, "2026-12-03", 3)).toEqual([]); expect(buildSchedule(100, "bad", 3)).toEqual([]); expect(buildSchedule(100, "2026-12-03", 0)).toEqual([]);
  });
});

describe("validatePrepaid", () => {
  const ok = { name: "إيجار سنوي", total: 1200, start_date: "2026-12-03", months: 12, prepaid_account_id: 1105, expense_account_id: 5201 };
  it("يقبل الصالح ويرفض الأخطاء", () => {
    expect(validatePrepaid(ok)).toBeNull();
    expect(validatePrepaid({ ...ok, name: " " })).toBe("name"); expect(validatePrepaid({ ...ok, total: 0 })).toBe("total");
    expect(validatePrepaid({ ...ok, months: 0 })).toBe("months"); expect(validatePrepaid({ ...ok, months: 121 })).toBe("months");
    expect(validatePrepaid({ ...ok, prepaid_account_id: null })).toBe("prepaid_acc"); expect(validatePrepaid({ ...ok, expense_account_id: 1105 })).toBe("same_acc");
    expect(validatePrepaid({ ...ok, total: 0.02, months: 5 })).toBe("too_small");
  });
});

describe("المستحق والتجميع ومنع الازدواج", () => {
  const periods = buildSchedule(1200, "2026-10-10", 6); // ٣١ أكتوبر … ٣١ مارس
  it("المستحق حتى تاريخ يشمل الأقساط غير المُرحَّلة فقط", () => {
    const s = summarize(periods, "2026-12-03"); expect(s.dueCount).toBe(2); expect(s.due).toBe(400); expect(s.nextDue).toBe("2026-12-31");
    const posted = periods.map((p, i) => (i === 0 ? { ...p, entry_id: 9 } : p));
    const s2 = summarize(posted, "2026-12-03"); expect(s2.dueCount).toBe(1); expect(s2.posted).toBe(200); expect(s2.remaining).toBe(1000);
  });
  it("القسط المُرحَّل لا يظهر مستحقًا مرة ثانية، والسجل الموقوف لا يُرحَّل", () => {
    const all = [{ prepaid: PP(1), periods: periods.map((p) => ({ ...p, entry_id: 5 })) }, { prepaid: PP(2, { is_active: false }), periods }];
    expect(dueItems(all, "2027-12-31")).toEqual([]);
  });
  it("قيد واحد لكل تاريخ: سجلان في نفس الشهر يجتمعان", () => {
    const a = { prepaid: PP(1), periods: buildSchedule(300, "2026-11-01", 3) }; const b = { prepaid: PP(2), periods: buildSchedule(600, "2026-11-20", 3) };
    const items = dueItems([a, b], "2026-12-31"); const g = groupByDate(items);
    expect(g.map((x) => x.date)).toEqual(["2026-11-30", "2026-12-31"]);
    expect(g[0].items).toHaveLength(2); expect(g[0].total).toBe(300); expect(totalOf(items)).toBe(600);
  });
  it("اكتمال التوزيع", () => { expect(summarize(periods.map((p) => ({ ...p, entry_id: 1 })), "2030-01-01").done).toBe(true); });
});

describe("استثناء الأشهر", () => {
  it("يتخطى الأشهر المستثناة ويُبقي عدد الأقساط والمجموع", () => {
    const s = buildSchedule(1200, "2026-12-03", 6, ["2027-02", "2027-04"]);
    expect(s.map((p) => p.due_date)).toEqual(["2026-12-31", "2027-01-31", "2027-03-31", "2027-05-31", "2027-06-30", "2027-07-31"]);
    expect(s).toHaveLength(6); expect(sum(s)).toBe(1200); expect(s.map((p) => p.period_no)).toEqual([1, 2, 3, 4, 5, 6]);
  });
  it("استثناء الشهر الأول يؤجّل البداية", () => {
    expect(buildSchedule(300, "2026-12-03", 3, ["2026-12"]).map((p) => p.due_date)).toEqual(["2027-01-31", "2027-02-28", "2027-03-31"]);
  });
  it("استثناء شهر من كل سنة (*-MM) عبر أكثر من سنة", () => {
    const s = buildSchedule(1400, "2026-06-01", 14, ["*-07"]);
    expect(s.some((p) => p.due_date.slice(5, 7) === "07")).toBe(false); expect(s).toHaveLength(14); expect(sum(s)).toBe(1400);
    expect(s[0].due_date).toBe("2026-06-30"); expect(s[1].due_date).toBe("2026-08-31");
  });
  it("لا استثناء = السلوك السابق، واستثناءات غير صالحة تُتجاهل في الحساب", () => {
    expect(buildSchedule(1200, "2026-12-03", 12, [])).toEqual(buildSchedule(1200, "2026-12-03", 12));
    expect(buildSchedule(300, "2026-12-03", 3, ["bad", "2026-13"])).toEqual(buildSchedule(300, "2026-12-03", 3));
  });
  it("رفض استثناء كل الأشهر أو شهر قبل البداية أو صيغة خاطئة", () => {
    const ok = { name: "تأمين", total: 1200, start_date: "2026-12-03", months: 6, prepaid_account_id: 1105, expense_account_id: 5201 };
    expect(validatePrepaid({ ...ok, excluded_months: ["2027-02"] })).toBeNull();
    expect(validatePrepaid({ ...ok, excluded_months: ["2026-10"] })).toBe("excluded_range");
    expect(validatePrepaid({ ...ok, excluded_months: ["x"] })).toBe("excluded_bad");
    const all = Array.from({ length: 12 }, (_, i) => `*-${String(i + 1).padStart(2, "0")}`);
    expect(validatePrepaid({ ...ok, excluded_months: all })).toBe("excluded_range");
  });
  it("تخطي قسط قادم يزيح غير المُرحَّل فقط ولا يمس المُرحَّل", () => {
    const base = buildSchedule(600, "2026-10-01", 6).map((p, i) => ({ ...p, id: 100 + i, entry_id: i < 2 ? 7 : null })); // أكتوبر…مارس، أول قسطين مُرحَّلان
    const moved = shiftAfterSkip(base, 3, []);
    expect(moved).not.toBeNull(); expect(moved!.map((m) => m.period_no)).toEqual([3, 4, 5, 6]);
    expect(moved!.map((m) => m.due_date)).toEqual(["2027-01-31", "2027-02-28", "2027-03-31", "2027-04-30"]);
  });
  it("لا يتخطى قسطًا مُرحَّلًا، ويتجاوز الأشهر المستثناة عند الإزاحة", () => {
    const base = buildSchedule(300, "2026-10-01", 3).map((p, i) => ({ ...p, id: i + 1, entry_id: i === 0 ? 9 : null }));
    expect(shiftAfterSkip(base, 1, [])).toBeNull();
    expect(shiftAfterSkip(base, 2, ["2026-12"])!.map((m) => m.due_date)).toEqual(["2027-01-31", "2027-02-28"]);
  });
});
