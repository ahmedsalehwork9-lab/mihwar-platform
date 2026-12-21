// =============================================================
// src/pages/print/itemCode.ts
// فصل كود الصنف عن اسمه في الطباعة. الأنظمة السابقة تحفظ الوصف بصيغة «الاسم (الكود)»؛ نعرض الاسم في عمود الصنف
// والكود في عمود الكود. للعرض فقط: لا يغيّر أي بيانات مخزّنة ولا ملف الزكاة.
// =============================================================
const CODE_TAIL = /^(.*\S)\s*\(\s*([^()\s]{5,40})\s*\)\s*$/;
// أنماط تشبه الكود لكنها مواصفات (لزوجة زيت، حجم، وزن…): لا تُنقل إلى عمود الكود
const SPEC = /^(\d{1,2}W-?\d{2,3}|\d+([.,]\d+)?(ml|l|ltr|kg|g|mm|cm|m|v|a|w|inch|"|pcs|pc)|\d{1,4}[x×]\d{1,4}([x×]\d{1,4})?)$/i;
const CODE_CHARS = /^[A-Za-z0-9][A-Za-z0-9\-_/.]*$/;

export type SplitItem = { name: string; code: string };
const same = (a: string, b: string): boolean => a.replace(/\s+/g, "").toLowerCase() === b.replace(/\s+/g, "").toLowerCase();

/** code: الكود المخزَّن مع السطر إن وُجد. بدونه يُقرأ الكود من ذيل الاسم «(…)» بقواعد متحفظة. */
export function splitItem(description: string, code?: string | null): SplitItem {
  const desc = String(description ?? "").trim();
  const given = String(code ?? "").trim();
  const m = CODE_TAIL.exec(desc);
  if (given) {
    // الكود المخزَّن مذكور في ذيل الاسم بين قوسين: نحذفه من الاسم (حتى القصير مثل «20»)
    const tail = /^(.*\S)\s*\(\s*([^()]+?)\s*\)\s*$/.exec(desc);
    if (tail && same(tail[2], given)) return { name: tail[1].trim(), code: given };
    return { name: desc, code: given };
  }
  if (m && /\d/.test(m[2]) && CODE_CHARS.test(m[2]) && !SPEC.test(m[2])) return { name: m[1].trim(), code: m[2] };
  return { name: desc, code: "" };
}
