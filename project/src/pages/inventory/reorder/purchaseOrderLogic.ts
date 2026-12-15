// =============================================================
// purchaseOrderLogic.ts — أمر شراء مجمَّع من اقتراحات إعادة الطلب (دوال نقية).
// يجمع كمية الشراء لكل صنف عبر الفروع، ويولّد نصًا جاهزًا للواتساب وصفوف Excel. لا يكتب في القاعدة.
// =============================================================
import type { Suggestion } from "./reorderLogic";

export type POLine = { code: string; name: string; qty: number; cost: number; value: number; branches: { branchId: number; qty: number }[] };
const r2 = (n: number): number => Math.round((Number(n) || 0) * 100) / 100;
const r3 = (n: number): number => Math.round((Number(n) || 0) * 1000) / 1000;

/** تجميع بالكود: مجموع buyQty عبر الفروع، والتكلفة = متوسط مرجّح بالكمية */
export function buildPOLines(sugs: Suggestion[]): POLine[] {
  const m = new Map<string, POLine & { costSum: number }>();
  for (const s of sugs) {
    if (!(s.buyQty > 0)) continue;
    const key = s.code.trim().toLowerCase() || `#${s.productId}`;
    const cur = m.get(key) ?? { code: s.code, name: s.name, qty: 0, cost: 0, value: 0, branches: [], costSum: 0 };
    cur.qty = r3(cur.qty + s.buyQty); cur.costSum += (Number(s.cost) || 0) * s.buyQty;
    cur.branches.push({ branchId: s.branchId, qty: r3(s.buyQty) }); m.set(key, cur);
  }
  return [...m.values()].map(({ costSum, ...l }) => { const cost = l.qty > 0 ? r2(costSum / l.qty) : 0; return { ...l, cost, value: r2(cost * l.qty) }; })
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** تعديل كمية سطر يدويًا (تُعاد قيمته). كمية غير صالحة أو ≤ 0 تُرجع null (السطر يُستبعد) */
export function withQty(l: POLine, qty: unknown): POLine | null {
  const q = r3(Number(qty)); if (!Number.isFinite(q) || q <= 0) return null;
  return { ...l, qty: q, value: r2(l.cost * q) };
}

export const poTotals = (lines: POLine[]): { items: number; qty: number; value: number } => ({ items: lines.length, qty: r3(lines.reduce((a, l) => a + l.qty, 0)), value: r2(lines.reduce((a, l) => a + l.value, 0)) });

export type POHeader = { supplier: string; date: string; orgName: string; notes: string };
const money = (n: number): string => n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** نص جاهز للإرسال (واتساب/رسالة): سطر لكل صنف بدون الأسعار الداخلية (التكلفة سرّية عن المورد؟ تُعرض فقط عند includePrices) */
export function poText(lines: POLine[], h: POHeader, lang: "ar" | "en", includePrices = false): string {
  const ar = lang === "ar"; const out: string[] = [];
  out.push(ar ? `طلب شراء من ${h.orgName}` : `Purchase request from ${h.orgName}`);
  if (h.supplier) out.push(`${ar ? "إلى" : "To"}: ${h.supplier}`);
  out.push(`${ar ? "التاريخ" : "Date"}: ${h.date}`, "");
  lines.forEach((l, i) => out.push(`${i + 1}. ${l.code ? `[${l.code}] ` : ""}${l.name} — ${ar ? "الكمية" : "Qty"}: ${l.qty}${includePrices ? ` × ${money(l.cost)}` : ""}`));
  const t = poTotals(lines);
  out.push("", `${ar ? "عدد الأصناف" : "Items"}: ${t.items}${includePrices ? ` — ${ar ? "الإجمالي التقديري" : "Est. total"}: ${money(t.value)}` : ""}`);
  if (h.notes.trim()) out.push("", h.notes.trim());
  return out.join("\n");
}

/** صفوف Excel: رأس ثم الأسطر ثم الإجمالي */
export function poRows(lines: POLine[], branchName: (id: number) => string, lang: "ar" | "en"): (string | number)[][] {
  const ar = lang === "ar";
  const head = [ar ? "الكود" : "Code", ar ? "الصنف" : "Item", ar ? "الكمية" : "Qty", ar ? "التكلفة التقديرية" : "Est. cost", ar ? "القيمة" : "Value", ar ? "التوزيع على الفروع" : "Branch split"];
  const body = lines.map((l) => [l.code, l.name, l.qty, l.cost, l.value, l.branches.map((b) => `${branchName(b.branchId)}: ${b.qty}`).join(" | ")]);
  const t = poTotals(lines);
  return [head, ...body, [ar ? "الإجمالي" : "Total", "", t.qty, "", t.value, ""]];
}
