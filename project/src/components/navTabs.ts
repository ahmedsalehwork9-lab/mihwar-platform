// =============================================================
// navTabs.ts — دمج صفحات متقاربة تحت إدخال واحد في القائمة الجانبية مع شريط تبويبات.
// لا تُحذف صفحة ولا تتغير مساراتها؛ القائمة تعرض إدخالًا واحدًا (المحور) وباقي الصفحات تظهر كتبويبات.
// منطق نقي قابل للاختبار.
// مفتاح الصفحة: اسم الصفحة، أو accounting:<قسم> لأقسام صفحة الحسابات.
// =============================================================
export type TabDef = { page: string; labelEn: string; labelAr: string };
export type TabFamily = { key: string; hub: string; tabs: TabDef[] };

export const TAB_FAMILIES: TabFamily[] = [
  { key: "reports", hub: "reports-center", tabs: [
    { page: "reports-center", labelEn: "Overview", labelAr: "نظرة عامة" },
    { page: "manager-dashboard", labelEn: "Manager Dashboard", labelAr: "لوحة المدير" },
    { page: "business-analytics", labelEn: "Business Analytics", labelAr: "تحليلات الأعمال" },
    { page: "profitability", labelEn: "Profitability", labelAr: "ربحية المبيعات" },
    { page: "cash-forecast", labelEn: "Cash Forecast", labelAr: "توقع النقدية" },
    { page: "monthly-financial", labelEn: "Monthly Financial", labelAr: "التقرير الشهري" },
    { page: "report-builder", labelEn: "Report Builder", labelAr: "مُنشئ التقارير" },
    { page: "reports", labelEn: "Business Reports", labelAr: "تقارير الأعمال" },
  ] },
  { key: "setup", hub: "accounting:chart", tabs: [
    { page: "accounting:chart", labelEn: "Chart of Accounts", labelAr: "دليل الحسابات" },
    { page: "accounting:opening", labelEn: "Opening Balances", labelAr: "الأرصدة الافتتاحية" },
  ] },
  { key: "treasury", hub: "accounting:treasury", tabs: [
    { page: "accounting:treasury", labelEn: "Cash & Banks", labelAr: "الخزن والبنوك" },
    { page: "bank-reconciliation", labelEn: "Bank Reconciliation", labelAr: "التسوية البنكية" },
    { page: "sales-reconciliation", labelEn: "Sales Reconciliation", labelAr: "تسوية المبيعات" },
  ] },
  { key: "acc-reports", hub: "accounting:ledger", tabs: [
    { page: "accounting:ledger", labelEn: "Ledger", labelAr: "كشف حساب" },
    { page: "accounting:trial", labelEn: "Trial Balance", labelAr: "ميزان المراجعة" },
    { page: "accounting:statements", labelEn: "Financial Statements", labelAr: "القوائم المالية" },
  ] },
  { key: "control", hub: "accounting:integrity", tabs: [
    { page: "accounting:integrity", labelEn: "Data Integrity", labelAr: "سلامة البيانات" },
    { page: "accounting:period", labelEn: "Period Closing", labelAr: "إقفال الفترات" },
    { page: "accounting:approvals", labelEn: "Approvals", labelAr: "الاعتمادات" },
    { page: "accounting:audit", labelEn: "Audit Log", labelAr: "سجل التدقيق" },
  ] },
  { key: "purchases", hub: "purchase-invoices", tabs: [
    { page: "purchase-invoices", labelEn: "Invoices", labelAr: "الفواتير" },
    { page: "purchase-returns", labelEn: "Returns", labelAr: "المرتجعات" },
    { page: "landed-cost", labelEn: "Landed Cost", labelAr: "تكلفة الاستيراد" },
    { page: "supplier-payments", labelEn: "Supplier Payments", labelAr: "سداد الموردين" },
  ] },
  { key: "inventory", hub: "inventory", tabs: [
    { page: "inventory", labelEn: "Items", labelAr: "الأصناف" },
    { page: "item-movement", labelEn: "Item Movement", labelAr: "حركة الصنف" },
    { page: "branch-transfer", labelEn: "Branch Transfer", labelAr: "تحويل بين الفروع" },
    { page: "goods-issue", labelEn: "Goods Issue", labelAr: "إخراج بضاعة" },
    { page: "stock-in", labelEn: "Stock In", labelAr: "إدخال بضاعة" },
    { page: "stock-adjustments", labelEn: "Stock Count", labelAr: "الجرد والتسويات" },
    { page: "reorder", labelEn: "Reorder", labelAr: "إعادة الطلب" },
    { page: "item-quality", labelEn: "Data Quality", labelAr: "جودة الأصناف" },
    { page: "item-alternates", labelEn: "Alternatives", labelAr: "بدائل الأصناف" },
    { page: "inventory-analytics", labelEn: "Inventory Reports", labelAr: "تقارير المخزون" },
  ] },
  { key: "parties", hub: "accounting:parties", tabs: [
    { page: "accounting:parties", labelEn: "Customers & Suppliers", labelAr: "العملاء والموردون" },
    { page: "party-import", labelEn: "Import", labelAr: "استيراد" },
  ] },
  { key: "assets", hub: "accounting:assets", tabs: [
    { page: "accounting:assets", labelEn: "Fixed Assets", labelAr: "الأصول" },
    { page: "accounting:prepaid", labelEn: "Prepaid Expenses", labelAr: "المصروفات المقدمة" },
    { page: "fixed-expenses", labelEn: "Fixed Expenses", labelAr: "المصروفات الثابتة" },
  ] },
  { key: "reps", hub: "sales-reps", tabs: [
    { page: "sales-reps", labelEn: "Salespeople", labelAr: "المناديب" },
    { page: "sales-targets", labelEn: "Targets & Commissions", labelAr: "الأهداف والعمولات" },
    { page: "discount-rules", labelEn: "Discount Rules", labelAr: "قواعد الخصم" },
    { page: "loyalty", labelEn: "Loyalty Points", labelAr: "نقاط الولاء" },
    { page: "end-customers", labelEn: "Service-center Customers", labelAr: "عملاء مراكز الصيانة" },
  ] },
  { key: "sales-docs", hub: "sales-invoice", tabs: [
    { page: "sales-invoice", labelEn: "Invoices", labelAr: "الفواتير" },
    { page: "accounting:sales-returns", labelEn: "Returns", labelAr: "المرتجعات" },
    { page: "debit-note", labelEn: "Debit Notes", labelAr: "إشعارات المدين" },
    { page: "delivery-notes", labelEn: "Delivery Notes", labelAr: "مذكرات التسليم" },
    { page: "receipt-allocation", labelEn: "Link Receipts", labelAr: "ربط السندات" },
    { page: "installments", labelEn: "Installments", labelAr: "الأقساط" },
    { page: "accounting:sales-items", labelEn: "Sales by Items", labelAr: "المبيعات بالأصناف" },
  ] },
  { key: "pos", hub: "pos", tabs: [
    { page: "pos", labelEn: "POS", labelAr: "نقاط البيع" },
    { page: "accounting:pos-ledger", labelEn: "POS Ledger", labelAr: "دفتر نقاط البيع" },
  ] },
  { key: "quotes", hub: "quotation", tabs: [
    { page: "quotation", labelEn: "Quotations", labelAr: "عروض الأسعار" },
    { page: "quotation-followup", labelEn: "Follow-up", labelAr: "متابعة العروض" },
    { page: "price-lists", labelEn: "Price Lists", labelAr: "قوائم الأسعار" },
  ] },
];

