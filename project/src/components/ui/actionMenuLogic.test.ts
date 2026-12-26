import { describe, expect, it } from "vitest";
import { flatItems, menuTop, stepIndex, visibleGroups, type ActionGroup } from "./actionMenuLogic";

const f = () => undefined;
const groups: ActionGroup[] = [
  { id: "io", title: "استيراد وتصدير", items: [{ id: "imp", label: "استيراد", onSelect: f, hidden: true }, { id: "exp", label: "تصدير", onSelect: f }] },
  { id: "ops", title: "عمليات", items: [{ id: "a", label: "أ", onSelect: f, hidden: true }] },
  { id: "rep", title: "تقارير", items: [{ id: "m", label: "حركة", onSelect: f }, { id: "p", label: "هامش", onSelect: f, tone: "amber" }] },
];

describe("actionMenuLogic", () => {
  it("يخفي العناصر المخفية والمجموعات الفارغة ويحفظ الترتيب", () => {
    const v = visibleGroups(groups);
    expect(v.map((g) => g.id)).toEqual(["io", "rep"]);
    expect(flatItems(v).map((i) => i.id)).toEqual(["exp", "m", "p"]);
  });
  it("كل شيء مخفي ⇒ لا مجموعات (لا يُرسم الزر)", () => {
    expect(visibleGroups([{ id: "x", title: "x", items: [{ id: "1", label: "1", onSelect: f, hidden: true }] }])).toEqual([]);
  });
  it("التنقل بالأسهم يدور في الاتجاهين", () => {
    expect(stepIndex(2, 3, 1)).toBe(0); expect(stepIndex(0, 3, -1)).toBe(2); expect(stepIndex(1, 3, 1)).toBe(2); expect(stepIndex(0, 0, 1)).toBe(0);
  });
  it("الموضع: أسفل الزر إن اتسع، وإلا ينقلب للأعلى دون أن يخرج من الشاشة", () => {
    expect(menuTop(100, 130, 200, 900)).toBe(134);
    expect(menuTop(700, 730, 200, 800)).toBe(496);
    expect(menuTop(50, 80, 700, 600)).toBe(8);
  });
});
