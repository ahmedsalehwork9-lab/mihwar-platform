// حارس الوضع الفاتح: أي نص بلون فاتح (درجة 50–300) في المصادر يجب أن يكون له قاعدة html.light في ملفات الأنماط،
// وإلا يظهر باهتًا على الخلفيات الفاتحة (حالة لافتة الأرصدة الافتتاحية: text-violet-100).
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = join(__dirname, "..", "..");
const walk = (d: string, out: string[] = []): string[] => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p, out); else if (p.endsWith(".tsx")) out.push(p); } return out; };
const css = readdirSync(__dirname).filter((f) => f.endsWith(".css")).map((f) => readFileSync(join(__dirname, f), "utf8")).join("\n");
const RX = /\btext-(violet|indigo|sky|teal|cyan|rose|pink|orange|yellow|lime|green|emerald|amber|red|blue|fuchsia|purple)-(50|100|200|300)(\/\d+)?(?![\w-])/g;

describe("الوضع الفاتح: تغطية النصوص الفاتحة", () => {
  it("لكل نص فاتح مستعمل قاعدة html.light", () => {
    const used = new Set<string>();
    for (const f of walk(SRC)) { if (f.endsWith(".test.tsx")) continue; for (const m of readFileSync(f, "utf8").matchAll(RX)) used.add(m[0]); }
    const missing = [...used].filter((c) => !css.includes(`.${c.replace("/", "\\/")}`)).sort();
    expect(missing).toEqual([]);
  });
});
