// =============================================================
// shareLogic.ts — رسائل الإرسال (واتساب/إيميل) للعرض والفاتورة والكشف: دوال نقية. لا روابط عامة للمستندات؛ الملف يُرفق يدويًا أو بمشاركة النظام.
// =============================================================
import { whatsappLink } from "../lib/whatsappLink";

export type ShareKind = "quotation" | "invoice" | "statement";
export type ShareInput = { kind: ShareKind; docNo: string; party: string; orgName: string; total?: number | null; balance?: number | null; currency: string; date?: string | null; validUntil?: string | null; dueDate?: string | null; asOf?: string | null; lang: "ar" | "en" };

const money = (n: number): string => (Math.round(n * 100) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function kindLabel(k: ShareKind, lang: "ar" | "en"): string {
  const m: Record<ShareKind, [string, string]> = { quotation: ["Quotation", "عرض سعر"], invoice: ["Invoice", "فاتورة"], statement: ["Account statement", "كشف حساب"] };
  return m[k][lang === "en" ? 0 : 1];
}
export function shareSubject(i: ShareInput): string {
  return i.kind === "statement" ? `${kindLabel(i.kind, i.lang)} — ${i.orgName}` : `${kindLabel(i.kind, i.lang)} ${i.docNo} — ${i.orgName}`;
}
export function shareBody(i: ShareInput): string {
  const en = i.lang === "en"; const cur = i.currency; const L: string[] = [];
  L.push(en ? `Hello ${i.party},` : `السلام عليكم ${i.party}،`);
  if (i.kind === "quotation") {
    L.push(en ? `Please find our quotation ${i.docNo} from ${i.orgName}${i.total != null ? `, total ${cur} ${money(i.total)}` : ""}.` : `نرفق لكم عرض السعر ${i.docNo} من ${i.orgName}${i.total != null ? `، بإجمالي ${money(i.total)} ${cur}` : ""}.`);
    if (i.validUntil) L.push(en ? `Valid until ${i.validUntil}.` : `صالح حتى ${i.validUntil}.`);
  } else if (i.kind === "invoice") {
    L.push(en ? `Please find invoice ${i.docNo} from ${i.orgName}${i.total != null ? `, total ${cur} ${money(i.total)}` : ""}.` : `نرفق لكم الفاتورة ${i.docNo} من ${i.orgName}${i.total != null ? `، بإجمالي ${money(i.total)} ${cur}` : ""}.`);
    if (i.dueDate) L.push(en ? `Due date: ${i.dueDate}.` : `تاريخ الاستحقاق: ${i.dueDate}.`);
  } else {
    L.push(en ? `Please find your account statement from ${i.orgName}${i.asOf ? ` as of ${i.asOf}` : ""}${i.balance != null ? `. Balance: ${cur} ${money(i.balance)}` : ""}.` : `نرفق لكم كشف حسابكم لدى ${i.orgName}${i.asOf ? ` حتى ${i.asOf}` : ""}${i.balance != null ? `. الرصيد: ${money(i.balance)} ${cur}` : ""}.`);
  }
  L.push(en ? "The PDF is attached." : "الملف مرفق (PDF).");
  L.push(en ? "Thank you." : "شاكرين لكم.");
  return L.join("\n");
}
export function waUrl(phone: string | null | undefined, text: string, dial = "966"): string | null {
  const base = whatsappLink(phone, dial); return base ? `${base}?text=${encodeURIComponent(text)}` : null;
}
/** بريد صالح بشكل معقول؛ وإلا null. */
export function cleanEmail(e: string | null | undefined): string | null {
  const v = String(e ?? "").trim(); return /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]{2,}$/.test(v) ? v : null;
}
export function mailtoUrl(email: string, subject: string, body: string): string {
  return `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
/** اسم ملف آمن للتنزيل. */
export function pdfFileName(i: Pick<ShareInput, "kind" | "docNo" | "party">): string {
  const clean = (s: string): string => s.replace(/[\\/:*?"<>|\s]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40);
  return [i.kind, clean(i.docNo), clean(i.party)].filter(Boolean).join("_") + ".pdf";
}
