// =============================================================
// src/pages/lib/branchAccounts.ts
// اختيار حسابات الإيراد/المردودات تلقائيًا حسب فرع المستند.
// الدليل مشترك بين الفروع (محاسب واحد لعدة فروع)، والفصل هنا في الاختيار الافتراضي والترحيل التلقائي فقط.
// Branch-aware default account picks. The chart stays shared; only the automatic choice is per-branch.
// =============================================================
import type { GLAccount } from "./accountingDb";

type MapRowLite = { branch_id: number | null; role: string; account_id: number };

const norm = (s: string): string => String(s || "").toLowerCase().replace(/[\u064B-\u065F\u0670ـ]/g, "").replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/[\s_\-–—]/g, "");
const RET_WORDS = ["مردود", "مرتجع", "return"];
/** حساب مردودات/مرتجعات (بالاسم). */
export const isReturnsLike = (a: Pick<GLAccount, "name">): boolean => { const n = norm(a.name); return RET_WORDS.some((w) => n.includes(w)); };

const live = (a: GLAccount): boolean => !a.is_group && a.is_active !== false;

/**
 * حسابات مردودات المبيعات المرشّحة لفرع: إن وُجد حساب/حسابات مخصصة للفرع (branch_id) فهي وحدها،
 * وإلا الحسابات المشتركة (branch_id فارغ). لا تُرجع حسابات فروع أخرى أبدًا.
 */
export function salesReturnsCandidates(accounts: GLAccount[], branchId: number | null | undefined): GLAccount[] {
  const all = accounts.filter((a) => a.type === "revenue" && live(a) && isReturnsLike(a));
  const own = branchId == null ? [] : all.filter((a) => a.branch_id === branchId);
  if (own.length) return own;
  return all.filter((a) => a.branch_id == null);
}

/** حساب إيراد المبيعات الافتراضي لفرع: الربط (gl_account_map) ثم حساب الإيراد المخصص للفرع (غير المردودات). */
export function defaultRevenueAccountId(accounts: GLAccount[], map: MapRowLite[], branchId: number | null | undefined): number | null {
  if (branchId != null) {
    const m = map.find((r) => r.role === "revenue" && r.branch_id === branchId);
    if (m) return m.account_id;
    const own = accounts.filter((a) => a.type === "revenue" && live(a) && !isReturnsLike(a) && a.branch_id === branchId);
    if (own.length === 1) return own[0].id;
  }
  return map.find((r) => r.role === "revenue" && r.branch_id == null)?.account_id ?? null;
}

/** إيراد نقطة البيع: ربط الفرع، ثم حساب الفرع، ثم أول حساب إيراد غير مردودات (السلوك القديم لمنشآت بلا ربط). */
export function posRevenueAccountId(accounts: GLAccount[], map: MapRowLite[], branchId: number | null | undefined): number | null {
  const d = defaultRevenueAccountId(accounts, map, branchId);
  const ok = (id: number | null): number | null => (id != null && accounts.some((a) => a.id === id && a.type === "revenue" && live(a)) ? id : null);
  return ok(d) ?? accounts.find((a) => a.type === "revenue" && live(a) && !isReturnsLike(a) && (a.branch_id == null || a.branch_id === branchId))?.id ?? accounts.find((a) => a.type === "revenue" && live(a))?.id ?? null;
}

/**
 * قائمة «حساب الإيراد» لمستخدم فرع مقفل: إيراد فرعه فقط (إن وُجد حساب مخصص للفرع)، وإلا الحسابات المشتركة؛
 * لا مردودات ولا حسابات فروع أخرى. غير المقفل (محاسب/مالك) يرى القائمة كاملة.
 */
export function revenueOptionsForUser(accounts: GLAccount[], branchId: number | null | undefined, locked: boolean): GLAccount[] {
  const all = accounts.filter((a) => a.type === "revenue" && live(a));
  if (!locked) return all;
  const sales = all.filter((a) => !isReturnsLike(a));
  const own = branchId == null ? [] : sales.filter((a) => a.branch_id === branchId);
  return own.length ? own : sales.filter((a) => a.branch_id == null);
}
