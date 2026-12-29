// =============================================================
// readLines.ts — تحويل بنود فاتورة المورد المقروءة إلى أسطر نموذج الشراء، وحالة ربطها بالأصناف (دوال نقية).
// =============================================================
import type { Box, ReadItem } from "../../accounting/invoiceRead/tableParse";
import { descKey } from "../../accounting/invoiceRead/itemMatch";
import { emptyLine, r2, type FLine } from "./entryLogic";

export type SuggestedProduct = { id: number; code: string | null; name: string; price: number; quantity: number; conf: number };
/** linked: ربط محفوظ للمورد · auto: اقتراح تلقائي عالي الثقة (يحتاج تأكيدًا) · none: بلا مطابقة · done: أكّده/اختاره المستخدم */
export type LineState = "linked" | "auto" | "none" | "done";
export type LineSrc = { desc: string; /** كود الصنف المطبوع في سطر المستند */ code?: string; box: Box | null; state: LineState; sugg: SuggestedProduct[]; ok: boolean; conf: number | null };

const r4 = (n: number): number => Math.round(n * 10000) / 10000;
/** تكلفة الوحدة قبل الضريبة: بعد الخصم إن وُجد (الخاضع ÷ الكمية). */
export const unitCostOf = (it: ReadItem): number => (it.discount > 0 && it.qty > 0 ? r4(it.taxable / it.qty) : it.unitPrice);

export function linesFromItems(items: ReadItem[]): FLine[] {
  return items.map((it) => ({ ...emptyLine(), description: it.description || "—", qty: String(it.qty), unit_cost: String(unitCostOf(it)),
    src: { desc: it.description, ...(it.code ? { code: it.code } : {}), box: it.box, state: "none" as LineState, sugg: [], ok: it.check === "all", conf: null } }));
}

export type PickedLike = { id: number; product_code: string | null; product_name: string; price: number; quantity: number };
export function withProduct(l: FLine, p: PickedLike, state: LineState, conf: number | null = null): FLine {
  return { ...l, product_id: p.id, code: p.product_code ?? "", description: p.product_name, cur_cost: p.price, stock: p.quantity, src: l.src ? { ...l.src, state, conf, sugg: l.src.sugg } : l.src };
}
export const withoutProduct = (l: FLine): FLine => ({ ...l, product_id: null, code: "", description: l.src?.desc || l.description, cur_cost: null, stock: null, src: l.src ? { ...l.src, state: "none", conf: null } : l.src });

/** عدد الأسطر المقروءة التي لا صنف لها بعد. */
export const needsMatch = (lines: FLine[]): number => lines.filter((l) => l.src && l.product_id == null).length;
/** عدد الأسطر المقترحة تلقائيًا وتنتظر تأكيدًا. */
export const awaitingConfirm = (lines: FLine[]): number => lines.filter((l) => l.src?.state === "auto" && l.product_id != null).length;

export type Recon = { sub: boolean; vat: boolean; total: boolean };
/** مطابقة إجماليات النموذج مع المقروءة من المستند (سماحية 0.1 لتقريب الأسطر). */
export function reconcile(read: { subtotal: number; vat: number; total: number }, form: { subtotal: number; tax: number; total: number }): Recon {
  const eq = (a: number, b: number): boolean => Math.abs(r2(a) - r2(b)) <= 0.105;
  return { sub: eq(read.subtotal, form.subtotal), vat: eq(read.vat, form.tax), total: eq(read.total, form.total) };
}

/** روابط للتذكّر: كل سطر مقروء له صنف باختيار/تأكيد المستخدم أو ربط سابق. */
export function buildLinks(lines: FLine[]): { desc_key: string; product_code: string }[] {
  const out = new Map<string, string>();
  for (const l of lines) { const s = l.src; if (!s || l.product_id == null || l.product_id <= 0 || !l.code || !s.desc.trim() || s.state === "none" || s.state === "auto") continue; const k = descKey(s.desc); if (k) out.set(k, l.code); }
  return [...out].map(([desc_key, product_code]) => ({ desc_key, product_code }));
}

/** للمسودة المحلية: بلا بيانات المصدر (المربعات والاقتراحات). */
export const stripSrc = (ls: FLine[]): FLine[] => ls.map((l) => ({ ...l, src: undefined }));
