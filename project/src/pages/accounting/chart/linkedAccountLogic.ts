// =============================================================
// src/pages/accounting/chart/linkedAccountLogic.ts
// إضافة مورد / عميل / خزنة / بنك من دليل الحسابات: يُنشأ حساب فرعي تحت الحساب الأب المناسب
// ويُربط بسجل الطرف (gl_parties) أو الخزنة (gl_treasuries). دوال نقية قابلة للاختبار — بلا قاعدة بيانات.
// Add a supplier / customer / cash box / bank straight from the chart of accounts (pure logic).
// =============================================================
import type { AccType, GLAccount } from "../../lib/accountingDb";
import { nextChildCode, normalizeText } from "./chartLogic";

export type LinkedKind = "supplier" | "customer" | "cash" | "bank";
export const LINKED_KINDS: LinkedKind[] = ["supplier", "customer", "cash", "bank"];

type Spec = { type: AccType; code: string; re: RegExp; not?: RegExp };
const SPEC: Record<LinkedKind, Spec> = {
  supplier: { type: "liability", code: "2101", re: /مورد|supplier|payable|دائنون/, not: /ضريبه|مصروف|راتب|رواتب|مستحقه/ },
  customer: { type: "asset", code: "1103", re: /عميل|عملاء|customer|receivable|مدينون/, not: /ضريبه|مخزون|مصروف/ },
  cash: { type: "asset", code: "1101", re: /صندوق|خزنه|خزينه|نقديه|cash/, not: /بنك|bank|ضريبه/ },
  bank: { type: "asset", code: "1102", re: /بنك|bank/, not: /ضريبه/ },
};
export const kindAccType = (k: LinkedKind): AccType => SPEC[k].type;
export const isTreasuryKind = (k: LinkedKind): boolean => k === "cash" || k === "bank";

const live = (a: GLAccount): boolean => a.is_active !== false;

/** الحساب الأب الافتراضي: بالكود القياسي أولًا (2101/1103/1101/1102) ثم بالاسم. null إن لم يوجد. */
export function resolveParent(kind: LinkedKind, accounts: GLAccount[]): GLAccount | null {
  const s = SPEC[kind];
  const pool = accounts.filter((a) => a.type === s.type && live(a));
  const byCode = pool.find((a) => a.code === s.code);
  if (byCode) return byCode;
  const hits = pool.filter((a) => { const n = normalizeText(a.name) + " " + normalizeText(a.name_en ?? ""); return s.re.test(n) && !(s.not && s.not.test(n)); });
  return hits.sort((x, y) => x.code.length - y.code.length || x.code.localeCompare(y.code))[0] ?? null;
}

/** الحسابات المسموح اختيارها أبًا يدويًا: النشطة من النوع المناسب فقط. */
export const parentCandidates = (kind: LinkedKind, accounts: GLAccount[]): GLAccount[] =>
  accounts.filter((a) => a.type === SPEC[kind].type && live(a)).sort((x, y) => x.code.localeCompare(y.code, "en", { numeric: true }));

/** إن كان الحساب الأب هو حساب العملاء أو الموردين (أو أحد فروعهما) فنوع الطرف المقابل، وإلا null. */
export function partyKindOfParent(parent: GLAccount | null | undefined, accounts: GLAccount[]): "customer" | "supplier" | null {
  if (!parent) return null;
  const roots: Array<["customer" | "supplier", number | undefined]> = [["customer", resolveParent("customer", accounts)?.id], ["supplier", resolveParent("supplier", accounts)?.id]];
  const byId = new Map(accounts.map((x) => [x.id, x] as const)); const seen = new Set<number>();
  for (let cur: GLAccount | undefined = parent; cur && !seen.has(cur.id); cur = cur.parent_id != null ? byId.get(cur.parent_id) : undefined) {
    seen.add(cur.id); const hit = roots.find(([, id]) => id === cur!.id); if (hit) return hit[0];
  }
  return null;
}

export const suggestCode = (accounts: GLAccount[], parent: GLAccount | null): string => (parent ? nextChildCode(accounts, parent.id) : "");

