// =============================================================
// exportLogic.ts — تجهيز صفوف قاعدة البيانات لملف Excel (قراءة فقط، منطق صرف).
// =============================================================
export type Cell = string | number | boolean | null;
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
export function flattenRow(r: Record<string, unknown>, skip: string[] = []): Record<string, Cell> {
  const out: Record<string, Cell> = {};
  for (const k of Object.keys(r)) if (!skip.includes(k)) out[k] = safeText(toCell(r[k]));
  return out;
}
/** صفوف → مصفوفة مصفوفات بترويسة موحّدة (اتحاد كل المفاتيح بترتيب أول ظهور). */
export function toAoa(rows: Record<string, Cell>[]): Cell[][] {
  const keys: string[] = []; const seen = new Set<string>();
  for (const r of rows) for (const k of Object.keys(r)) if (!seen.has(k)) { seen.add(k); keys.push(k); }
  return [keys, ...rows.map((r) => keys.map((k) => (k in r ? r[k] : null)))];
}
export function sheetName(s: string): string { return s.replace(/[\\/?*[\]:]/g, "_").slice(0, 31) || "Sheet"; }
export type DatasetKey = "accounts" | "parties" | "entries" | "lines" | "sales" | "purchases" | "products";
export const DATASETS: { key: DatasetKey; en: string; ar: string; dated: boolean }[] = [
  { key: "accounts", en: "Chart of accounts", ar: "دليل الحسابات", dated: false },
  { key: "parties", en: "Customers & suppliers", ar: "العملاء والموردون", dated: false },
  { key: "entries", en: "Journal entries (headers)", ar: "القيود اليومية (الترويسة)", dated: true },
  { key: "lines", en: "Journal lines", ar: "أسطر القيود", dated: true },
  { key: "sales", en: "Sales invoices", ar: "فواتير المبيعات", dated: true },
  { key: "purchases", en: "Purchase invoices (headers)", ar: "فواتير المشتريات (الترويسة)", dated: true },
  { key: "products", en: "Products (my branches)", ar: "الأصناف (فروعي)", dated: false },
];
export function exportFileName(orgName: string, d: string): string {
  const base = orgName.replace(/[^\p{L}\p{N}_-]+/gu, "_").replace(/^_+|_+$/g, "").slice(0, 40) || "export";
  return `${base}-backup-${d}.xlsx`;
}

/** من يحق له التصدير: مدير المنصة، أو مالك المنشأة نفسها (ليس أي مستخدم متعدد الفروع). */
export const canExportData = (isAdmin: boolean, ownerId: string | null | undefined, userId: string | null | undefined): boolean =>
  isAdmin || (!!ownerId && !!userId && ownerId === userId);
