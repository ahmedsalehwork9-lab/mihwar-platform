// =============================================================
// entryTypes.ts — أنواع القيود اليومية وتسمياتها (عربي/إنجليزي) في مكان واحد.
// نقي بلا اعتماد على Supabase، لتستعمله شاشات القيود والتقارير والاختبارات.
// نوع القيد نص حر في قاعدة البيانات (بلا قيد CHECK)، فإضافة نوع لا تحتاج ترحيلًا.
// =============================================================

/** أنواع تُنشأ يدويًا من نموذج القيد */
export type EntryType =
  | "general" | "purchases" | "sales" | "sales_return" | "purchase_return" | "receipt" | "payment"
  | "expense" | "revenue" | "bank" | "transfer" | "settlement" | "adjustment" | "depreciation"
  | "accrual" | "prepaid" | "provision" | "payroll" | "custody" | "loan" | "equity" | "tax" | "fx"
  | "correction" | "opening" | "closing";

/** أنواع يولّدها النظام من مستند (تظهر في الفلتر والتقارير ولا تُنشأ يدويًا) */
export type SystemEntryType = "stock_transfer" | "stock_issue" | "stock_in" | "reversal";

export const ENTRY_TYPE_LABEL: Record<string, string> = {
  general: "عام",
  purchases: "مشتريات",
  purchase_return: "مرتجع مشتريات",
  sales: "مبيعات",
  sales_return: "مرتجع مبيعات",
  receipt: "سند قبض",
  payment: "سند صرف",
  expense: "قيد مصروفات",
  revenue: "قيد إيرادات",
  bank: "قيد بنكي",
  transfer: "قيد تحويل بين الحسابات",
  settlement: "تسوية",
  adjustment: "تسوية مخزون",
  depreciation: "قيد إهلاك",
  accrual: "قيد استحقاق",
  prepaid: "مصروف مقدم",
  provision: "قيد مخصصات",
  payroll: "قيد رواتب",
  custody: "قيد عهدة وسلف",
  loan: "قيد قروض وتمويل",
  equity: "قيد حقوق الملكية",
  tax: "قيد ضرائب وزكاة",
  fx: "قيد فروق عملة",
  correction: "قيد تصحيح",
  opening: "رصيد افتتاحي",
  closing: "قيد إقفال",
  stock_transfer: "تحويل مخزني",
  stock_issue: "إخراج بضاعة",
  stock_in: "إدخال بضاعة",
  reversal: "قيد عكسي",
};

export const ENTRY_TYPE_LABEL_EN: Record<string, string> = {
  general: "General entry",
  purchases: "Purchases",
  purchase_return: "Purchase return",
  sales: "Sales",
  sales_return: "Sales return",
  receipt: "Receipt voucher",
  payment: "Payment voucher",
  expense: "Expenses",
  revenue: "Revenue",
  bank: "Bank entry",
  transfer: "Account transfer",
  settlement: "Settlement",
  adjustment: "Stock adjustment",
  depreciation: "Depreciation",
  accrual: "Accrual",
  prepaid: "Prepaid expense",
  provision: "Provisions",
  payroll: "Payroll",
  custody: "Custody & advances",
  loan: "Loans & financing",
  equity: "Equity",
  tax: "Taxes & zakat",
  fx: "FX differences",
  correction: "Correction",
  opening: "Opening balance",
  closing: "Closing entry",
  stock_transfer: "Stock transfer",
  stock_issue: "Goods issue",
  stock_in: "Stock in",
  reversal: "Reversal",
};

/** أنواع نموذج الإدخال اليدوي (والقيود المتكررة والقوالب) */
export const ENTRY_TYPE_OPTS: EntryType[] = [
  "general", "purchases", "purchase_return", "sales", "sales_return", "receipt", "payment", "expense", "revenue",
  "bank", "transfer", "settlement", "adjustment", "depreciation", "accrual", "prepaid", "provision", "payroll",
  "custody", "loan", "equity", "tax", "fx", "correction", "opening", "closing",
];

/** أنواع الفلترة: كل الأنواع اليدوية + المولَّدة من النظام */
export const ENTRY_TYPE_FILTER_OPTS: string[] = [...ENTRY_TYPE_OPTS, "stock_transfer", "stock_issue", "stock_in", "reversal"];

/** اسم النوع؛ النوع غير المعروف يُعرض بصيغة مقروءة بدل المفتاح الخام */
export function entryTypeLabel(k: string | null | undefined, lang: "ar" | "en"): string {
  const key = k || "general";
  if (lang === "ar") return ENTRY_TYPE_LABEL[key] || key;
  return ENTRY_TYPE_LABEL_EN[key] || key.replace(/_/g, " ");
}
