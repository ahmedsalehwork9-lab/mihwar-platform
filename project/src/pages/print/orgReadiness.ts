// =============================================================
// orgReadiness.ts — جاهزية المنشأة للفوترة الضريبية (ZATCA م1): ما الناقص وما الاقتراح لكل نقص. دوال نقية.
//   required    = تمنع قاعدة البيانات/الواجهة الإصدار بدونه (بوابة الإصدار).
//   recommended = مطلوب للفاتورة القياسية أو لاكتمال الهوية، ولا يمنع المبسّطة.
// تنطبق على المنشآت السعودية فقط؛ غيرها ترجع قائمة فارغة.
// =============================================================
import { hasArabic, isValidVat } from "./issueReadiness";

export type ReadinessItem = { code: string; level: "required" | "recommended"; ar: string; en: string; hintAr: string; hintEn: string };
export type OrgFacts = {
  country: string | null; name: string | null; legalName: string | null; taxNumber: string | null;
  address: string | null; street: string | null; building: string | null; district: string | null; city: string | null; postal: string | null; commercialRegistration: string | null;
};
const blank = (s: string | null | undefined): boolean => !(s ?? "").trim();
const I = (code: string, level: ReadinessItem["level"], ar: string, en: string, hintAr: string, hintEn: string): ReadinessItem => ({ code, level, ar, en, hintAr, hintEn });

export function orgReadiness(f: OrgFacts): ReadinessItem[] {
  if ((f.country ?? "").toUpperCase() !== "SA") return [];
  const out: ReadinessItem[] = [];
  const displayName = (f.legalName ?? "").trim() || (f.name ?? "").trim();
  if (blank(displayName)) out.push(I("name", "required", "اسم المنشأة غير مسجّل", "Establishment name is missing", "أدخل الاسم القانوني بالعربية في «بيانات المجموعة» (إعدادات الشركة والفروع ← البيانات الأساسية).", "Enter the Arabic legal name in «Group data» (Company & Branch Settings → Basic data)."));
  else if (!hasArabic(displayName)) out.push(I("name_ar", "required", "اسم المنشأة بلا حروف عربية", "Establishment name has no Arabic letters", `الفاتورة بالعربية إلزامية — اقتراح: سجّل الاسم القانوني بالعربية في «بيانات المجموعة» (الحالي: ${displayName}).`, `An Arabic invoice is mandatory — suggestion: set the Arabic legal name in «Group data» (current: ${displayName}).`));
  if (blank(f.taxNumber)) out.push(I("vat", "required", "الرقم الضريبي غير مسجّل", "VAT number is missing", "15 رقمًا يبدأ وينتهي بـ3 — يُدخَل مرة واحدة للمجموعة: «إعدادات الشركة والفروع ← البيانات الأساسية ← بيانات المجموعة» (مالك المنشأة).", "15 digits starting and ending with 3 — enter it once for the group: Company & Branch Settings → Basic data → Group data (owner)."));
  else if (!isValidVat(f.taxNumber)) out.push(I("vat_fmt", "required", "الرقم الضريبي بصيغة غير صالحة", "VAT number format is invalid", "تأكد أنه 15 رقمًا يبدأ وينتهي بـ3 (بلا مسافات أو حروف).", "Make sure it is 15 digits starting and ending with 3 (no spaces or letters)."));
  const hasAddr = !blank(f.address) || [f.street, f.building, f.district, f.city].some((x) => !blank(x));
  if (!hasAddr) out.push(I("address", "recommended", "عنوان المنشأة غير مسجّل", "Establishment address is missing", "مطلوب للفاتورة الضريبية القياسية (B2B) — أضِف العنوان الوطني: الشارع والمبنى والحي والمدينة.", "Required for standard (B2B) tax invoices — add the national address: street, building, district, city."));
  else if ([f.street, f.building, f.district, f.city, f.postal].some(blank) && blank(f.address)) out.push(I("address_part", "recommended", "العنوان الوطني غير مكتمل", "National address is incomplete", "أكمل الشارع ورقم المبنى (4 أرقام) والحي والمدينة والرمز البريدي (5 أرقام).", "Complete street, building no. (4 digits), district, city and postal code (5 digits)."));
  if (blank(f.commercialRegistration)) out.push(I("crn", "recommended", "السجل التجاري غير مسجّل", "Commercial registration is missing", "يظهر في الفاتورة ويلزم لاحقًا للربط والفوترة الإلكترونية.", "Shown on the invoice and needed later for e-invoicing integration."));
  return out;
}

export type ReadinessState = "complete" | "recommended" | "required";
export const readinessState = (items: ReadinessItem[]): ReadinessState => (items.some((i) => i.level === "required") ? "required" : items.length ? "recommended" : "complete");
