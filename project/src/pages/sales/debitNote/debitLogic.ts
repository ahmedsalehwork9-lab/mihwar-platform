// =============================================================
// debitLogic.ts — حساب وفحص إشعار المدين (Debit Note) للمبيعات. دوال نقية؛ الخادم يعيد الحساب ويتحقق (post_sales_debit_note).
// الإشعار يزيد قيمة فاتورة صادرة (تصحيح سعر/كمية أو رسوم إضافية) والضريبة بنسبة الفاتورة الأصلية، والمبلغ دائمًا قبل الضريبة.
// =============================================================
export type DebitLine = { key: string; description: string; qty: number; unit_price: number };
export type DebitTotals = { subtotal: number; tax: number; total: number };
const r2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

export const lineAmount = (l: Pick<DebitLine, "qty" | "unit_price">): number => r2((Number(l.qty) || 0) * (Number(l.unit_price) || 0));

export function computeDebit(lines: DebitLine[], taxRate: number): DebitTotals {
  const subtotal = r2(lines.reduce((a, l) => a + lineAmount(l), 0));
  const tax = r2((subtotal * (Number(taxRate) || 0)) / 100);
  return { subtotal, tax, total: r2(subtotal + tax) };
}

/** إشعار المدين: D + بادئة الفرع (مثل DDAL/2026/00001) مطابقًا لرقمه في الفاتورة الإلكترونية، وبلا بادئة الشكل القديم DN-سنة-رقم. */
export const debitLabel = (no: number, year: number, prefix?: string | null): string => {
  const p = (prefix ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
  return p ? `D${p}/${year}/${String(no).padStart(5, "0")}` : `DN-${year}-${String(no).padStart(4, "0")}`;
};

export type DebitDraft = { invoiceId: number | ""; invoiceDate: string | null; date: string; reason: string; lines: DebitLine[]; mode: "cash" | "credit"; cashAccount: number | ""; revenueAccount: number | ""; hasReceivable: boolean };
export type DebitIssue = { code: string; ar: string; en: string };
const I = (code: string, ar: string, en: string): DebitIssue => ({ code, ar, en });

export function validateDebit(d: DebitDraft): DebitIssue[] {
  const out: DebitIssue[] = [];
  if (d.invoiceId === "") out.push(I("invoice", "اختر الفاتورة الأصلية.", "Select the original invoice."));
  if (!d.date) out.push(I("date", "حدّد التاريخ.", "Set the date."));
  else if (d.invoiceDate && d.date < d.invoiceDate) out.push(I("date_before", "تاريخ الإشعار قبل تاريخ الفاتورة.", "Debit note date is before the invoice date."));
  if (d.reason.trim().length < 3) out.push(I("reason", "اكتب سبب الإشعار (إلزامي).", "Enter the reason (required)."));
  const live = d.lines.filter((l) => l.description.trim() || Number(l.qty) || Number(l.unit_price));
  if (!live.length) out.push(I("lines", "أضف بندًا واحدًا على الأقل.", "Add at least one line."));
  if (live.some((l) => !l.description.trim() || !(Number(l.qty) > 0) || !(Number(l.unit_price) > 0))) out.push(I("line_bad", "كل بند يحتاج وصفًا وكمية وسعرًا أكبر من صفر.", "Each line needs a description, quantity and price above zero."));
  if (d.revenueAccount === "") out.push(I("revenue", "اختر حساب الإيراد.", "Select the revenue account."));
  if (d.mode === "cash" && d.cashAccount === "") out.push(I("cash", "اختر خزنة/بنك التحصيل.", "Select the cash/bank account."));
  if (d.mode === "credit" && !d.hasReceivable) out.push(I("receivable", "العميل بلا حساب ذمم — اختر التحصيل النقدي أو اربط العميل بحساب.", "Customer has no receivable account — use cash or link the customer to an account."));
  return out;
}
