// =============================================================
// invoiceReadLogic.ts — منطق نقي لقراءة فاتورة مورد: تحقق من ناتج النموذج، وبناء أسطر قيد مقترحة للمراجعة.
// الناتج مقترح فقط: لا ترحيل تلقائي، والمستخدم يراجع ويعدّل قبل الحفظ.
// =============================================================
import { normalizeText } from "../../lib/smartSearch";

export type ReadInvoice = { supplier: string; invoiceNo: string; date: string; description: string; subtotal: number; vat: number; total: number; vatRatePct: number | null; paid: "cash" | "credit" | "unknown"; /** إيصال تحويل بنكي (لا فاتورة): subtotal=total=المبلغ، بلا ضريبة */ transfer?: { direction: "out" | "in" | "unknown"; ref: string; bankAccountNo: string } };
export type ReadResult = { ok: true; inv: ReadInvoice; warnings: string[] } | { ok: false; error: "PARSE" | "EMPTY" };

const n2 = (x: unknown): number => { const v = typeof x === "number" ? x : Number(String(x ?? "").replace(/[,\s]/g, "").replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))); return Number.isFinite(v) ? Math.round(v * 100) / 100 : 0; };
const isoDate = (s: unknown): string => { const m = String(s ?? "").match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[1]}-${m[2]}-${m[3]}` : ""; };

/** يستخرج أول كائن JSON من رد النموذج (قد يحيط به نص أو ```). */
export function extractJson(text: string): unknown {
  const a = text.indexOf("{"), b = text.lastIndexOf("}"); if (a < 0 || b <= a) return null;
  try { return JSON.parse(text.slice(a, b + 1)); } catch { return null; }
}

export function parseReadResult(text: string): ReadResult {
  const j = extractJson(text) as Record<string, unknown> | null; if (!j || typeof j !== "object") return { ok: false, error: "PARSE" };
  let subtotal = n2(j.subtotal), vat = n2(j.vat), total = n2(j.total); const warnings: string[] = [];
  if (!total && !subtotal) return { ok: false, error: "EMPTY" };
  if (!total) total = Math.round((subtotal + vat) * 100) / 100;
  if (!subtotal) subtotal = Math.round((total - vat) * 100) / 100;
  if (Math.abs(subtotal + vat - total) > 0.05) { warnings.push("TOTAL_MISMATCH"); }
  const date = isoDate(j.date); if (!date) warnings.push("NO_DATE");
  const paid = j.paid === "cash" || j.paid === "credit" ? (j.paid as "cash" | "credit") : "unknown";
  const rate = subtotal > 0 && vat > 0 ? Math.round((vat / subtotal) * 1000) / 10 : null;
  return { ok: true, warnings, inv: { supplier: String(j.supplier ?? "").trim(), invoiceNo: String(j.invoice_no ?? "").trim(), date, description: String(j.description ?? "").trim(), subtotal, vat, total, vatRatePct: rate, paid } };
}

export type Pick = { id: number; name: string; type?: string };
const nm = (s: string): string => normalizeText(s);
/** أقرب عنصر بالاسم: تطابق تام ثم احتواء؛ وإلا null. */
export function matchByName<T extends Pick>(name: string, list: T[]): T | null {
  const q = nm(name); if (!q) return null;
  return list.find((x) => nm(x.name) === q) ?? list.find((x) => nm(x.name).includes(q) || q.includes(nm(x.name))) ?? null;
}

export type DraftLine = { account_id: number | ""; debit: string; credit: string; note: string; party_id: number | null };
const fmt = (n: number): string => n.toFixed(2).replace(/\.00$/, "");

/** أسطر القيد: مدين (مخزون/مشتريات أو الحساب المختار) + مدين ضريبة المدخلات + دائن المورد (أو الخزنة/البنك عند الدفع). */
export function buildLines(inv: ReadInvoice, acc: { expense: number | ""; vat: number | ""; credit: number | ""; supplierPartyId: number | null }): DraftLine[] {
  const note = [inv.supplier, inv.invoiceNo && `#${inv.invoiceNo}`].filter(Boolean).join(" ");
  const out: DraftLine[] = [{ account_id: acc.expense, debit: fmt(inv.subtotal), credit: "", note, party_id: null }];
  if (inv.vat > 0) out.push({ account_id: acc.vat, debit: fmt(inv.vat), credit: "", note: `ضريبة ${inv.vatRatePct ?? ""}%`.trim(), party_id: null });
  out.push({ account_id: acc.credit, debit: "", credit: fmt(inv.total), note, party_id: acc.supplierPartyId });
  return out;
}
