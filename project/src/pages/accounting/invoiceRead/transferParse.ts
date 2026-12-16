// =============================================================
// transferParse.ts — قراءة إيصال تحويل بنكي (PDF/صورة) بقواعد بسيطة بلا تكلفة: المبلغ، الاتجاه (صادر/وارد)، التاريخ، الطرف، المرجع.
// النتيجة مقترحة فقط: يراجعها المستخدم ثم يحفظ القيد؛ لا ترحيل تلقائي.
// =============================================================
import { normalizeText } from "../../lib/smartSearch";
import { asciiDigits, numbersIn } from "./freeParse";
import type { DraftLine } from "./invoiceReadLogic";

export type TransferDirection = "out" | "in" | "unknown";
export type TransferInfo = { amount: number; direction: TransferDirection; date: string; counterparty: string; ref: string; bankAccountNo: string; description: string };

const RX_AMOUNT = /(المبلغ|amount)/;
const RX_BENEF = /(اسم المستفيد|المستفيد|beneficiary)/;
const RX_SENDER = /(اسم المرسل|المرسل|المحول|sender|ordering|from)/;

/** هل النص يشبه إيصال تحويل بنكي (وليس فاتورة ضريبية)؟ */
export function looksLikeTransfer(text: string): boolean {
  const n = normalizeText(text);
  if (/(ضريبه|vat|tax invoice)/.test(n)) return false;
  return /(تحويل|حواله|transfer)/.test(n) && /(المستفيد|beneficiary|المرسل|sender)/.test(n) && RX_AMOUNT.test(n);
}

const LABELS = /(اسم المستفيد|اسم المرسل|اسم الحساب|نوع الحساب|رقم الحساب|وصف العمليه|وصف العملية|تاريخ التنفيذ|تفاصيل العمليه|تفاصيل العملية|المستفيد|المرسل|المحول|المبلغ|التاريخ|تفاصيل|الفرع|beneficiary name|beneficiary|sender|amount|details|branch|date)/g;
/** يزيل التسميات من سطر ويبقي القيمة. */
const stripLabels = (l: string): string => l.replace(LABELS, " ").replace(/[:：]/g, " ").replace(/\s+/g, " ").trim();

function dateOf(text: string): string {
  const flat = asciiDigits(text); const pad = (x: string): string => x.padStart(2, "0");
  const a = flat.match(/(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/); const b = flat.match(/(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/);
  const d = a ? `${a[1]}-${pad(a[2]!)}-${pad(a[3]!)}` : b ? `${b[3]}-${pad(b[2]!)}-${pad(b[1]!)}` : "";
  if (!d) return ""; const m = Number(d.slice(5, 7)), dd = Number(d.slice(8, 10)); return m >= 1 && m <= 12 && dd >= 1 && dd <= 31 ? d : "";
}

export function parseTransferText(text: string): TransferInfo | null {
  if (!looksLikeTransfer(text)) return null;
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean); const norm = lines.map((l) => normalizeText(l));
  // المبلغ: أول رقم عشري/عادي في سطر «المبلغ» أو الذي يليه
  let amount = 0, signNeg = false;
  for (let i = 0; i < lines.length && !amount; i++) {
    if (!RX_AMOUNT.test(norm[i]!)) continue;
    for (const j of [i, i + 1]) { const l = lines[j]; if (!l) continue; const nums = numbersIn(l).filter((x) => x > 0); if (nums.length) { amount = nums[0]!; signNeg = /-\s*[\d٠-٩]|[\d٠-٩][\d٬,٫.]*\s*-/.test(l); break; } }
  }
  if (!amount) return null;
  const whole = normalizeText(text);
  const direction: TransferDirection = /(صادر|outgoing)/.test(whole) ? "out" : /(وارد|incoming)/.test(whole) ? "in" : signNeg ? "out" : "unknown";
  const pick = (rx: RegExp): string => {
    for (let i = 0; i < lines.length; i++) {
      if (!rx.test(norm[i]!)) continue;
      const same = stripLabels(lines[i]!); if (same.length >= 3 && /\p{L}/u.test(same)) return same;
      const nxt = lines[i + 1]; if (nxt) { const v = stripLabels(nxt); if (v.length >= 3 && /\p{L}/u.test(v)) return v; }
    }
    return "";
  };
  const counterparty = direction === "in" ? (pick(RX_SENDER) || pick(RX_BENEF)) : (pick(RX_BENEF) || pick(RX_SENDER));
  const dl = lines.findIndex((_, i) => /(تاريخ التنفيذ|execution date|value date)/.test(norm[i]!));
  const date = (dl >= 0 ? dateOf((lines[dl] ?? "") + " " + (lines[dl + 1] ?? "")) : "") || dateOf(text);
  const ref = (asciiDigits(text).match(/\bref(?:erence)?\.?\s*(?:no\.?|#|:)?\s*(\d{5,})/i)?.[1]) ?? (asciiDigits(text).match(/(?:رقم المرجع|المرجع)\s*[:：]?\s*(\d{5,})/)?.[1]) ?? "";
  const al = lines.findIndex((_, i) => /(رقم الحساب|account (no|number))/.test(norm[i]!));
  const bankAccountNo = al >= 0 ? (asciiDigits((lines[al] ?? "") + " " + (lines[al + 1] ?? "")).match(/\d{10,}/)?.[0] ?? "") : "";
  const wl = lines.findIndex((_, i) => /(وصف العمليه|operation description)/.test(norm[i]!));
  const description = wl >= 0 ? stripLabels(lines[wl]!) || stripLabels(lines[wl + 1] ?? "") : "";
  return { amount, direction, date, counterparty, ref, bankAccountNo, description };
}

const fmt = (n: number): string => n.toFixed(2).replace(/\.00$/, "");
/** قيد التحويل: صادر = مدين الطرف (مورد) / دائن البنك؛ وارد = مدين البنك / دائن الطرف (عميل). الحسابات المجهولة تُترك فارغة للمراجعة. */
export function buildTransferLines(t: { amount: number; direction: "out" | "in"; counterparty: string; ref: string }, acc: { bank: number | ""; party: number | ""; partyId: number | null }): DraftLine[] {
  const note = [t.direction === "out" ? "تحويل بنكي صادر" : "تحويل بنكي وارد", t.counterparty, t.ref && `Ref ${t.ref}`].filter(Boolean).join(" ");
  const amt = fmt(t.amount);
  const partyLine = (side: "debit" | "credit"): DraftLine => ({ account_id: acc.party, debit: side === "debit" ? amt : "", credit: side === "credit" ? amt : "", note, party_id: acc.partyId });
  const bankLine = (side: "debit" | "credit"): DraftLine => ({ account_id: acc.bank, debit: side === "debit" ? amt : "", credit: side === "credit" ? amt : "", note, party_id: null });
  return t.direction === "out" ? [partyLine("debit"), bankLine("credit")] : [bankLine("debit"), partyLine("credit")];
}
