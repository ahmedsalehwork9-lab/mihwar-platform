// =============================================================
// src/pages/branchSettings/branchReadiness.ts
// «جاهزية الفرع المحاسبية» — دالة نقية: تفحص ما يلزم لترحيل فواتير الفرع على حساباته هو لا على حسابات فرع آخر.
// Branch accounting readiness (pure): flags missing links and cross-branch fallbacks. Read-only.
// =============================================================
import type { GLAccount, GLTreasury } from "../lib/accountingDb";
import { isReturnsLike, salesReturnsCandidates } from "../lib/branchAccounts";
import { branchOverride, effective, orgDefault } from "./branchLogic";
import type { MapRow, Wh } from "./branchLogic";

export type Level = "ok" | "warn" | "error";
export type ReadinessItem = { key: string; level: Level; ar: string; en: string; detail?: string };

type In = { branchId: number; accounts: GLAccount[]; map: MapRow[]; whs: Wh[]; treasuries: GLTreasury[] };

const live = (a: GLAccount): boolean => !a.is_group && a.is_active !== false;

export function branchReadiness({ branchId, accounts, map, whs, treasuries }: In): ReadinessItem[] {
  const acc = (id: number | null | undefined): GLAccount | undefined => (id == null ? undefined : accounts.find((a) => a.id === id));
  const out: ReadinessItem[] = [];
  const label = (a: GLAccount): string => `${a.code} ${a.name}`;

  // حساب فعّال لدور: موجود؟ يخص فرعًا آخر؟ يوجد حساب مخصص لهذا الفرع غير مربوط؟
  const roleItem = (role: string, ar: string, en: string, type: GLAccount["type"], opts: { fallbackId?: number | null; needsOwn?: boolean } = {}): void => {
    const own = branchOverride(map, branchId, role);
    const id = own ?? effective(map, branchId, role) ?? opts.fallbackId ?? null;
    const a = acc(id);
    if (!a || !live(a)) { out.push({ key: role, level: "error", ar: `${ar}: غير مربوط`, en: `${en}: not linked` }); return; }
    if (a.branch_id != null && a.branch_id !== branchId) { out.push({ key: role, level: "error", ar: `${ar}: مربوط بحساب فرع آخر`, en: `${en}: linked to another branch's account`, detail: label(a) }); return; }
    if (opts.needsOwn && own == null && a.branch_id !== branchId) {
      const mine = accounts.filter((x) => x.type === type && live(x) && x.branch_id === branchId && !isReturnsLike(x));
      if (mine.length) { out.push({ key: role, level: "warn", ar: `${ar}: يستخدم حساب المنشأة رغم وجود حساب مخصص للفرع`, en: `${en}: uses the company account although the branch has its own`, detail: `${label(a)} → ${mine.map(label).join(" / ")}` }); return; }
    }
    out.push({ key: role, level: "ok", ar: `${ar}: ${label(a)}`, en: `${en}: ${label(a)}` });
  };

  roleItem("revenue", "إيراد المبيعات", "Sales revenue", "revenue", { needsOwn: true });
  roleItem("output_vat", "ضريبة المخرجات", "Output VAT", "liability");
  const wh = whs.filter((w) => w.branch_id === branchId && w.is_active);
  const defWh = wh.find((w) => w.is_default) ?? wh[0];
  roleItem("inventory", "المخزون", "Inventory", "asset", { fallbackId: defWh?.inventory_account_id ?? null, needsOwn: true });
  roleItem("cogs", "تكلفة المبيعات", "Cost of goods sold", "expense", { needsOwn: true });

  // مردودات المبيعات: يلزم حساب واحد واضح للفرع (الترحيل التلقائي يرفض الصفر والمتعدد)
  const ret = salesReturnsCandidates(accounts, branchId);
  if (ret.length === 1) out.push({ key: "returns", level: ret[0].branch_id === branchId ? "ok" : "warn", ar: `مردودات المبيعات: ${label(ret[0])}`, en: `Sales returns: ${label(ret[0])}`, detail: ret[0].branch_id === branchId ? undefined : "حساب مشترك بين الفروع" });
  else if (ret.length === 0) out.push({ key: "returns", level: "error", ar: "مردودات المبيعات: لا يوجد حساب", en: "Sales returns: no account" });
  else out.push({ key: "returns", level: "error", ar: "مردودات المبيعات: أكثر من حساب مطابق", en: "Sales returns: more than one match", detail: ret.map(label).join(" / ") });

  // المستودع
  if (!defWh) out.push({ key: "warehouse", level: "error", ar: "المستودع: لا يوجد مستودع نشط للفرع", en: "Warehouse: no active warehouse" });
  else out.push({ key: "warehouse", level: defWh.inventory_account_id == null && branchOverride(map, branchId, "inventory") == null ? "warn" : "ok", ar: `المستودع: ${defWh.name}${defWh.inventory_account_id == null ? " (بلا حساب مخزون)" : ""}`, en: `Warehouse: ${defWh.name}${defWh.inventory_account_id == null ? " (no inventory account)" : ""}` });

  // الخزنة والبنك المسجَّلان للفرع
  const mine = treasuries.filter((x) => x.branch_id === branchId && x.is_active !== false);
  const has = (bank: boolean): boolean => mine.some((x) => ((x.kind as string) === "bank" || (x.kind as string) === "pos") === bank);
  out.push({ key: "cash", level: has(false) ? "ok" : "warn", ar: has(false) ? "خزنة الفرع: مسجّلة" : "خزنة الفرع: غير مسجّلة", en: has(false) ? "Branch cash: registered" : "Branch cash: not registered" });
  out.push({ key: "bank", level: has(true) ? "ok" : "warn", ar: has(true) ? "بنك الفرع: مسجّل" : "بنك الفرع: غير مسجّل", en: has(true) ? "Branch bank: registered" : "Branch bank: not registered" });
  void orgDefault;
  return out;
}

