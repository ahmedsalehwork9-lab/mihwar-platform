// =============================================================
// src/pages/accounting/ledger/journalEditLogic.ts
// تعديل مبلغ سطر في نموذج القيد اليدوي مع «متابعة الضريبة»: عند تغيير صافي سطر له سطر ضريبة (مشتريات/مبيعات)
// تُعاد حسابات سطر الضريبة تلقائيًا (الصافي × النسبة)، ثم يتبعه سطر الموازنة (البنك/الذمم) ليبقى القيد متوازنًا.
// منطق نقي بالهللات؛ لا يلمس إلا سطر الضريبة المرتبط وسطر الموازنة.
//   • الربط الصريح: زر الضريبة يعلّم السطرين (uid ↔ taxOf). تعديل سطر الضريبة يدويًا يفكّ الربط.
//   • الاستنتاج: سطر ضريبة (حساب ضريبة معروف) بنفس الجهة مبلغه = ضريبة المبلغ القديم بإحدى النسب المعروفة ⇒ يُربط تلقائيًا
//     (ويُتجاهل عند الالتباس: عدة أسطر صافي بنفس المبلغ وسطر الضريبة غير مجاور).
// =============================================================
import { toCents, fromCents } from "../journal/money";
import { rebalanceAfterEdit, type JLine } from "./journalFormLogic";
import { splitTax } from "./journalTaxLogic";

export type FLine = JLine & { auto?: boolean; uid?: string; taxOf?: string; taxRate?: number };
export type FollowCtx = { vatAccountIds: number[]; rates: number[] };

const fmt = (c: number): string => (c > 0 ? fromCents(c).toFixed(2).replace(/\.00$/, "") : "");
type Side = "debit" | "credit";
const sideOf = (l: JLine): Side | null => { const d = toCents(l.debit), c = toCents(l.credit); return d > 0 && c === 0 ? "debit" : c > 0 && d === 0 ? "credit" : null; };
const amtOf = (l: JLine, s: Side): number => toCents(s === "debit" ? l.debit : l.credit);

function followTax<T extends FLine>(prev: T[], next: T[], i: number, ctx: FollowCtx, newUid: () => string): { lines: T[]; taxLine: number } | null {
  const base = next[i], was = prev[i]; if (!base || !was || !base.account_id) return null;
  const vat = new Set(ctx.vatAccountIds.map(Number));
  if (vat.has(Number(base.account_id))) return null;
  const oldSide = sideOf(was), newSide = sideOf(base);
  const oldAmt = oldSide ? amtOf(was, oldSide) : 0, newAmt = newSide ? amtOf(base, newSide) : 0;
  if (oldSide === newSide && oldAmt === newAmt) return null;

  let j = base.uid ? next.findIndex((l, k) => k !== i && l.taxOf === base.uid) : -1;
  let rate = j >= 0 ? Number(next[j].taxRate) : 0;
  let uid = base.uid;
  if (j < 0) {
    if (!oldSide || oldAmt <= 0 || (newSide !== oldSide && newSide !== null)) return null;   // تعديل المبلغ أو مسحه (بدل قلب الجهة)
    const cands: { k: number; r: number }[] = [];
    next.forEach((l, k) => {
      if (k === i || !l.account_id || !vat.has(Number(l.account_id)) || sideOf(l) !== oldSide || l.taxOf) return;
      const amt = amtOf(l, oldSide);
      const r = ctx.rates.find((x) => x > 0 && splitTax(oldAmt, x, false).taxCents === amt);
      if (r != null) cands.push({ k, r });
    });
    if (!cands.length) return null;
    cands.sort((a, b) => Math.abs(a.k - i) - Math.abs(b.k - i) || b.k - a.k);
    const best = cands[0];
    const rivals = prev.some((l, k) => k !== i && sideOf(l) === oldSide && amtOf(l, oldSide) === oldAmt && !!l.account_id && !vat.has(Number(l.account_id)));
    if (rivals && Math.abs(best.k - i) !== 1) return null;
    j = best.k; rate = best.r; uid = base.uid ?? newUid();
  }
  if (!(rate > 0)) return null;
  const side = newSide ?? oldSide ?? sideOf(next[j]); if (!side) return null;
  const tax = newAmt > 0 ? splitTax(newAmt, rate, false).taxCents : 0;
  const lines = next.map((l, k) => k === i ? { ...l, uid } : k === j ? { ...l, taxOf: uid, taxRate: rate, debit: side === "debit" ? fmt(tax) : "", credit: side === "credit" ? fmt(tax) : "" } : l) as T[];
  return { lines, taxLine: j };
}

/**
 * تعديل مبلغ السطر i (patch) في نموذج القيد.
 * follow=false (الملء التلقائي مُعطَّل أو تعديل قيد محفوظ): تعديل بسيط بلا متابعة ولا موازنة (السلوك السابق).
 */
export function applyAmountEdit<T extends FLine>(prev: T[], i: number, patch: Partial<T>, ctx: FollowCtx, follow: boolean, newUid: () => string): T[] {
  const next = prev.map((l, k) => (k === i ? { ...l, ...patch, auto: false, ...(l.taxOf ? { taxOf: undefined, taxRate: undefined } : {}) } : l)) as T[];
  if (!follow) return next;
  const f = followTax(prev, next, i, ctx, newUid);
  const vat = new Set(ctx.vatAccountIds.map(Number));
  // سطر الضريبة لا يصلح سطرَ موازنة أبدًا؛ ومع المتابعة يجوز أن تكون الموازنة قبل السطر المعدَّل (مبيعات: البنك أولًا)
  const skip = (f ? f.lines : next).map((l, k) => (l.account_id !== "" && vat.has(Number(l.account_id)) ? k : -1)).filter((k) => k >= 0);
  return rebalanceAfterEdit(prev, f ? f.lines : next, i, skip, !!f);
}
