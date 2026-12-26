// =============================================================
// قائمة فحص إقفال الشهر — منطق صرف (بلا شبكة). كل بند: سليم / تنبيه / مانع.
// استشاري فقط: قاعدة الإقفال على الخادم لا تتغير. المدخل null = تعذّر الفحص (يُتخطّى البند).
// =============================================================
export type CheckInputs = {
  ym: string;
  drafts: number;
  unbalanced: number;
  pendingApproval: number | null;
  overdueRecurring: { name: string; next_run: string }[] | null;
  depreciation: { count: number; amount: number } | null;
  prepaidDue: number | null;
  openBankStatements: number | null;
};
export type CheckLevel = "ok" | "warn" | "block";
export type CheckItem = { id: string; level: CheckLevel; count: number; en: string; ar: string; hintEn: string; hintAr: string };

const item = (id: string, count: number, bad: CheckLevel, en: string, ar: string, hintEn: string, hintAr: string): CheckItem =>
  ({ id, count, level: count > 0 ? bad : "ok", en, ar, hintEn, hintAr });

export function buildChecklist(i: CheckInputs): CheckItem[] {
  const out: CheckItem[] = [
    item("drafts", i.drafts, "block", "Draft entries", "قيود مسودة", "Post or delete them — closing is blocked while drafts exist.", "رحّلها أو احذفها — الإقفال ممنوع مع وجود مسودات."),
    item("unbalanced", i.unbalanced, "warn", "Unbalanced posted entries", "قيود مرحّلة غير متوازنة", "Open the integrity page and correct them with a reversing entry.", "افتح صفحة سلامة البيانات وصحّحها بقيد عكسي."),
  ];
  if (i.pendingApproval != null) out.push(item("pending", i.pendingApproval, "warn", "Entries awaiting approval", "قيود بانتظار الاعتماد", "Approve or reject them from the approvals page.", "اعتمدها أو ارفضها من صفحة الاعتمادات."));
  if (i.overdueRecurring != null) out.push(item("recurring", i.overdueRecurring.length, "warn", "Recurring entries not generated", "قيود متكررة لم تُولَّد", "Open Journal > Recurring and generate them.", "افتح القيود > المتكررة وولّدها."));
  if (i.depreciation != null) out.push(item("depreciation", i.depreciation.count, "warn", "Assets with depreciation not posted", "أصول إهلاكها غير مرحّل", "Use “Post depreciation” on the Assets page.", "استخدم «ترحيل الإهلاك» من صفحة الأصول."));
  if (i.prepaidDue != null) out.push(item("prepaid", i.prepaidDue, "warn", "Prepaid installments due and not posted", "أقساط مصروفات مقدّمة مستحقة غير مرحّلة", "Post them from the Prepaid expenses page.", "رحّلها من صفحة المصروفات المقدّمة."));
  if (i.openBankStatements != null) out.push(item("bank", i.openBankStatements, "warn", "Bank statements not reconciled", "كشوف بنكية غير مسوّاة", "Finish matching and mark them reconciled.", "أكمل المطابقة واعتمد التسوية."));
  return out;
}

export function checklistSummary(items: readonly CheckItem[]): { block: number; warn: number; ok: number; ready: boolean } {
  const block = items.filter((x) => x.level === "block").length;
  const warn = items.filter((x) => x.level === "warn").length;
  return { block, warn, ok: items.length - block - warn, ready: block === 0 && warn === 0 };
}
