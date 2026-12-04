// =============================================================
// src/pages/branchSettings/docNumbers.ts
// بادئة ترقيم الفرع للعرض فقط (مثل DAL/2026/00021). الرقم المخزَّن في قاعدة البيانات لا يتغيّر.
// بلا بادئة يبقى الشكل القديم كما هو.
// =============================================================
export const normPrefix = (v: string | null | undefined): string => (v ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);

export function invoiceLabel(no: number, year: number, prefix?: string | null): string {
  const p = normPrefix(prefix);
  return p ? `${p}/${year}/${String(no).padStart(5, "0")}` : String(no);
}
/** للقوائم التي كانت تعرض «رقم/سنة» */
export function invoiceLabelLong(no: number, year: number, prefix?: string | null): string {
  return normPrefix(prefix) ? invoiceLabel(no, year, prefix) : `${no}/${year}`;
}
/** مرتجع المبيعات: R + بادئة الفرع (مثل RTHS/2026/00001)، وبلا بادئة الشكل القديم SR-سنة-رقم */
export function returnLabelFor(no: number, year: number, prefix?: string | null): string {
  const p = normPrefix(prefix);
  return p ? `R${p}/${year}/${String(no).padStart(5, "0")}` : `SR-${year}-${String(no).padStart(4, "0")}`;
}