export const sameName = (a: string, b: string): boolean => { const x = normalizeText(a).replace(/\s+/g, " ").trim(); return x !== "" && x === normalizeText(b).replace(/\s+/g, " ").trim(); };

/** IBAN: حروف/أرقام بعد حذف المسافات + فحص mod-97 الدولي. */
export function normalizeIban(s: string): string { return (s || "").replace(/\s+/g, "").toUpperCase(); }
export function isValidIban(raw: string): boolean {
  const s = normalizeIban(raw);
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(s)) return false;
  const moved = s.slice(4) + s.slice(0, 4);
  let rem = 0;
  for (const ch of moved) { const v = ch >= "A" && ch <= "Z" ? String(ch.charCodeAt(0) - 55) : ch; for (const d of v) rem = (rem * 10 + Number(d)) % 97; }
  return rem === 1;
}

/** مدة الائتمان الافتراضية (أيام) عند إنشاء عميل أو مورد جديد؛ يمكن تغييرها في النموذج (0 = استحقاق فوري) */
export const DEFAULT_CREDIT_DAYS = 30;

export type LinkedInput = {
  kind: LinkedKind; name: string; nameEn: string; parent: GLAccount | null; code: string;
  phone: string; tax: string; creditDays: string; branchId: number | null;
  openingBalance: string; bankName: string; accountNumber: string; iban: string;
};
export type LinkedErr = "name" | "parent" | "code" | "codeDup" | "accDup" | "partyDup" | "treasuryDup" | "credit" | "opening" | "iban";

/** يتحقق قبل الإنشاء. existing = أسماء الأطراف/الخزن الموجودة لنفس النوع. */
export function validateLinked(i: LinkedInput, accounts: GLAccount[], existing: { parties: string[]; treasuries: string[] }): LinkedErr | null {
  if (!i.name.trim()) return "name";
  if (!i.parent) return "parent";
  const code = i.code.trim();
  if (!code) return "code";
  if (accounts.some((a) => a.code === code)) return "codeDup";
  if (accounts.some((a) => (a.parent_id ?? null) === i.parent!.id && sameName(a.name, i.name))) return "accDup";
  if (isTreasuryKind(i.kind)) {
    if (existing.treasuries.some((n) => sameName(n, i.name))) return "treasuryDup";
    if (i.openingBalance.trim() !== "" && !Number.isFinite(Number(i.openingBalance))) return "opening";
    if (i.kind === "bank" && i.iban.trim() !== "" && !isValidIban(i.iban)) return "iban";
  } else {
    if (existing.parties.some((n) => sameName(n, i.name))) return "partyDup";
    if (i.creditDays.trim() !== "") { const d = Number(i.creditDays); if (!Number.isInteger(d) || d < 0 || d > 3650) return "credit"; }
  }
  return null;
}

const nz = (s: string): string | null => (s.trim() === "" ? null : s.trim());

export const accountPayload = (i: LinkedInput, orgId: number) => ({
  organization_id: orgId, code: i.code.trim(), name: i.name.trim(), name_en: nz(i.nameEn), type: i.parent!.type,
  parent_id: i.parent!.id, is_group: false, is_active: true,
});
export const partyPayload = (i: LinkedInput, orgId: number, accountId: number) => ({
  organization_id: orgId, branch_id: i.branchId, type: i.kind as "supplier" | "customer", name: i.name.trim(), account_id: accountId,
  phone: nz(i.phone), tax_number: nz(i.tax), credit_days: i.creditDays.trim() === "" ? 0 : Number(i.creditDays),
});
export const treasuryPayload = (i: LinkedInput, orgId: number, accountId: number) => ({
  organization_id: orgId, branch_id: i.branchId, name: i.name.trim(), kind: i.kind as "cash" | "bank", account_id: accountId,
  opening_balance: i.openingBalance.trim() === "" ? 0 : Number(i.openingBalance), is_active: true,
  ...(i.kind === "bank" ? { bank_name: nz(i.bankName), account_number: nz(i.accountNumber), iban: nz(normalizeIban(i.iban)) } : {}),
});

