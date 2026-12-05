// =============================================================
// statementText.ts — تحويل نص كشف حساب بنكي (PDF/صورة بعد القراءة) إلى حركات. دوال نقية.
// الإشارة تُستنتج من تغيّر الرصيد المتسلسل عند توفره (الأوثق)، وإلا من كلمات البيان، وإلا تبقى موجبة وتُعلَّم «غير مؤكدة».
// القراءة الآلية قد تخطئ: الواجهة تعرض الحركات للمراجعة وتسمح بحذف السطر الخاطئ قبل الاستيراد.
// =============================================================
import { normDigits, parseDate, type StmtLine } from "./bankReconLogic";

export type TextParse = { lines: StmtLine[]; skipped: number; uncertain: number; chainBroken: number; error: "NO_LINES" | null };

const DATE_RE = /(\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{4})/g;
const AMT_RE = /\(?-?\d{1,3}(?:,\d{3})+\.\d{2}\)?(?:\s?(?:CR|DR))?|\(?-?\d+\.\d{2}\)?(?:\s?(?:CR|DR))?/gi;
const NEG_WORDS = /(سحب|خصم|مدين|شراء|رسوم|مصاريف|عمولة|debit|withdraw|purchase|pos\b|fee|charge|atm)/i;
const POS_WORDS = /(إيداع|ايداع|دائن|وارد|راتب|استرداد|credit|deposit|salary|refund|incoming)/i;
const r2 = (n: number): number => Math.round(n * 100) / 100;

function num(tok: string): number {
  let s = tok.trim(); let neg = false;
  if (/^\(.*\)$/.test(s.replace(/\s?(CR|DR)$/i, ""))) neg = true;
  if (/DR$/i.test(s)) neg = true;
  s = s.replace(/\s?(CR|DR)$/i, "").replace(/[()]/g, "").replace(/,/g, "");
  if (s.startsWith("-")) { neg = !neg; s = s.slice(1); }
  return neg ? -Number(s) : Number(s);
}

type Raw = { date: string; description: string; amount: number; balance: number | null };

export function parseStatementText(text: string, flip = false): TextParse {
  const raws: Raw[] = []; let skipped = 0;
  for (const rawLine of normDigits(text).split(/\r?\n/)) {
    const line = rawLine.replace(/\s+/g, " ").trim(); if (!line) continue;
    const dm = line.match(DATE_RE); const date = dm ? parseDate(dm[0]) : null;
    if (!date) continue;
    const rest = line.replace(DATE_RE, " ");
    const am = rest.match(AMT_RE) || [];
    if (am.length === 0) { skipped++; continue; }
    const amount = am.length >= 2 ? num(am[am.length - 2] ?? "") : num(am[0] ?? "");
    const balance = am.length >= 2 ? num(am[am.length - 1] ?? "") : null;
    const description = rest.replace(AMT_RE, " ").replace(/\s+/g, " ").trim();
    if (!Number.isFinite(amount) || amount === 0) { skipped++; continue; }
    raws.push({ date, description, amount, balance: balance != null && Number.isFinite(balance) ? balance : null });
  }
  if (!raws.length) return { lines: [], skipped, uncertain: 0, chainBroken: 0, error: "NO_LINES" };
  if (raws.length > 1 && raws[0].date > raws[raws.length - 1].date) raws.reverse(); // الأحدث أولًا → ترتيب زمني

  let uncertain = 0; let chainBroken = 0; const lines: StmtLine[] = [];
  raws.forEach((r, i) => {
    const mag = Math.abs(r.amount); let signed: number | null = null;
    const prev = i > 0 ? raws[i - 1].balance : null;
    if (r.balance != null && prev != null) {
      const d = r2(r.balance - prev);
      if (Math.abs(Math.abs(d) - mag) <= 0.01) signed = d >= 0 ? mag : -mag; else chainBroken++;
    }
    if (signed == null) {
      if (r.amount < 0) signed = r.amount;
      else if (NEG_WORDS.test(r.description) && !POS_WORDS.test(r.description)) signed = -mag;
      else if (POS_WORDS.test(r.description)) signed = mag;
      else { signed = mag; uncertain++; }
    }
    lines.push({ date: r.date, description: r.description, reference: "", amount: flip ? -signed : signed });
  });
  return { lines, skipped, uncertain, chainBroken, error: null };
}
