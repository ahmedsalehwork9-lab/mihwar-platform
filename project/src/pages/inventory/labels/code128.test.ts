import { describe, expect, it } from "vitest";
import { code128Modules, code128Svg, code128Values, encodable, withChecksum } from "./code128";

describe("Code128", () => {
  it("قيم B والمجموع الاختباري (مثال A)", () => { expect(withChecksum(code128Values("A"))).toEqual([104, 33, 34]); });
  it("أرقام زوجية → المجموعة C، وغير ذلك B", () => {
    expect(code128Values("1234")).toEqual([105, 12, 34]); expect(code128Values("123")[0]).toBe(104); expect(code128Values("12")[0]).toBe(104);
  });
  it("الوحدات: 11 لكل رمز + إيقاف 13، وتبدأ بنمط البداية", () => {
    const m = code128Modules("A"); expect(m.length).toBe(11 * 3 + 13); expect(m.startsWith("11010010000")).toBe(true); expect(m.endsWith("1100011101011")).toBe(true);
  });
  it("يطابق مكتبة مرجعية (python-barcode) حرفيًّا", () => {
    expect(code128Modules("ABC-123")).toBe("1101001000010100011000100010110001000100011010011011100100111001101100111001011001011100101100001001100011101011");
    expect(code128Modules("123456")).toBe("11010011100101100111001000101100011100010110100011011101100011101011");
  });
  it("رقم فردي الطول يُرمَّز B بطول متوقع", () => { expect(code128Modules("2000000000015").length).toBe(11 * (1 + 13 + 1) + 13); });
  it("SVG وفحص النص", () => {
    expect(code128Svg("AB-123")).toContain("<svg"); expect(encodable("")).toBe(false); expect(encodable("عربي")).toBe(false); expect(() => code128Svg("عربي")).toThrow();
  });
});
