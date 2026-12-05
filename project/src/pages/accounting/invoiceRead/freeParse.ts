// =============================================================
// freeParse.ts — تحليل نص فاتورة (من PDF أو OCR) بقواعد بسيطة بلا تكلفة. النتيجة مقترحة وتحتاج مراجعة.
// =============================================================
import { normalizeText } from "../../lib/smartSearch";
import type { ReadInvoice, ReadResult } from "./invoiceReadLogic";

const AR_DIGITS = "٠١٢٣٤٥٦٧٨٩";
export const asciiDigits = (s: string): string => s.replace(/[٠-٩]/g, (d) => String(AR_DIGITS.indexOf(d))).replace(/[٬،]/g, ",").replace(/٫/g, ".");
const round2 = (n: number): number => Math.round(n * 100) / 100;

/** كل الأرقام في سطر (الفواصل آلاف تُزال)، مع استبعاد النسب المئوية. */
export function numbersIn(line: string): number[] {
  const s = asciiDigits(line).replace(/(\d+(?:[.,]\d+)?)\s*%/g, " ").replace(/(\d),(?=\d{3}(\D|$))/g, "$1");
  return (s.match(/\d+(?:\.\d+)?/g) ?? []).map(Number).filter((n) => Number.isFinite(n));
}

const RX_TOTAL = /(اجمالي|الاجمالي|المجموع النهائي|المبلغ المستحق|صافي|grand total|total due|amount due|\btotal\b)/;
const RX_SUBTOTAL = /(قبل الضريبه|قبل ضريبه|بدون ضريبه|غير شامل|المجموع الفرعي|الاجمالي الفرعي|subtotal|excl|before tax|net amount)/;
const RX_VAT = /(ضريبه|vat|tax)/;

export function parseInvoiceText(text: string, supplierNames: string[] = []): ReadResult {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const norm = lines.map((l) => normalizeText(l));
  const maxOn = (test: (n: string) => boolean, skip?: (n: string) => boolean): number => {
    let best = 0;
    norm.forEach((n, i) => { if (!test(n) || (skip && skip(n))) return; const nums = numbersIn(lines[i]).concat(numbersIn(lines[i + 1] ?? "").slice(0, 1)); for (const x of nums) if (x > best) best = x; });
    return best;
  };
  let subtotal = maxOn((n) => RX_SUBTOTAL.test(n));
  let total = maxOn((n) => RX_TOTAL.test(n) && !RX_SUBTOTAL.test(n));
  if (!total) total = maxOn((n) => /شامل|incl/.test(n));
  let vat = 0;
  norm.forEach((n, i) => {
    if (!RX_VAT.test(n) || RX_SUBTOTAL.test(n) || RX_TOTAL.test(n)) return;
    for (const x of numbersIn(lines[i]).concat(numbersIn(lines[i + 1] ?? "").slice(0, 1))) if (x > 0 && (!total || x < total) && (!subtotal || x < subtotal) && x > vat && x !== 15) vat = x;
  });
  const warnings: string[] = [];
  if (!total && subtotal) total = round2(subtotal + vat);
  if (!total) return { ok: false, error: "EMPTY" };
  if (!subtotal && vat) subtotal = round2(total - vat);
  if (!vat && subtotal && total > subtotal) vat = round2(total - subtotal);
  if (!subtotal) { subtotal = total; warnings.push("NO_VAT"); }
  if (Math.abs(subtotal + vat - total) > 0.05) warnings.push("TOTAL_MISMATCH");

  const flat = asciiDigits(text);
  let date = "";
  const a = flat.match(/(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/); const b = flat.match(/(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/);
  const pad = (x: string): string => x.padStart(2, "0");
  if (a) date = `${a[1]}-${pad(a[2])}-${pad(a[3])}`; else if (b) date = `${b[3]}-${pad(b[2])}-${pad(b[1])}`;
  if (date) { const m = Number(date.slice(5, 7)), d = Number(date.slice(8, 10)); if (m < 1 || m > 12 || d < 1 || d > 31) date = ""; }
  if (!date) warnings.push("NO_DATE");

  let invoiceNo = "";
  norm.forEach((n, i) => { if (invoiceNo) return; if (/(رقم الفاتوره|فاتوره رقم|invoice\s*(no|number|#)|inv\s*no|inv#)/.test(n)) { const m = asciiDigits(lines[i] + " " + (lines[i + 1] ?? "")).match(/(?:[:#]|\s)\s*([A-Za-z]{0,4}[-/]?\d[\w\-/]{1,20})/); if (m) invoiceNo = m[1]; } });

  const tn = normalizeText(text); const sup = supplierNames.find((s) => s.trim() && tn.includes(normalizeText(s))) ?? "";
  const inv: ReadInvoice = { supplier: sup, invoiceNo, date, description: "", subtotal, vat, total, vatRatePct: subtotal > 0 && vat > 0 ? Math.round((vat / subtotal) * 1000) / 10 : null, paid: "unknown" };
  return { ok: true, inv, warnings };
}
