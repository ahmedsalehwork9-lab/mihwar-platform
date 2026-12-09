// =============================================================
// src/pages/accounting/ledger/receiptReminder.ts
// تنبيه إرفاق الإيصال قبل حفظ قيد «سداد دفعة لمورد» أو «تحصيل دفعة من عميل». منطق نقي قابل للاختبار.
//  - سداد مورد: مدين على حساب مورد + دائن على حساب نقدية/بنك.
//  - تحصيل عميل: دائن على حساب عميل + مدين على حساب نقدية/بنك.
// يُستدل على المورد/العميل من اسم الحساب أو أسماء أسلافه (الحساب الفرعي باسم المورد يقع تحت «الموردين»).
// =============================================================
import { toCents } from "../journal/money";

export type RcAccount = { id: number; type: string; name: string; name_en?: string | null; parent_id?: number | null };
export type RcLine = { account_id: number | ""; debit: string; credit: string };
export type ReceiptKind = "supplier_payment" | "customer_receipt";

const norm = (s: string): string => s.toLowerCase().replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").replace(/[ً-ْ]/g, "");
const SUP = /(مورد|موردين|دائنون|payable|supplier|vendor)/;
const CUS = /(عميل|عملاء|مدينون|receivable|customer|debtor)/;
const CASH = /(بنك|مصرف|bank|خزنه|خزينه|صندوق|نقد|cash|treasury)/;

function chainText(a: RcAccount, byId: Map<number, RcAccount>): string {
  const out: string[] = []; const seen = new Set<number>(); let cur: RcAccount | undefined = a;
  while (cur && !seen.has(cur.id)) { seen.add(cur.id); out.push(`${cur.name} ${cur.name_en ?? ""}`); cur = cur.parent_id != null ? byId.get(cur.parent_id) : undefined; }
  return norm(out.join(" "));
}

export function receiptKind(lines: RcLine[], byId: Map<number, RcAccount>): ReceiptKind | null {
  let supDr = false, cusCr = false, cashDr = false, cashCr = false;
  for (const l of lines) {
    if (l.account_id === "") continue; const a = byId.get(Number(l.account_id)); if (!a) continue;
    const d = toCents(l.debit) > 0, c = toCents(l.credit) > 0; if (!d && !c) continue;
    const t = chainText(a, byId);
    if (a.type === "liability" && SUP.test(t) && d) supDr = true;
    if (a.type === "asset" && CUS.test(t) && c) cusCr = true;
    if (a.type === "asset" && !CUS.test(t) && CASH.test(norm(`${a.name} ${a.name_en ?? ""}`))) { if (d) cashDr = true; if (c) cashCr = true; }
  }
  if (supDr && cashCr) return "supplier_payment";
  if (cusCr && cashDr) return "customer_receipt";
  return null;
}

/** هل يجب التنبيه؟ نوع الدفعة معروف ولا يوجد أي مرفق (على القيد أو أسطره). */
export function shouldRemindReceipt(lines: RcLine[], byId: Map<number, RcAccount>, attachmentCount: number): ReceiptKind | null {
  return attachmentCount > 0 ? null : receiptKind(lines, byId);
}
