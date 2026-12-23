// =============================================================
// poLogic.ts — أوامر الشراء المحفوظة: أنواع وحسابات وحالات وبحث (دوال نقية، بلا اعتماد على الواجهة).
// الأمر وثيقة مشتريات لا قيد محاسبي: لا يغيّر المخزون ولا الأرصدة. الاستلام الفعلي يتم بفاتورة مشتريات.
// =============================================================
import { smartMatch } from "../../lib/smartSearch";

export type POStatus = "draft" | "sent" | "received" | "cancelled";
export const PO_STATUSES: POStatus[] = ["draft", "sent", "received", "cancelled"];
export type POItem = { product_id: number | null; code: string; name: string; qty: number; cost: number };
export type PurchaseOrder = {
  id: number; organization_id: number; branch_id: number | null; po_no: number; po_year: number; date: string; expected_date: string | null;
  party_id: number | null; supplier_name: string | null; items: POItem[]; subtotal: number; discount_amount: number; tax_rate: number; tax_amount: number; total: number;
  notes: string | null; status: POStatus; purchase_invoice_id: number | null;
};

const r2 = (n: unknown): number => Math.round((Number(n) || 0) * 100) / 100;
const r3 = (n: unknown): number => Math.round((Number(n) || 0) * 1000) / 1000;

export const poNumber = (o: Pick<PurchaseOrder, "po_year" | "po_no">): string => `PO-${o.po_year}-${String(o.po_no).padStart(4, "0")}`;

/** أصناف قادمة من الخادم بأي شكل → مصفوفة آمنة (لا نثق بالأنواع). */
export function parseItems(raw: unknown): POItem[] {
  if (!Array.isArray(raw)) return [];
  const out: POItem[] = [];
  for (const r of raw as Record<string, unknown>[]) {
    if (!r || typeof r !== "object") continue;
    const qty = r3(r.qty); const name = typeof r.name === "string" ? r.name.trim() : ""; if (!(qty > 0) || !name) continue;
    out.push({ product_id: r.product_id == null || !Number.isFinite(Number(r.product_id)) ? null : Number(r.product_id), code: typeof r.code === "string" ? r.code : "", name, qty, cost: Math.max(0, r2(r.cost)) });
  }
  return out;
}

export function computeTotals(items: POItem[], discount: number, taxRate: number): { subtotal: number; discount: number; tax: number; total: number } {
  const subtotal = r2(items.reduce((s, i) => s + r2(i.qty * i.cost), 0));
  const d = Math.min(Math.max(0, r2(discount)), subtotal);
  const rate = Math.max(0, Number(taxRate) || 0);
  const tax = r2((subtotal - d) * rate / 100);
  return { subtotal, discount: d, tax, total: r2(subtotal - d + tax) };
}

export type PODraftErrors = Partial<Record<"items" | "supplier" | "date", { ar: string; en: string }>>;
export function validatePO(d: { items: POItem[]; supplierId: number | ""; supplierName: string; date: string }): PODraftErrors {
  const e: PODraftErrors = {};
  if (!parseItems(d.items).length) e.items = { ar: "أضف صنفًا واحدًا على الأقل بكمية أكبر من صفر", en: "Add at least one item with a quantity above zero" };
  if (d.supplierId === "" && !d.supplierName.trim()) e.supplier = { ar: "اختر المورد أو اكتب اسمه", en: "Choose the supplier or type a name" };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.date)) e.date = { ar: "التاريخ مطلوب", en: "Date is required" };
  return e;
}

const NEXT: Record<POStatus, POStatus[]> = { draft: ["sent", "cancelled"], sent: ["received", "cancelled", "draft"], received: [], cancelled: ["draft"] };
export const canMove = (from: POStatus, to: POStatus): boolean => NEXT[from].includes(to);
/** الحذف النهائي للمسودة والملغى فقط. */
export const canDelete = (s: POStatus): boolean => s === "draft" || s === "cancelled";
/** التعديل على المسودة والمُرسَل فقط. */
export const canEdit = (s: POStatus): boolean => s === "draft" || s === "sent";

export const STATUS_LABEL: Record<POStatus, { ar: string; en: string }> = {
  draft: { ar: "مسودة", en: "Draft" }, sent: { ar: "مُرسَل", en: "Sent" }, received: { ar: "مستلَم", en: "Received" }, cancelled: { ar: "ملغى", en: "Cancelled" },
};

export function matchPO(o: PurchaseOrder, q: string): boolean {
  return smartMatch(q, poNumber(o), o.po_no, o.date, o.supplier_name ?? "", o.notes ?? "", o.total, o.items.map((i) => `${i.code} ${i.name}`).join(" "));
}

export const nextPoNo = (existing: number[]): number => (existing.length ? Math.max(...existing.map((n) => Number(n) || 0)) : 0) + 1;

/** أسطر اقتراحات إعادة الطلب → أصناف أمر شراء (بلا ربط بصنف محدد لأن الأسطر مجمَّعة بالكود). */
export function itemsFromReorder(lines: { code: string; name: string; qty: number; cost: number }[]): POItem[] {
  return parseItems(lines.map((l) => ({ product_id: null, code: l.code, name: l.name, qty: l.qty, cost: l.cost })));
}

/** سطر مسودة أمر الشراء في الواجهة (قيم نصية كما تُكتب في الحقول). */
export type PoDraftLine = { key: number; product_id: number | ""; code: string; name: string; qty: string; cost: string };
export type PoPick = { id: number; code: string; name: string; cost: number };

const fold = (s: unknown): string => String(s ?? "").toLowerCase().replace(/[أإآ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").replace(/[\u064B-\u0652]/g, "");

/** بحث البنود في قائمة أصناف الفرع: كل كلمة يجب أن تظهر في الكود أو الاسم؛ ما يبدأ كوده بالنص يتقدّم. */
export function filterPoProducts(products: PoPick[], query: string, limit = 30): PoPick[] {
  const toks = fold(query).split(/\s+/).filter(Boolean); if (!toks.length) return [];
  const scored: { p: PoPick; s: number }[] = [];
  for (const p of products) {
    const code = fold(p.code), name = fold(p.name), hay = `${code} ${name}`;
    if (!toks.every((t) => hay.includes(t))) continue;
    scored.push({ p, s: code === toks.join(" ") ? 0 : code.startsWith(toks[0]) ? 1 : name.startsWith(toks[0]) ? 2 : 3 });
  }
  return scored.sort((a, b) => a.s - b.s).slice(0, limit).map((x) => x.p);
}

/** إضافة صنف من البحث العلوي: الصنف الموجود تزيد كميته، وإلا يُضاف سطرًا جديدًا في الأسفل. */
export function addPoLine(lines: PoDraftLine[], p: PoPick, key: number): { lines: PoDraftLine[]; key: number } {
  const ex = lines.find((l) => l.product_id === p.id);
  if (ex) return { key: ex.key, lines: lines.map((l) => (l.key === ex.key ? { ...l, qty: String((Number(l.qty) || 0) + 1) } : l)) };
  return { key, lines: [...lines, { key, product_id: p.id, code: p.code, name: p.name, qty: "1", cost: String(p.cost ?? 0) }] };
}
