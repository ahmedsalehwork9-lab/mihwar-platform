// =============================================================
// src/pages/orders/utils/orderDateBranch.ts
// فلترة الطلبات بالتاريخ (من/إلى شاملة) وبالفرع — دوال نقية قابلة للاختبار.
// الفرع "يخص" الطلب لو كان هو الطالب أو المورّد.
// =============================================================

export type DateBranchOrder = {
  created_at: string;
  from_shop_id?: number | null;
  to_shop_id?: number | null;
};

/** "YYYY-MM-DD" محلي من تاريخ */
export const ymdLocal = (d: Date): string => {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

/** هل تاريخ الطلب داخل النطاق؟ (حدود شاملة، بالتوقيت المحلي) */
export function inDateRange(createdAt: string, from: string, to: string): boolean {
  if (!from && !to) return true;
  const ts = new Date(createdAt).getTime();
  if (Number.isNaN(ts)) return false;
  const fromMs = from ? new Date(from + "T00:00:00").getTime() : -Infinity;
  const toMs = to ? new Date(to + "T23:59:59.999").getTime() : Infinity;
  return ts >= fromMs && ts <= toMs;
}

/** الفرع: "all" أو معرّف المنشأة (نص) */
export function matchesBranch(o: DateBranchOrder, branch: string): boolean {
  if (!branch || branch === "all") return true;
  const id = Number(branch);
  return o.from_shop_id === id || o.to_shop_id === id;
}

export function matchesDateBranch(o: DateBranchOrder, from: string, to: string, branch: string): boolean {
  return inDateRange(o.created_at, from, to) && matchesBranch(o, branch);
}
