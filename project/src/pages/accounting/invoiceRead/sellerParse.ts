// =============================================================
// sellerParse.ts — اسم المورد (البائع) ورقمه الضريبي من فاتورة ضريبية سعودية (دوال نقية).
// الرقم الضريبي: 15 رقمًا يبدأ وينتهي بـ3؛ يُستبعد رقم منشأتنا (المشتري). الاسم: خلية الاسم في عمود البائع بجانب الرقم.
// النتيجة مقترحة ويراجعها المستخدم.
// =============================================================
import { asciiDigits } from "./freeParse";
import type { Cell } from "./tableParse";

const RX_VAT = /(?<!\d)3\d{13}3(?!\d)/g;
const LABELS = /^(seller|buyer|name|الاسم|اسم|المورد|العميل|الاسم التجاري|building|street|district|city|country|phone|vat|zip|postal|الشارع|الحي|المدينة|الدولة|الهاتف|رقم|additional|other|معرف|الرمز|tax|الضريبي?ة?)/i;

export const vatNumbers = (text: string): string[] => [...new Set(asciiDigits(text).match(RX_VAT) ?? [])];
const digitsOnly = (s: string | null | undefined): string => asciiDigits(s ?? "").replace(/\D/g, "");

const cx = (c: Cell): number => (c.x0 + c.x1) / 2;
const cy = (c: Cell): number => (c.y0 + c.y1) / 2;

export type Seller = { name: string; vat: string };

/** البائع: الرقم الضريبي غير رقمنا؛ والاسم من نفس العمود فوق خلية الرقم (أو أول سطر في رأس الصفحة إن تعذّر). */
export function findSeller(cells: Cell[], text: string, ownVat: string | null): Seller | null {
  const own = digitsOnly(ownVat);
  const all = vatNumbers(cells.map((c) => c.t).join(" ") + " " + text).filter((v) => v !== own);
  if (!all.length) return null;
  // عند وجود رقمين وبلا رقم منشأتنا: لا نخمّن
  const vat = all.length === 1 || own ? all[0]! : null; if (!vat) return null;
  const vc = cells.find((c) => vatNumbers(c.t).includes(vat));
  let name = "";
  if (vc) {
    const col = cells.filter((c) => c.page === vc.page && c !== vc && cy(c) < cy(vc) && cy(vc) - cy(c) < 0.3 && cx(c) >= vc.x0 - 0.02 && cx(c) <= vc.x1 + 0.02
      && /\p{L}{3,}/u.test(c.t) && !LABELS.test(c.t.trim()) && !/\d{5,}/.test(c.t));
    col.sort((a, b) => cy(a) - cy(b));
    name = col[0]?.t.trim() ?? "";
  }
  return { name, vat };
}
