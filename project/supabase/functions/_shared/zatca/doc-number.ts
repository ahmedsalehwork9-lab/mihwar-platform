// أرقام المستندات في XML الزكاة (cbc:ID). مع بادئة ترقيم الفرع تطابق حرفيًا الرقم المطبوع على المستند
// (نفس قواعد src/pages/branchSettings/docNumbers.ts، ويضمن اختبار خارج هذا المجلد تطابقهما).
// بلا بادئة: شكل فريد داخل المنشأة (فرع-سنة-رقم)، وتُشترط البادئة قبل تفعيل الإنتاج حتى يتطابق المطبوع مع الـXML.
export const normPrefix = (v: string | null | undefined): string => (v ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
const pad5 = (n: number): string => String(n).padStart(5, "0");

export const invoiceNumber = (branch: number | null, year: number, no: number, prefix?: string | null): string => {
  const p = normPrefix(prefix);
  return p ? `${p}/${year}/${pad5(no)}` : `${branch ?? 0}-${year}-${no}`;
};
export const returnNumber = (branch: number | null, year: number, no: number, prefix?: string | null): string => {
  const p = normPrefix(prefix);
  return p ? `R${p}/${year}/${pad5(no)}` : `${branch ?? 0}-R-${year}-${no}`;
};
export const debitNumber = (branch: number | null, year: number, no: number, prefix?: string | null): string => {
  const p = normPrefix(prefix);
  return p ? `D${p}/${year}/${pad5(no)}` : `${branch ?? 0}-D-${year}-${no}`;
};

/** رقم المستند كما كُتب في cbc:ID عند إصداره (الفاتورة الأصلية للإشعار تُقرأ من سجلها المخزَّن لا من إعادة الحساب). */
export function idFromXml(xml: string): string | null {
  const m = /<cbc:ProfileID>[^<]*<\/cbc:ProfileID>\s*<cbc:ID>([^<]+)<\/cbc:ID>/.exec(xml);
  return m ? m[1].replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">") : null;
}
