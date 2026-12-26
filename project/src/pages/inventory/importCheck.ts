// =============================================================
// src/pages/inventory/importCheck.ts
// فحص صفوف استيراد الأصناف قبل الحفظ: يُرجع الصفوف الصالحة + قائمة ملاحظات بأرقام الأسطر وأسبابها.
// دوال نقية بلا Supabase لتسهيل الاختبار.
// =============================================================
export type ImportIssueKind = "no_code" | "no_name" | "bad_qty" | "bad_price" | "dup_code" | "zero_price" | "long_shelf";
export type ImportIssue = { line: number; code: string; kind: ImportIssueKind; skipped: boolean; detail?: string };
export type ParsedImportRow = { line: number; product_code: string; product_name: string; brand: string; model: string; quantity: number; price: number; rawScope: string; barcode: string; imageUrl: string; shelf: string };
export type ImportCols = { visibility: number; barcode: number; image: number; shelf?: number };
export const SHELF_MAX = 40;

const at = (cols: string[], i: number): string => (i >= 0 ? (cols[i]?.trim() ?? "") : "");

/** الصف الأول يبدأ من السطر 2 (السطر 1 رأس الأعمدة). الكود المكرر داخل الملف: يُستورد أول صف ويُتخطى الباقي (لا دمج صامت للكميات). */
export function checkImportRows(dataRows: string[][], c: ImportCols): { valid: ParsedImportRow[]; issues: ImportIssue[] } {
  const valid: ParsedImportRow[] = []; const issues: ImportIssue[] = [];
  const seen = new Map<string, number>();
  dataRows.forEach((cols, idx) => {
    const line = idx + 2;
    const code = cols[0]?.trim() ?? ""; const name = cols[1]?.trim() ?? "";
    const quantity = parseInt(cols[4]?.trim() ?? "", 10); const price = parseFloat(cols[5]?.trim() ?? "");
    if (!code) { issues.push({ line, code: "", kind: "no_code", skipped: true, detail: name }); return; }
    if (!name) { issues.push({ line, code, kind: "no_name", skipped: true }); return; }
    if (Number.isNaN(quantity) || quantity < 0) { issues.push({ line, code, kind: "bad_qty", skipped: true, detail: cols[4]?.trim() ?? "" }); return; }
    if (Number.isNaN(price) || price < 0) { issues.push({ line, code, kind: "bad_price", skipped: true, detail: cols[5]?.trim() ?? "" }); return; }
    const first = seen.get(code);
    if (first !== undefined) { issues.push({ line, code, kind: "dup_code", skipped: true, detail: String(first) }); return; }
    seen.set(code, line);
    if (price === 0) issues.push({ line, code, kind: "zero_price", skipped: false });
    let shelf = at(cols, c.shelf ?? -1);
    if (shelf.length > SHELF_MAX) { issues.push({ line, code, kind: "long_shelf", skipped: false, detail: shelf }); shelf = ""; }
    valid.push({ line, product_code: code, product_name: name, brand: cols[2]?.trim() ?? "", model: cols[3]?.trim() ?? "", quantity, price, rawScope: at(cols, c.visibility), barcode: at(cols, c.barcode), imageUrl: at(cols, c.image), shelf });
  });
  return { valid, issues };
}

export const ISSUE_LABEL: Record<ImportIssueKind, { en: string; ar: string }> = {
  no_code: { en: "Missing code", ar: "بلا كود" },
  no_name: { en: "Missing name", ar: "بلا اسم" },
  bad_qty: { en: "Invalid / negative quantity", ar: "كمية غير صالحة أو سالبة" },
  bad_price: { en: "Invalid price", ar: "سعر غير صالح" },
  dup_code: { en: "Duplicate code in the file (first row kept)", ar: "كود مكرر في الملف (يُستورد أول صف فقط)" },
  zero_price: { en: "Zero price (imported)", ar: "سعر صفر (تم استيراده)" },
  long_shelf: { en: "Shelf location longer than 40 characters (item imported without it)", ar: "موقع الرف أطول من 40 حرفًا (استُورد الصنف بدونه)" },
};
