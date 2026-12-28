// =============================================================
// matchLogic.ts — المطابقة الثلاثية (دوال نقية): أمر الشراء ↔ الاستلام ↔ فاتورة المورد.
// الاستلام وثيقة فقط: لا يغيّر المخزون ولا الأرصدة. الفاتورة وحدها تُرحِّل المخزون والمحاسبة كما هو اليوم.
// =============================================================
import type { POItem } from "./poLogic";

export type GrnLine = { line: number; qty: number };
export type Grn = { id: number; grn_no: number; grn_year: number; date: string; status: "posted" | "cancelled"; items: GrnLine[]; notes: string | null; cancel_reason: string | null };
export type InvItem = { product_id: number | null; description: string; qty: number; unit_cost: number; line_total?: number | null };
export type MatchFlag = "not_received" | "over_invoiced" | "over_ordered" | "price_var" | "not_on_order" | "short_received";
export type MatchLine = {
  line: number | null; code: string; name: string; ordered: number; received: number; remaining: number;
  invoiced: number | null; poCost: number; invCost: number | null; priceVarPct: number | null; flags: MatchFlag[];
};
export type MatchStatus = "no_receipts" | "receiving" | "awaiting_invoice" | "matched" | "mismatch";
export const PRICE_TOL_PCT = 2;
export const TOL_MAX_PCT = 50;
/** نسبة سماح فرق السعر من نص مدخل: رقم بين 0 و50، وإلا الافتراضي. */
export function parseTol(raw: string | number | null | undefined): number {
  if (raw == null || String(raw).trim() === "") return PRICE_TOL_PCT;
  const n = typeof raw === "number" ? raw : Number(String(raw ?? "").replace(",", ".").trim());
  if (!Number.isFinite(n) || n < 0) return PRICE_TOL_PCT;
  return Math.min(TOL_MAX_PCT, Math.round(n * 100) / 100);
}
export const tolKey = (orgId: number): string => `mihwar_po_price_tol:${orgId}`;
const EPS = 0.0005;
const r3 = (n: unknown): number => Math.round((Number(n) || 0) * 1000) / 1000;
const r2 = (n: unknown): number => Math.round((Number(n) || 0) * 100) / 100;
const fold = (s: unknown): string => String(s ?? "").toLowerCase().replace(/\s+/g, " ").trim();
export const grnNumber = (g: Pick<Grn, "grn_year" | "grn_no">): string => `GRN-${g.grn_year}-${String(g.grn_no).padStart(4, "0")}`;

/** المستلَم لكل سطر من أمر الشراء (الاستلامات الملغاة لا تُحتسب). */
export function receivedByLine(grns: Grn[]): Map<number, number> {
  const m = new Map<number, number>();
  for (const g of grns) { if (g.status !== "posted") continue; for (const i of g.items) m.set(i.line, r3((m.get(i.line) ?? 0) + (Number(i.qty) || 0))); }
  return m;
}

/** الباقي المسموح استلامه لكل سطر. */
export const remainingByLine = (items: POItem[], grns: Grn[]): number[] => { const rec = receivedByLine(grns); return items.map((it, i) => Math.max(0, r3(it.qty - (rec.get(i) ?? 0)))); };

/** يطابق بنود الفاتورة مع أسطر الأمر: بمعرّف الصنف أولًا ثم بالاسم/الكود المتطابق؛ ما لا يطابق يظهر «غير وارد في الأمر». */
export function buildMatch(items: POItem[], grns: Grn[], invoice: InvItem[] | null, tolPct: number = PRICE_TOL_PCT): MatchLine[] {
  const rec = receivedByLine(grns);
  const used = new Set<number>();
  const rows: MatchLine[] = items.map((it, idx) => {
    let q = 0; let val = 0; let any = false;
    (invoice ?? []).forEach((v, k) => {
      if (used.has(k)) return;
      const hit = (v.product_id != null && it.product_id != null) ? v.product_id === it.product_id : (fold(v.description) !== "" && (fold(v.description) === fold(it.name) || (it.code !== "" && fold(v.description) === fold(it.code))));
      if (!hit) return; used.add(k); any = true;
      const qq = Number(v.qty) || 0; q += qq; val += v.line_total != null && Number.isFinite(Number(v.line_total)) ? Number(v.line_total) : qq * (Number(v.unit_cost) || 0);
    });
    const received = rec.get(idx) ?? 0; const invoiced = invoice == null ? null : r3(q);
    const invCost = invoice != null && any && q > 0 ? r2(val / q) : null;
    const priceVarPct = invCost != null ? (it.cost > 0 ? Math.round(((invCost - it.cost) / it.cost) * 10000) / 100 : (invCost > 0 ? 100 : 0)) : null;
    const flags: MatchFlag[] = [];
    if (invoiced != null && invoiced > EPS) {
      if (received < EPS) flags.push("not_received"); else if (invoiced > received + EPS) flags.push("over_invoiced");
      if (invoiced > it.qty + EPS) flags.push("over_ordered");
    }
    if (priceVarPct != null && Math.abs(priceVarPct) > tolPct) flags.push("price_var");
    if (received > EPS && received + EPS < it.qty) flags.push("short_received");
    return { line: idx, code: it.code, name: it.name, ordered: it.qty, received, remaining: Math.max(0, r3(it.qty - received)), invoiced, poCost: it.cost, invCost, priceVarPct, flags };
  });
  (invoice ?? []).forEach((v, k) => {
    if (used.has(k) || !(Number(v.qty) > 0)) return;
    rows.push({ line: null, code: "", name: v.description || "—", ordered: 0, received: 0, remaining: 0, invoiced: r3(v.qty), poCost: 0, invCost: r2(v.unit_cost), priceVarPct: null, flags: ["not_on_order"] });
  });
  return rows;
}

