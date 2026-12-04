// =============================================================
// itemTemplate.ts — تنزيل قالب Excel لاستيراد الأصناف (ورقة بيانات بالرؤوس فقط + ورقة تعليمات ثنائية اللغة).
// الاستيراد يقرأ الورقة الأولى فقط، لذا لا يوجد صف مثال في ورقة البيانات حتى لا يُستورد بالخطأ.
// =============================================================
import { ITEM_TEMPLATE_HEADERS, ITEM_TEMPLATE_HELP } from "./bulkLogic";

export async function downloadItemTemplate(lang: "ar" | "en"): Promise<void> {
  const XLSX = await import("xlsx");
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([[...ITEM_TEMPLATE_HEADERS]]), "Items");
  const ar = lang === "ar";
  const help = [[ar ? "العمود" : "Column", ar ? "الوصف" : "Description", ar ? "مطلوب" : "Required", ar ? "مثال" : "Example"],
    ...ITEM_TEMPLATE_HELP.map((h) => [h.col, ar ? h.ar : h.en, h.required ? (ar ? "نعم" : "Yes") : (ar ? "لا" : "No"), h.example])];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(help), ar ? "تعليمات" : "Help");
  XLSX.writeFile(wb, "items-import-template.xlsx");
}