// ───────────── قاعدة الحساب الأب: يتحوّل «تجميعي» عند أول ابن، ويُرفض إن كان عليه حركة ─────────────
// Parent rule: the first child turns a clean leaf parent into a group account; a parent with movements/links refuses children.
export type AccountUsage = { lines: number; parties: number; treasuries: number; accountMap: number; assets: number; warehouses: number; posExpenses: number; children: number; openingLines?: number; openingNet?: number };
export const EMPTY_USAGE: AccountUsage = { lines: 0, parties: 0, treasuries: 0, accountMap: 0, assets: 0, warehouses: 0, posExpenses: 0, children: 0, openingLines: 0 };
/** سطور القيود الحقيقية = كل السطور − سطور القيود الافتتاحية (الافتتاحي لا يمنع الإضافة؛ يُنقل رصيده من «الأرصدة الافتتاحية»). */
export const realLines = (u: AccountUsage): number => Math.max(0, u.lines - (u.openingLines ?? 0));
/** مجموع الحركات والروابط (بدون الأبناء وبدون القيود الافتتاحية). */
export const usageTotal = (u: AccountUsage): number => realLines(u) + u.parties + u.treasuries + u.accountMap + u.assets + u.warehouses + u.posExpenses;

export type ParentDecision =
  | { ok: true; convert: boolean; legacy?: boolean }   // convert: يُحوَّل الأب إلى تجميعي بعد إنشاء الابن
  | { ok: false; reason: "inactive" | "inUse" };

/** القرار: تجميعي ← مسموح. نشط بلا استخدام ← مسموح + يتحوّل تجميعيًا. عليه حركة/ربط ← مرفوض.
 *  حالة موروثة: أب غير تجميعي لديه أبناء أصلًا وعليه حركة ← يُسمح بإضافة ابن بلا تحويل (لا نغيّر وضعًا قائمًا ولا نمسّ قيوده). */
export function decideParent(parent: { is_group: boolean; is_active?: boolean }, u: AccountUsage): ParentDecision {
  if (parent.is_active === false) return { ok: false, reason: "inactive" };
  if (parent.is_group) return { ok: true, convert: false };
  if (usageTotal(u) === 0) return { ok: true, convert: true };
  if (u.children > 0) return { ok: true, convert: false, legacy: true };
  return { ok: false, reason: "inUse" };
}

/** وصف الاستخدام بنص قصير (عربي/إنجليزي) لرسالة الرفض. */
export function usageSummary(u: AccountUsage, ar: boolean): string {
  const p: [number, string, string][] = [
    [realLines(u), "journal lines", "سطر قيد"], [u.parties, "customers/suppliers", "عميل/مورد"], [u.treasuries, "cash/bank", "خزنة/بنك"],
    [u.accountMap, "account mappings", "ربط حسابات"], [u.assets, "fixed assets", "أصل ثابت"], [u.warehouses, "warehouses", "مخزن"], [u.posExpenses, "POS expenses", "مصروف نقطة بيع"],
  ];
  const base = p.filter(([n]) => n > 0).map(([n, e, a]) => `${n} ${ar ? a : e}`).join(ar ? "، " : ", ");
  return base;
}

/** رسالة الرفض الجاهزة للعرض. */
export function blockedMessage(reason: "inactive" | "inUse", u: AccountUsage, ar: boolean): string {
  if (reason === "inactive") return ar ? "الحساب الأب غير نشط — اختر حسابًا نشطًا." : "The parent account is inactive — pick an active one.";
  const s = usageSummary(u, ar);
  return ar
    ? `هذا الحساب عليه حركة/ربط (${s}) فلا يقبل حسابات فرعية. اختر حسابًا تجميعيًا آخر، أو أنشئ حسابًا تجميعيًا جديدًا ثم أضف تحته.${(u.openingLines ?? 0) > 0 ? " وإن كانت الحركة رصيدًا افتتاحيًا فيمكن نقله إلى حساب فرعي من «الأرصدة الافتتاحية»." : ""}`
    : `This account has activity/links (${s}), so it cannot have sub-accounts. Pick another group account, or create a new group account and add under it.${(u.openingLines ?? 0) > 0 ? " If it is an opening balance, move it to a sub-account from “Opening balances”." : ""}`;
}
