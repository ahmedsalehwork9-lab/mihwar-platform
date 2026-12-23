// =============================================================
// src/pages/lib/branchAccountGuard.ts
// رسالة مفهومة عندما يرفض الخادم فاتورة تستخدم حسابًا يخص فرعًا آخر (sql/branch_account_guard.sql).
// =============================================================
export function friendlyBranchAccountError(msg: string, ar: boolean): string | null {
  const m = /cross-branch account used \((\S+) ([^,]+), owned by branch (\d+), invoice branch (\d+)\)/i.exec(msg || ""); if (!m) return null;
  const acc = `${m[1]} ${m[2].trim()}`;
  return ar ? `لم تُحفظ الفاتورة: تستخدم حسابًا يخص فرعًا آخر (${acc}). صحّح ربط حسابات هذا الفرع من إعدادات الشركة والفروع (بطاقة جاهزية الفرع).`
            : `Invoice not saved: it uses an account that belongs to another branch (${acc}). Fix this branch's account links in Company & Branches settings (readiness card).`;
}