export const worstLevel = (items: ReadinessItem[]): Level => (items.some((i) => i.level === "error") ? "error" : items.some((i) => i.level === "warn") ? "warn" : "ok");

// ---- «تجهيز الحسابات بضغطة واحدة» ----
export type SetupResult = { created: { role: string; code?: string }[]; kept: string[]; relinked: string[] };
const SETUP_KEYS = ["revenue", "cogs", "inventory", "returns", "warehouse", "cash"];
const ROLE_AR: Record<string, string> = { revenue: "حساب المبيعات", cogs: "حساب تكلفة المبيعات", inventory: "حساب المخزون", returns: "حساب المردودات", warehouse: "المستودع", cash: "الخزنة النقدية" };
const ROLE_EN: Record<string, string> = { revenue: "Sales account", cogs: "COGS account", inventory: "Inventory account", returns: "Returns account", warehouse: "Warehouse", cash: "Cash drawer" };
/** هل يوجد ما يمكن للتجهيز أن يصلحه؟ (البنك لا يُنشأ تلقائيًا ولا ضريبة المخرجات) */
export const setupTargets = (items: ReadinessItem[]): string[] => items.filter((i) => SETUP_KEYS.includes(i.key) && i.level !== "ok").map((i) => i.key);
export const roleLabel = (role: string, lang: "ar" | "en"): string => (lang === "en" ? ROLE_EN : ROLE_AR)[role] ?? role;
export function setupSummary(r: SetupResult, lang: "ar" | "en"): string {
  const made = r.created.map((c) => `${roleLabel(c.role, lang)}${c.code ? ` ${c.code}` : ""}`);
  const rel = r.relinked.map((k) => roleLabel(k, lang));
  const parts: string[] = [];
  if (made.length) parts.push(`${lang === "en" ? "Created" : "تم إنشاء"}: ${made.join("، ")}`);
  if (rel.length) parts.push(`${lang === "en" ? "Re-linked" : "أُعيد ربط"}: ${rel.join("، ")}`);
  return parts.length ? parts.join(" — ") : (lang === "en" ? "Nothing to create — the branch already has its own accounts." : "لا شيء يلزم إنشاؤه — للفرع حساباته الخاصة.");
}
