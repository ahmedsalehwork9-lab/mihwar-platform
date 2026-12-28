// =============================================================
// fitmentExcel.ts — قالب الاستيراد وقراءة الملف وتصدير التوافق الحالي (xlsx يُحمَّل عند الحاجة فقط).
// =============================================================
import { TEMPLATE_HEADERS, yearsLabel, type FitRow } from "./fitmentLogic";

export async function downloadFitTemplate(lang: "ar" | "en"): Promise<void> {
  const XLSX = await import("xlsx"); const ar = lang === "ar"; const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([[...TEMPLATE_HEADERS]]), "Fitment");
  const help = [[ar ? "العمود" : "Column", ar ? "الوصف" : "Description", ar ? "مطلوب" : "Required", ar ? "مثال" : "Example"],
    ["product_code", ar ? "كود الصنف كما في المخزون" : "Item code as in inventory", ar ? "نعم" : "Yes", "8-97376-0990"],
    ["make", ar ? "ماركة المركبة" : "Vehicle make", ar ? "نعم" : "Yes", ar ? "إيسوزو" : "Isuzu"],
    ["model", ar ? "طراز المركبة" : "Vehicle model", ar ? "نعم" : "Yes", ar ? "ديماكس" : "D-Max"],
    ["years", ar ? "مدى سنوات الصنع «من-إلى» أو سنة واحدة، وفارغ = كل السنوات" : "Production years «from-to» or one year; empty = all years", ar ? "لا" : "No", "2012-2019"],
    ["notes", ar ? "ملاحظة اختيارية" : "Optional note", ar ? "لا" : "No", ar ? "محرك 3.0" : "3.0 engine"]];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(help), ar ? "تعليمات" : "Help");
  XLSX.writeFile(wb, "vehicle-fitment-template.xlsx");
}
export async function readFitTable(file: File): Promise<string[][]> {
  const XLSX = await import("xlsx"); const wb = XLSX.read(await file.arrayBuffer(), { type: "array" });
  const ws = wb.Sheets[wb.SheetNames[0]]; if (!ws) return [];
  return (XLSX.utils.sheet_to_json(ws, { header: 1, raw: false, defval: "" }) as unknown[][]).map((r) => r.map((c) => String(c ?? "")));
}
export async function exportFitment(rows: FitRow[], names: Map<string, string>, lang: "ar" | "en"): Promise<void> {
  const XLSX = await import("xlsx"); const ar = lang === "ar"; const wb = XLSX.utils.book_new();
  const aoa = [["product_code", ar ? "اسم الصنف" : "item name", "make", "model", "years", "notes"], ...rows.map((r) => [r.code, names.get(r.code.trim().toLowerCase()) ?? "", r.make, r.model, r.yearFrom == null ? "" : yearsLabel(r, "en").replace("–", "-"), r.notes])];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), "Fitment"); XLSX.writeFile(wb, "vehicle-fitment.xlsx");
}
