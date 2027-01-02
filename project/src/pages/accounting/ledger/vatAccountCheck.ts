// =============================================================
// src/pages/accounting/ledger/vatAccountCheck.ts
// تنبيه حساب الضريبة الخاطئ في القيد اليدوي (منطق نقي):
//   • قيد «مشتريات/مصروف» يُدين حساب ضريبة المخرجات  ← الصواب: حساب ضريبة المدخلات.
//   • قيد «مبيعات» يُدائن حساب ضريبة المدخلات        ← الصواب: حساب ضريبة المخرجات.
// المرتجعات لها نوعها الخاص فلا تُفحص (مدين مخرجات/دائن مدخلات مشروع فيها).
// =============================================================
import { toCents } from "../journal/money";
import { suggestVatAccounts } from "./journalTaxLogic";
import type { JLine } from "./journalFormLogic";
import type { GLAccount } from "../../lib/accountingDb";

const norm = (s: string): string => String(s || "").toLowerCase().replace(/[ً-ٰٟـ]/g, "").replace(/[أإآ]/g, "ا").replace(/ة/g, "ه");
const leaf = (a: GLAccount): boolean => !a.is_group;

export type VatSets = { out: Set<number>; inp: Set<number> };
/** كل حسابات ضريبة المخرجات والمدخلات (الاسم أو الكود القياسي)، لا حساب واحد فقط. */
export function vatSetsOf(accounts: GLAccount[]): VatSets {
  const out = new Set<number>(), inp = new Set<number>();
  for (const a of accounts) {
    if (!leaf(a)) continue; const n = norm(a.name);
    if (/مدخلات|input/.test(n) && /ضريب|vat/.test(n)) inp.add(a.id);
    else if (a.type === "liability" && (a.code === "2103" || /ضريبه.*(مخرجات|مستحقه|مضافه)|vat.*output|output.*vat/.test(n))) out.add(a.id);
  }
  return { out, inp };
}

export type VatAcctProblem = {
  code: "output_debit_in_purchase" | "input_credit_in_sales";
  /** رقم السطر (يبدأ من 1) */ line: number; accountId: number;
  /** الحساب الصحيح المقترح (ضريبة المدخلات للمشتريات، والمخرجات للمبيعات) */ suggestId: number | null;
};
const PURCHASE_TYPES = new Set(["purchases", "expense"]);

export function vatAccountProblems(entryType: string, lines: JLine[], accounts: GLAccount[]): VatAcctProblem[] {
  const isPurch = PURCHASE_TYPES.has(entryType), isSales = entryType === "sales"; if (!isPurch && !isSales) return [];
  const sets = vatSetsOf(accounts); const sug = suggestVatAccounts(accounts); const res: VatAcctProblem[] = [];
  lines.forEach((l, i) => {
    if (l.account_id === "") return; const id = Number(l.account_id);
    if (isPurch && sets.out.has(id) && toCents(l.debit) > 0) res.push({ code: "output_debit_in_purchase", line: i + 1, accountId: id, suggestId: sug.input });
    if (isSales && sets.inp.has(id) && toCents(l.credit) > 0) res.push({ code: "input_credit_in_sales", line: i + 1, accountId: id, suggestId: sug.output });
  });
  return res;
}
