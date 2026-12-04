// منطق نقي للحسابات البنكية (بلا اتصال بالقاعدة) — قابل للاختبار.
export type OrgBank = {
  id: number; organization_id: number; bank_name: string; bank_name_en: string | null; account_holder: string | null;
  account_number: string | null; iban: string | null; sort_order: number; show_on_docs: boolean; is_active: boolean;
};
export type BankInput = Pick<OrgBank, "bank_name" | "bank_name_en" | "account_holder" | "account_number" | "iban" | "show_on_docs">;

export const normIban = (s: string): string => s.replace(/\s+/g, "").toUpperCase();
/** يعرض الآيبان مجموعات من 4 للقراءة. */
export const ibanPretty = (s: string | null | undefined): string => (s ? normIban(s).replace(/(.{4})/g, "$1 ").trim() : "");

/** null = صالح، وإلا رسالة الخطأ (عربي، إنجليزي). */
export function validateBank(b: BankInput): { ar: string; en: string } | null {
  if (b.bank_name.trim().length < 2) return { ar: "اسم البنك مطلوب.", en: "Bank name is required." };
  const iban = normIban(b.iban ?? "");
  if (iban && !/^[A-Z]{2}[0-9A-Z]{13,32}$/.test(iban)) return { ar: "صيغة الآيبان غير صحيحة (مثال: SA + أرقام).", en: "Invalid IBAN format (e.g. SA + digits)." };
  if (!iban && !(b.account_number ?? "").trim()) return { ar: "أدخل رقم الحساب أو الآيبان.", en: "Enter an account number or IBAN." };
  return null;
}


// ذاكرة بنوك المنشأة للطباعة (تُحمَّل عند فتح التطبيق وتُحدَّث بعد تعديل البنوك) كي تظهر في كل المستندات دون تمرير يدوي.
let printBanks: OrgBank[] = [];
export const setPrintBanks = (rows: OrgBank[]): void => { printBanks = rows; };
export const getPrintBanks = (): OrgBank[] => printBanks;