const HARD: MatchFlag[] = ["not_received", "over_invoiced", "over_ordered", "price_var", "not_on_order"];
export function matchStatus(rows: MatchLine[], hasInvoice: boolean): MatchStatus {
  const anyRec = rows.some((r) => r.received > EPS);
  if (hasInvoice && rows.some((r) => r.flags.some((f) => HARD.includes(f)))) return "mismatch";
  if (!hasInvoice) return anyRec ? (rows.every((r) => r.line == null || r.received + EPS >= r.ordered) ? "awaiting_invoice" : "receiving") : "no_receipts";
  const ordered = rows.filter((r) => r.line != null);
  const full = ordered.every((r) => r.received + EPS >= r.ordered && Math.abs((r.invoiced ?? 0) - r.ordered) <= EPS);
  return full ? "matched" : (anyRec ? "receiving" : "mismatch");
}

export const STATUS_TXT: Record<MatchStatus, { ar: string; en: string; tone: string }> = {
  no_receipts: { ar: "لم يُستلم شيء", en: "Nothing received", tone: "border-slate-500/40 text-slate-300" },
  receiving: { ar: "استلام جزئي", en: "Partly received", tone: "border-amber-500/40 text-amber-300" },
  awaiting_invoice: { ar: "مستلَم بانتظار الفاتورة", en: "Received, awaiting invoice", tone: "border-blue-500/40 text-blue-300" },
  matched: { ar: "مطابق", en: "Matched", tone: "border-emerald-500/40 text-emerald-300" },
  mismatch: { ar: "فروقات تحتاج مراجعة", en: "Needs review", tone: "border-red-500/40 text-red-300" },
};
export const FLAG_TXT: Record<MatchFlag, { ar: string; en: string }> = {
  not_received: { ar: "فُوتِر ولم يُستلم", en: "Invoiced, not received" },
  over_invoiced: { ar: "الفاتورة أكبر من المستلَم", en: "Invoiced more than received" },
  over_ordered: { ar: "الفاتورة أكبر من الأمر", en: "Invoiced more than ordered" },
  price_var: { ar: "فرق سعر", en: "Price variance" },
  not_on_order: { ar: "غير وارد في الأمر", en: "Not on the order" },
  short_received: { ar: "استلام ناقص", en: "Short received" },
};

/** كميات الاستلام المُدخلة (نص) → أسطر صالحة للإرسال؛ تتجاهل الفارغ وتُرجع أخطاء لما يتجاوز الباقي. */
export function parseReceiptInput(raw: Record<number, string>, remaining: number[]): { lines: GrnLine[]; error: "empty" | "exceeds" | "invalid" | null } {
  const lines: GrnLine[] = []; let bad: "exceeds" | "invalid" | null = null;
  for (const [k, v] of Object.entries(raw)) {
    const s = String(v ?? "").trim().replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/٫/g, "."); if (s === "") continue;
    const n = Number(s); const line = Number(k);
    if (!Number.isFinite(n) || n <= 0 || !Number.isInteger(line) || line < 0 || line >= remaining.length) { bad = "invalid"; continue; }
    if (r3(n) > remaining[line] + EPS) { bad = bad ?? "exceeds"; continue; }
    lines.push({ line, qty: r3(n) });
  }
  if (bad) return { lines: [], error: bad };
  return lines.length ? { lines: lines.sort((a, b) => a.line - b.line), error: null } : { lines: [], error: "empty" };
}
