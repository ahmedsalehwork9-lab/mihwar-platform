// =============================================================
// readOnlyPages.ts — صفحات إدخال خالصة لا فائدة منها لحساب «قراءة فقط» (الخادم يمنع الحفظ أصلًا).
// تُحجَب بدل أن تُفتح نموذجًا لا يُحفظ. الصفحات المختلطة (قائمة + نموذج) تُحمى أزرارها داخليًا.
// =============================================================
export const ENTRY_ONLY_PAGES: readonly string[] = ["sales-invoice", "pos", "stock-adjustments"];
export function isEntryBlocked(page: string, readOnly: boolean, isAdmin: boolean): boolean {
  return readOnly && !isAdmin && ENTRY_ONLY_PAGES.includes(page);
}
