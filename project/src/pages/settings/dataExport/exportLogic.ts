// =============================================================
// exportLogic.ts — تجهيز صفوف قاعدة البيانات لملف Excel (قراءة فقط، منطق صرف).
// =============================================================
/** تاريخ/وقت Excel حقيقي: رقم تسلسلي مع تنسيق (يُكتب كخلية رقمية فيُفرز ويُفلتر كتاريخ). */
export type DateCell = { t: "n"; v: number; z: string };
export type Cell = string | number | boolean | null | DateCell;
const MAX_CELL = 32000; // حد خلية Excel 32767 حرفًا

/** قيمة خلية آمنة: الكائنات/المصفوفات تتحول لنص JSON، والنص الطويل يُقصّ مع علامة. */
export function toCell(v: unknown): Cell {
  if (v == null) return null;
  if (typeof v === "number" || typeof v === "boolean") return v;
  const s = typeof v === "string" ? v : JSON.stringify(v);
  return s.length > MAX_CELL ? s.slice(0, MAX_CELL) + "…[truncated]" : s;
}
/** حماية من «حقن الصيغ» عند فتح الملف في Excel: نص يبدأ بـ = + - @ يُسبق بفاصلة عليا (لا يمسّ الأرقام). */
export function safeText(v: Cell): Cell {
  return typeof v === "string" && /^[=+\-@\t\r]/.test(v) ? "'" + v : v;
}
const DATE_KEY = /(^|_)(date|at)$/;
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const ISO_TS = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
/** تاريخ ISO → خلية تاريخ Excel. اليوم كما هو؛ الطابع الزمني يُحوَّل إلى توقيت الرياض (UTC+3). غير ذلك: null. */
export function excelDate(v: string): DateCell | null {
  if (ISO_DAY.test(v)) { const ms = Date.parse(v + "T00:00:00Z"); return Number.isNaN(ms) ? null : { t: "n", v: ms / 86400000 + 25569, z: "yyyy-mm-dd" }; }
  if (ISO_TS.test(v)) { const ms = Date.parse(v); return Number.isNaN(ms) ? null : { t: "n", v: Math.round(((ms + 3 * 3600000) / 86400000 + 25569) * 1e6) / 1e6, z: "yyyy-mm-dd hh:mm" }; }
  return null;
}
export function flattenRow(r: Record<string, unknown>, skip: string[] = []): Record<string, Cell> {
  const out: Record<string, Cell> = {};
  for (const k of Object.keys(r)) {
    if (skip.includes(k)) continue;
    const v = r[k];
    const d = DATE_KEY.test(k) && typeof v === "string" ? excelDate(v) : null;
    out[k] = d ?? safeText(toCell(v));
  }
  return out;
}
/** صفوف → مصفوفة مصفوفات بترويسة موحّدة (اتحاد كل المفاتيح بترتيب أول ظهور). */
export function toAoa(rows: Record<string, Cell>[]): Cell[][] {
  const keys: string[] = []; const seen = new Set<string>();
  for (const r of rows) for (const k of Object.keys(r)) if (!seen.has(k)) { seen.add(k); keys.push(k); }
  return [keys, ...rows.map((r) => keys.map((k) => (k in r ? r[k] : null)))];
}
export function sheetName(s: string): string { return s.replace(/[\\/?*[\]:]/g, "_").slice(0, 31) || "Sheet"; }
export type DatasetKey =
  | "trial" | "branchBal" | "partyBal" | "accounts" | "parties" | "entries" | "lines" | "sales" | "purchases" | "products"
  | "salesReturns" | "debitNotes" | "purchaseReturns" | "items" | "zatca" | "treasuries" | "branches" | "warehouses" | "assets" | "stockMoves" | "payments" | "endCustomers";
export const DATASETS: { key: DatasetKey; en: string; ar: string; dated: boolean }[] = [
  { key: "trial", en: "Trial balance & account balances", ar: "ميزان المراجعة وأرصدة الحسابات", dated: true },
  { key: "branchBal", en: "Balances by branch", ar: "أرصدة الحسابات حسب الفرع", dated: false },
  { key: "partyBal", en: "Customer & supplier balances", ar: "أرصدة العملاء والموردين", dated: false },
  { key: "accounts", en: "Chart of accounts", ar: "دليل الحسابات", dated: false },
  { key: "parties", en: "Customers & suppliers", ar: "العملاء والموردون", dated: false },
  { key: "entries", en: "Journal entries (headers)", ar: "القيود اليومية (الترويسة)", dated: true },
  { key: "lines", en: "Journal lines", ar: "أسطر القيود", dated: true },
  { key: "sales", en: "Sales invoices", ar: "فواتير المبيعات", dated: true },
  { key: "purchases", en: "Purchase invoices (headers)", ar: "فواتير المشتريات (الترويسة)", dated: true },
  { key: "salesReturns", en: "Sales returns", ar: "مرتجعات المبيعات", dated: true },
  { key: "debitNotes", en: "Sales debit notes", ar: "الإشعارات المدينة", dated: true },
  { key: "purchaseReturns", en: "Purchase returns", ar: "مرتجعات المشتريات", dated: true },
  { key: "items", en: "Document items (one row per item)", ar: "بنود المستندات (سطر لكل بند)", dated: true },
  { key: "payments", en: "Customer & supplier payments", ar: "المدفوعات (عملاء وموردون)", dated: false },
  { key: "zatca", en: "ZATCA documents & units", ar: "مستندات هيئة الزكاة ووحداتها", dated: false },
  { key: "treasuries", en: "Treasuries & banks", ar: "الخزائن والبنوك", dated: false },
  { key: "branches", en: "Branches", ar: "الفروع", dated: false },
  { key: "warehouses", en: "Warehouses", ar: "المستودعات", dated: false },
  { key: "assets", en: "Fixed assets", ar: "الأصول الثابتة", dated: false },
  { key: "stockMoves", en: "Stock movements", ar: "حركات المخزون", dated: false },
  { key: "endCustomers", en: "Service-center customers", ar: "عملاء مراكز الصيانة", dated: false },
  { key: "products", en: "Products (organization branches)", ar: "الأصناف (فروع المنشأة)", dated: false },
];
export function exportFileName(orgName: string, d: string): string {
  const base = orgName.replace(/[^\p{L}\p{N}_-]+/gu, "_").replace(/^_+|_+$/g, "").slice(0, 40) || "export";
  return `${base}-backup-${d}.xlsx`;
}

/** من يحق له التصدير: مدير المنصة، أو مالك المنشأة نفسها (ليس أي مستخدم متعدد الفروع). */
export const canExportData = (isAdmin: boolean, ownerId: string | null | undefined, userId: string | null | undefined): boolean =>
  isAdmin || (!!ownerId && !!userId && ownerId === userId);
