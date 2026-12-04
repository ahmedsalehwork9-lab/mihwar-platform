// =============================================================
// discountEngine.ts — قواعد الخصم التلقائية لنقطة البيع (اقتراح يُطبَّق كخصم فاتورة عادي).
// الأصناف تُحدَّد بكود الصنف (product_code) لأن معرّف الصنف يختلف بين الفروع.
// دوال نقية بلا كتابة.
// =============================================================
export type RuleKind = "item_qty" | "bundle" | "invoice_pct";
export type Rule = {
  id: number; name: string; kind: RuleKind; branchId: number | null; codes: string[];
  minQty: number; minTotal: number; pct: number; amount: number; startsOn: string | null; endsOn: string | null; active: boolean;
};
export type CartLine = { code: string; qty: number; unit: number; disc: number };
export type Applied = { ruleId: number; name: string; amount: number };
export type Suggestion = { applied: Applied[]; total: number };

const r2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;
export const normCode = (c: string): string => c.trim().toLowerCase();

export function ruleInWindow(r: Rule, today: string, branchId: number | null): boolean {
  if (!r.active) return false;
  if (r.branchId != null && r.branchId !== branchId) return false;
  if (r.startsOn && today < r.startsOn) return false;
  if (r.endsOn && today > r.endsOn) return false;
  return true;
}

export function validateRule(r: { name: string; kind: RuleKind; codes: string[]; minQty: number; minTotal: number; pct: number; amount: number; startsOn: string | null; endsOn: string | null }): string | null {
  if (!r.name.trim()) return "NAME";
  if (r.kind !== "invoice_pct" && r.codes.length === 0) return "CODES";
  if (r.kind === "item_qty" && r.codes.length !== 1) return "ONE_CODE";
  if (r.kind === "bundle" && r.codes.length < 2) return "BUNDLE_MIN";
  if (r.kind === "invoice_pct" && !(r.minTotal > 0)) return "MIN_TOTAL";
  if (r.pct < 0 || r.pct > 100 || r.amount < 0) return "RANGE";
  if (r.kind === "bundle" ? !(r.pct > 0 || r.amount > 0) : !(r.pct > 0)) return "NO_DISCOUNT";
  if (r.startsOn && r.endsOn && r.endsOn < r.startsOn) return "DATES";
  return null;
}
export const RULE_ERR_TXT: Record<string, { en: string; ar: string }> = {
  NAME: { en: "Name is required.", ar: "الاسم مطلوب." },
  CODES: { en: "Add at least one item code.", ar: "أضف كود صنف واحدًا على الأقل." },
  ONE_CODE: { en: "A quantity rule applies to exactly one item.", ar: "قاعدة الكمية تخص صنفًا واحدًا." },
  BUNDLE_MIN: { en: "A bundle needs at least two items.", ar: "الحزمة تحتاج صنفين على الأقل." },
  MIN_TOTAL: { en: "Minimum invoice total is required.", ar: "الحد الأدنى لإجمالي الفاتورة مطلوب." },
  RANGE: { en: "Percentage must be 0–100 and amount ≥ 0.", ar: "النسبة بين 0 و100 والمبلغ ≥ 0." },
  NO_DISCOUNT: { en: "Set a discount percentage (or an amount for bundles).", ar: "حدّد نسبة الخصم (أو مبلغًا للحزمة)." },
  DATES: { en: "End date is before start date.", ar: "تاريخ النهاية قبل البداية." },
};

/** أفضل اقتراح خصم فاتورة للسلة الحالية؛ كل قاعدة تُحسب مرة واحدة على قيم الأصناف الأصلية، والمجموع لا يتجاوز الصافي. */
export function suggestDiscount(lines: CartLine[], rules: Rule[], today: string, branchId: number | null): Suggestion {
  const byCode = new Map<string, { qty: number; value: number; unit: number }>();
  let base = 0;
  for (const l of lines) {
    if (!(l.qty > 0)) continue;
    const value = Math.max(0, l.unit * l.qty - Math.max(0, l.disc));
    base += value;
    const k = normCode(l.code); if (!k) continue;
    const e = byCode.get(k) ?? { qty: 0, value: 0, unit: l.unit };
    e.qty += l.qty; e.value += value; byCode.set(k, e);
  }
  const applied: Applied[] = [];
  for (const r of rules) {
    if (!ruleInWindow(r, today, branchId)) continue;
    let amt = 0;
    if (r.kind === "item_qty") {
      const e = byCode.get(normCode(r.codes[0] ?? ""));
      if (e && e.qty >= Math.max(1, r.minQty)) amt = e.value * (r.pct / 100);
    } else if (r.kind === "bundle") {
      const es = r.codes.map((c) => byCode.get(normCode(c)));
      if (es.length >= 2 && es.every((e) => !!e && e.qty >= 1)) {
        const sets = Math.floor(Math.min(...es.map((e) => (e as { qty: number }).qty)));
        const perSet = es.reduce((a, e) => a + (e as { unit: number }).unit, 0);
        amt = sets * (r.amount > 0 ? Math.min(r.amount, perSet) : perSet * (r.pct / 100));
      }
    } else if (base >= r.minTotal && r.minTotal > 0) {
      amt = base * (r.pct / 100);
    }
    amt = r2(amt);
    if (amt > 0) applied.push({ ruleId: r.id, name: r.name, amount: amt });
  }
  let total = r2(applied.reduce((a, x) => a + x.amount, 0));
  if (total > base) total = r2(base);
  return { applied, total };
}
