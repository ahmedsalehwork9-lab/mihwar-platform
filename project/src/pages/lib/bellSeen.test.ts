import { describe, expect, it } from "vitest";
import { alertKey, loadSeen, saveSeen, unseenKeys, type SeenStore } from "./bellSeen";

const mem = (): SeenStore & { m: Map<string, string> } => { const m = new Map<string, string>(); return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { m.set(k, v); } }; };

describe("bellSeen: جديد/مقروء لتنبيهات الجرس", () => {
  it("مفاتيح التنبيه: المنخفض يتغير بتغير الكمية، والنفاد والطلب ثابتان", () => {
    expect(alertKey("oos", 5)).toBe("oos-5"); expect(alertKey("po", 9)).toBe("po-9");
    expect(alertKey("ls", 3, 4)).not.toBe(alertKey("ls", 3, 2));
  });
  it("بلا محفوظ: كل التنبيهات جديدة، وبعد الحفظ لا جديد", () => {
    const s = mem(); const keys = ["oos-1", "oos-2", "po-7"];
    expect(unseenKeys(keys, loadSeen("u1:72", s))).toEqual(keys);
    saveSeen("u1:72", keys, s);
    expect(unseenKeys(keys, loadSeen("u1:72", s))).toEqual([]);
  });
  it("تنبيه جديد بعد الحفظ يظهر وحده", () => {
    const s = mem(); saveSeen("u", ["oos-1"], s);
    expect(unseenKeys(["oos-1", "oos-2"], loadSeen("u", s))).toEqual(["oos-2"]);
  });
  it("الحفظ يستبدل المجموعة: ما زال (رُدَّ مخزونه) ثم عاد يُعدّ جديدًا", () => {
    const s = mem(); saveSeen("u", ["oos-1", "oos-2"], s);
    saveSeen("u", ["oos-2"], s);
    expect(unseenKeys(["oos-1", "oos-2"], loadSeen("u", s))).toEqual(["oos-1"]);
  });
  it("نطاقان منفصلان لا يتداخلان", () => {
    const s = mem(); saveSeen("a", ["oos-1"], s);
    expect(unseenKeys(["oos-1"], loadSeen("b", s))).toEqual(["oos-1"]);
  });
  it("محتوى تالف أو تخزين معطوب: مجموعة فارغة بلا أخطاء", () => {
    const s = mem(); s.setItem("mihwar.bell.seen.v1:x", "{bad"); expect(loadSeen("x", s).size).toBe(0);
    s.setItem("mihwar.bell.seen.v1:y", JSON.stringify({ a: 1 })); expect(loadSeen("y", s).size).toBe(0);
    expect(() => saveSeen("z", ["a"], { getItem: () => null, setItem: () => { throw new Error("quota"); } })).not.toThrow();
  });
});
