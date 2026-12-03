// =============================================================
// src/pages/accounting/ledger/journalTaxLogic.ts
// ضريبة القيود اليدوية (شاملة / غير شاملة السعر) — منطق نقي بالهللات (أعداد صحيحة).
// الضريبة «مولِّد» عند الإدخال فقط: تُنتج أسطرًا عادية، ولا يُعاد حسابها لاحقًا.
// =============================================================
import { toCents, fromCents } from "../journal/money";
import type { JLine } from "./journalFormLogic";
import type { GLAccount } from "../../lib/accountingDb";

/** sales = مبيعات (حساب ضريبة المخرجات) · purchases = مشتريات (حساب ضريبة المدخلات). */
export type TaxKind = "sales" | "purchases";
export type TaxDef = {
  /** رقم السجل في gl_taxes، أو معرّف نصي للخيارات الجاهزة (builtin:…) */
  id: number | string; name: string; rate: number; price_included: boolean;
  kind: TaxKind; vat_account_id: number | null; is_active?: boolean; builtin?: boolean;
};

const norm = (s: string): string => String(s || "").toLowerCase().replace(/[ً-ٰٟـ]/g, "").replace(/[أإآ]/g, "ا").replace(/ة/g, "ه");
/** اقتراح حساب ضريبة المخرجات (التزام) والمدخلات (أصل) من شجرة الحسابات؛ لا يقترح تجميعيًا أو موقوفًا. */
export function suggestVatAccounts(accounts: GLAccount[]): { output: number | null; input: number | null } {
  const leaf = (a: GLAccount) => !a.is_group && a.is_active !== false;
  // نفس منطق accountRoles (الكود القياسي 2103 ثم الاسم) دون استيراد طبقة قاعدة البيانات، ليبقى هذا الملف نقيًا
  const liab = accounts.filter((a) => a.type === "liability" && leaf(a));
  const output = (liab.find((a) => a.code === "2103") ?? liab.find((a) => /ضريبه.*(مخرجات|مستحقه|مضافه)|vat.*output|output.*vat/.test(norm(a.name)) && !/مدخلات/.test(norm(a.name))))?.id ?? null;
  const re = /ضريبه.*(مدخلات|مشتريات|قابله.*خصم|قيمه مضافه.*مدخل)|vat.*input|input.*vat|مدخلات.*ضريب/;
  const cand = accounts.filter((a) => leaf(a) && (a.type === "asset" || a.type === "liability") && re.test(norm(a.name)));
  const input = (cand.find((a) => a.type === "asset") ?? cand[0])?.id ?? null;
  return { output, input };
}

/** الخيارات الجاهزة الأربعة: مبيعات/مشتريات × شاملة/غير شاملة، مربوطة بحساب الضريبة المناسب تلقائيًا. */
export function builtinTaxes(rate: number, accounts: GLAccount[]): TaxDef[] {
  const v = suggestVatAccounts(accounts);
  const mk = (key: string, name: string, kind: TaxKind, inc: boolean): TaxDef => ({ id: `builtin:${key}`, name, rate, price_included: inc, kind, vat_account_id: kind === "sales" ? v.output : v.input, builtin: true });
  return [
    mk("sales_inc", "ضريبة مبيعات شاملة", "sales", true),
    mk("sales_exc", "ضريبة مبيعات غير شاملة", "sales", false),
    mk("purch_inc", "ضريبة مشتريات شاملة", "purchases", true),
    mk("purch_exc", "ضريبة مشتريات غير شاملة", "purchases", false),
  ];
}

/** النسبة بالنقاط الأساسية (15 → 1500) لتجنّب أخطاء الفاصلة العائمة. */
const bp = (rate: number): number => Math.max(0, Math.round((Number(rate) || 0) * 100));
/** قسمة صحيحة بتقريب نصف لأعلى (للأعداد غير السالبة). */
const divRound = (a: number, b: number): number => Math.floor((2 * a + b) / (2 * b));

export type TaxSplit = { baseCents: number; taxCents: number; totalCents: number };

/** غير شاملة: المدخل = الأساس. شاملة: المدخل = الإجمالي والأساس = الإجمالي ÷ (1+النسبة) والضريبة = الإجمالي − الأساس. */
export function splitTax(enteredCents: number, rate: number, priceIncluded: boolean): TaxSplit {
  const e = Math.max(0, Math.trunc(enteredCents)); const r = bp(rate);
  if (priceIncluded) {
    const base = divRound(e * 10000, 10000 + r);
    return { baseCents: base, taxCents: e - base, totalCents: e };
  }
  const tax = divRound(e * r, 10000);
  return { baseCents: e, taxCents: tax, totalCents: e + tax };
}

export type TaxFail = "no_account" | "no_amount" | "both_sides" | "no_tax_account" | "zero_tax" | "same_account";
export type ApplyResult =
  | { ok: true; lines: JLine[]; split: TaxSplit; side: "debit" | "credit"; taxLineIndex: number }
  | { ok: false; reason: TaxFail };

/**
 * يطبّق ضريبة على السطر i: يضبط مبلغ سطر الأساس (للشاملة: الأساس، والفرق/الضريبة في سطر منفصل)،
 * ويُدرج سطر الضريبة مباشرة بعده في نفس جانب سطر الأساس، على حساب ضريبة الضريبة المختارة
 * (مبيعات ← المخرجات، مشتريات ← المدخلات).
 * سطر الطرف المقابل (الإجمالي) يبقى إدخالًا يدويًا كما هو.
 */
export function applyTaxToLine(lines: JLine[], i: number, tax: TaxDef): ApplyResult {
  const l = lines[i]; if (!l) return { ok: false, reason: "no_account" };
  const d = toCents(l.debit), c = toCents(l.credit);
  if (!l.account_id) return { ok: false, reason: "no_account" };
  if (d > 0 && c > 0) return { ok: false, reason: "both_sides" };
  if (d === 0 && c === 0) return { ok: false, reason: "no_amount" };
  const side: "debit" | "credit" = d > 0 ? "debit" : "credit";
  const taxAcc = tax.vat_account_id;
  if (!taxAcc) return { ok: false, reason: "no_tax_account" };
  if (Number(l.account_id) === Number(taxAcc)) return { ok: false, reason: "same_account" };
  const split = splitTax(side === "debit" ? d : c, tax.rate, tax.price_included);
  if (split.taxCents <= 0) return { ok: false, reason: "zero_tax" };
  const fmt = (x: number) => fromCents(x).toFixed(2).replace(/\.00$/, "");
  const base: JLine = { ...l, debit: side === "debit" ? fmt(split.baseCents) : "", credit: side === "credit" ? fmt(split.baseCents) : "" };
  const note = `${tax.name} ${Number(tax.rate)}%`;
  const taxLine: JLine = {
    account_id: taxAcc, branch_id: l.branch_id, party_id: null, note,
    debit: side === "debit" ? fmt(split.taxCents) : "", credit: side === "credit" ? fmt(split.taxCents) : "",
  };
  const out = [...lines.slice(0, i), base, taxLine, ...lines.slice(i + 1)];
  return { ok: true, lines: out, split, side, taxLineIndex: i + 1 };
}
