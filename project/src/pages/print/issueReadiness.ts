// =============================================================
// issueReadiness.ts — بوابة الإصدار (ZATCA المرحلة 1): لا تُصدَر فاتورة ضريبية ببيانات إلزامية ناقصة.
// - نوع الفاتورة يُحدَّد من المعاملة لا من وجود رقم ضريبي للمشتري وحده:
//     قياسية (B2B) = مشتري مُعرَّف برقم ضريبي → يلزم رقم صحيح + اسم + عنوان، وإلا يُمنع الإصدار (لا يُخفَّض صامتًا إلى مبسّطة).
//     مبسّطة (B2C) = بيع تجزئة/كاشير أو مشتري بلا رقم ضريبي.
// - بيانات البائع (منشأة سعودية): اسم عربي، رقم ضريبي صحيح (15 رقمًا يبدأ وينتهي بـ3)، وعنوان للقياسية.
// - المنشآت خارج السعودية: لا تُطبَّق قواعد الزكاة؛ تبقى فحوص الأسطر فقط.
// دوال نقية بلا اعتماد على الواجهة أو القاعدة.
// =============================================================
export type IssueProblem = { code: string; ar: string; en: string };
export type IssueSeller = { name?: string | null; taxNumber?: string | null; country?: string | null; address?: string | null };
export type IssueBuyer = { name?: string | null; taxNumber?: string | null; address?: string | null } | null | undefined;
export type IssueLine = { description?: string | null; qty?: number | null; line_total?: number | null };
export type IssueInput = { channel: "pos" | "invoice"; seller: IssueSeller; buyer: IssueBuyer; lines: IssueLine[]; total: number };
export type IssueCheck = { type: "standard" | "simplified"; errors: IssueProblem[] };

const clean = (s: string | null | undefined): string => (s ?? "").trim();
/** رقم ضريبي سعودي: 15 رقمًا، يبدأ بـ3 وينتهي بـ3. */
export const isValidVat = (s: string | null | undefined): boolean => /^3\d{13}3$/.test(clean(s));
export const hasArabic = (s: string | null | undefined): boolean => /[\u0600-\u06FF]/.test(s ?? "");
const P = (code: string, ar: string, en: string): IssueProblem => ({ code, ar, en });

/** النوع من المعاملة: مشتري مُعرَّف برقم ضريبي (صحيحًا كان أم لا) ⇒ قياسية تُفحص كاملة؛ غير ذلك ⇒ مبسّطة. */
export function decideInvoiceType(buyer: IssueBuyer): "standard" | "simplified" {
  return clean(buyer?.taxNumber) ? "standard" : "simplified";
}

export function checkIssue(i: IssueInput): IssueCheck {
  const errors: IssueProblem[] = [];
  const type = decideInvoiceType(i.buyer);
  const live = i.lines.filter((l) => clean(l.description) || Number(l.qty) || Number(l.line_total));
  if (!live.length) errors.push(P("no_lines", "لا توجد أصناف في الفاتورة.", "The invoice has no lines."));
  if (live.some((l) => !clean(l.description))) errors.push(P("line_desc", "وصف صنف فارغ.", "A line has no description."));
  if (live.some((l) => !(Number(l.qty) > 0) && Number(l.line_total) >= 0)) errors.push(P("line_qty", "كمية صنف غير صالحة.", "A line has an invalid quantity."));
  if (!(Number(i.total) > 0)) errors.push(P("total", "إجمالي الفاتورة يجب أن يكون أكبر من صفر.", "Invoice total must be greater than zero."));

  if ((i.seller.country ?? "").toUpperCase() !== "SA") return { type, errors };
  const s = i.seller;
  if (!clean(s.name)) errors.push(P("seller_name", "اسم البائع (المنشأة) غير مسجّل.", "Seller name is missing."));
  else if (!hasArabic(s.name)) errors.push(P("seller_ar", "اسم البائع يجب أن يتضمن العربية (الفاتورة بالعربية إلزامية).", "Seller name must include Arabic (Arabic invoice is mandatory)."));
  if (!clean(s.taxNumber)) errors.push(P("seller_vat", "الرقم الضريبي للبائع غير مسجّل — أضِفه من إعدادات المنشأة.", "Seller VAT number is missing — set it in organization settings."));
  else if (!isValidVat(s.taxNumber)) errors.push(P("seller_vat_fmt", "الرقم الضريبي للبائع غير صالح (15 رقمًا يبدأ وينتهي بـ3).", "Seller VAT number is invalid (15 digits starting and ending with 3)."));
  if (type === "standard") {
    if (!clean(s.address)) errors.push(P("seller_addr", "عنوان البائع غير مسجّل (إلزامي للفاتورة الضريبية القياسية).", "Seller address is missing (required for a standard tax invoice)."));
    const b = i.buyer;
    if (!isValidVat(b?.taxNumber)) errors.push(P("buyer_vat_fmt", "الرقم الضريبي للمشتري غير صالح (15 رقمًا يبدأ وينتهي بـ3).", "Buyer VAT number is invalid (15 digits starting and ending with 3)."));
    if (!clean(b?.name)) errors.push(P("buyer_name", "اسم المشتري ناقص (إلزامي للفاتورة القياسية).", "Buyer name is missing (required for a standard invoice)."));
    if (!clean(b?.address)) errors.push(P("buyer_addr", "عنوان المشتري ناقص (إلزامي للفاتورة القياسية).", "Buyer address is missing (required for a standard invoice)."));
  }
  return { type, errors };
}

/** نص رسالة واحدة للواجهة. */
export const issueMessage = (c: IssueCheck, isAr: boolean): string =>
  (isAr ? "تعذّر الإصدار — بيانات إلزامية ناقصة: " : "Cannot issue — mandatory data missing: ") + c.errors.map((e) => (isAr ? e.ar : e.en)).join(isAr ? " • " : " • ");
