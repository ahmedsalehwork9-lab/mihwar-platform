// =============================================================
// src/pages/accounting/period/branchLockLogic.ts
// إقفال الفترة لكل فرع — منطق نقي: التحقق من التاريخ، رسائل الأخطاء، وبناء صفوف الفروع.
// Per-branch period lock helpers (pure).
// =============================================================
export type BranchLockRow = { id: number; name: string; lock: string | null };
export type LockCheck = "empty" | "bad_format" | "not_ended" | "not_after" | null;

/** الإقفال لتاريخ انتهى فعلًا (قبل اليوم) وأحدث من الإقفال الحالي إن وُجد. */
export function validateThrough(through: string, today: string, current: string | null): LockCheck {
  if (!through) return "empty";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(through)) return "bad_format";
  if (through >= today) return "not_ended";
  if (current && through <= current) return "not_after";
  return null;
}
export const checkMessage = (c: Exclude<LockCheck, null>, ar: boolean): string =>
  c === "empty" ? (ar ? "اختر تاريخ الإقفال." : "Choose the closing date.")
  : c === "bad_format" ? (ar ? "تاريخ غير صالح." : "Invalid date.")
  : c === "not_ended" ? (ar ? "لا يمكن إقفال فترة لم تنتهِ بعد؛ اختر تاريخًا قبل اليوم." : "A period that has not ended cannot be closed; pick a date before today.")
  : (ar ? "التاريخ يجب أن يكون بعد الإقفال الحالي (لإرجاعه استخدم «إعادة فتح»)." : "The date must be after the current lock (use Reopen to move it back).");

export function buildBranchRows(branches: { id: number; name?: string | null }[], locks: Map<number, string>): BranchLockRow[] {
  return branches.map((b) => ({ id: b.id, name: (b.name ?? "").trim() || `#${b.id}`, lock: locks.get(b.id) ?? null })).sort((a, b) => a.name.localeCompare(b.name, "ar"));
}

export function friendlyBranchLockError(msg: string, ar: boolean): string {
  if (/gl_branch_period_set_lock|schema cache|PGRST202|does not exist|Could not find the function/i.test(msg)) return ar ? "يلزم تنفيذ ترقية قاعدة البيانات الخاصة بإقفال الفروع أولًا." : "The branch-lock database upgrade has not been applied yet.";
  if (/only an administrator/i.test(msg)) return ar ? "تغيير الإقفال للمدير فقط." : "Only an administrator can change the period lock.";
  if (/reason is required/i.test(msg)) return ar ? "السبب إلزامي." : "A reason is required.";
  if (/draft entries exist/i.test(msg)) return ar ? "توجد قيود مسودة لهذا الفرع ضمن الفترة؛ رحّلها أو احذفها أولًا." : "This branch has draft entries in the period; post or delete them first.";
  if (/does not belong/i.test(msg)) return ar ? "الفرع لا يتبع المنشأة." : "The branch does not belong to the organization.";
  return msg;
}
/** رسالة المنع الصادرة من الحارس عند الترحيل في فترة فرع مقفلة (للعرض في بقية الشاشات). */
export const isBranchPeriodError = (msg: string): boolean => /branch period is closed/i.test(msg);
