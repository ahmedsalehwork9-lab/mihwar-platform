import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// منع تكرار «Cannot access 'V' before initialization» في صفحة المشتريات (سوق التوريد):
// matchedSupplier يستعمل supplier داخل callback يُنفَّذ عند تحميل قائمة الموردين، فيجب أن يأتي بعد تعريف حالته.
describe("PurchasesPage initialization order", () => {
  const src = readFileSync(new URL("./PurchasesPage.tsx", import.meta.url), "utf8");
  it("declares the supplier state before matchedSupplier uses it", () => {
    const decl = src.indexOf('const [supplier, setSupplier] = useState("")');
    const use = src.indexOf("const matchedSupplier=");
    expect(decl).toBeGreaterThan(-1);
    expect(use).toBeGreaterThan(-1);
    expect(decl).toBeLessThan(use);
  });
});