/** مفتاح الموضع الحالي: صفحة الحسابات تُميَّز بقسمها */
export function navKey(page: string, accSection?: string | null): string {
  return page === "accounting" ? `accounting:${accSection || "journal"}` : page;
}

/** العائلة التي تنتمي لها الصفحة (كمحور أو كتبويب) */
export function familyOf(page: string): TabFamily | null {
  return TAB_FAMILIES.find((f) => f.tabs.some((t) => t.page === page)) ?? null;
}
/** هل الصفحة تبويب غير محوري (تُخفى من القائمة الجانبية)؟ */
export function isHiddenTab(page: string | undefined): boolean {
  if (!page) return false;
  const f = familyOf(page); return !!f && f.hub !== page;
}
/** تبويبات العائلة المسموحة للمستخدم */
export function visibleTabs(f: TabFamily, can: (page: string) => boolean): TabDef[] {
  return f.tabs.filter((t) => can(t.page));
}
/** هل يظهر إدخال المحور في القائمة؟ إن كانت أي صفحة من العائلة مسموحة */
export function hubVisible(page: string, can: (page: string) => boolean): boolean {
  const f = familyOf(page); return f ? visibleTabs(f, can).length > 0 : can(page);
}
/** وجهة النقر على إدخال المحور: المحور إن كان مسموحًا وإلا أول تبويب مسموح */
export function hubTarget(page: string, can: (page: string) => boolean): string {
  const f = familyOf(page); if (!f) return page;
  return can(f.hub) ? f.hub : visibleTabs(f, can)[0]?.page ?? page;
}
/** هل إدخال المحور نشط عند الوقوف على صفحة ما؟ */
export function hubActive(hubPage: string, current: string): boolean {
  const f = familyOf(hubPage); return f ? f.tabs.some((t) => t.page === current) : hubPage === current;
}

/** طيّ مجموعات القائمة الجانبية: يُخزَّن موضع الصفحة وقت الطيّ، فيزول الطيّ تلقائيًا عند أي تنقّل. */
export type FoldMap = Record<string, string>;
export function isFolded(m: FoldMap, group: string, cur: string): boolean {
  return m[group] === cur;
}
/** الضغط على مجموعة مفتوحة يطويها، وعلى مطويّة يفتحها (دون تغيير الصفحة). */
export function toggleFold(m: FoldMap, group: string, cur: string): FoldMap {
  const n: FoldMap = { ...m };
  if (n[group] === cur) delete n[group]; else n[group] = cur;
  return n;
}
