import { describe, it, expect, vi } from "vitest";
vi.mock("../../lib/supabase", () => ({ supabase: {} }));
import { aggregateInvoice, checkDraft, deliveredByProduct, deliveryState, filterNotes, noteLabel, prefillDraft, remainingLines, soleActiveNote, EMPTY_NOTE_FILTER, type NoteView } from "./deliveryLogic";

const items = [
  { product_id: 11, qty: 5, description: "Filter", product_code: "A1" },
  { product_id: 12, qty: 2, description: "Pad", product_code: "A2", unit: "pcs" },
  { product_id: 11, qty: 1, description: "Filter", product_code: "A1" },
  { description: "Service", qty: 1 },
  { product_id: 13, qty: 0 },
];
const note = (status: "delivered" | "cancelled", lines: [number, number][]) => ({ status, items: lines.map(([product_id, qty]) => ({ product_id, qty })) });

describe("aggregateInvoice", () => {
  it("يدمج نفس الصنف ويتجاهل الخدمات والكمية صفر", () => {
    const a = aggregateInvoice(items); expect(a).toHaveLength(2);
    expect(a.find((x) => x.productId === 11)?.invoiced).toBe(6); expect(a.find((x) => x.productId === 12)?.unit).toBe("pcs");
  });
  it("فارغ/null", () => { expect(aggregateInvoice(null)).toEqual([]); expect(aggregateInvoice(undefined)).toEqual([]); });
});
describe("المتبقي والحالة", () => {
  it("المذكرة الملغاة لا تُحتسب", () => {
    expect(deliveredByProduct([note("delivered", [[11, 2]]), note("cancelled", [[11, 4]])]).get(11)).toBe(2);
  });
  it("none → partial → full", () => {
    expect(deliveryState(remainingLines(items, []))).toBe("none");
    const p = remainingLines(items, [note("delivered", [[11, 3]])]); expect(deliveryState(p)).toBe("partial"); expect(p.find((x) => x.productId === 11)?.remaining).toBe(3);
    expect(deliveryState(remainingLines(items, [note("delivered", [[11, 6], [12, 2]])]))).toBe("full");
  });
  it("بلا أصناف مخزنية → na", () => expect(deliveryState(remainingLines([{ description: "x", qty: 1 }], []))).toBe("na"));
  it("كسور الكمية لا تترك فتات", () => expect(remainingLines([{ product_id: 1, qty: 0.3 }], [note("delivered", [[1, 0.1], [1, 0.2]])])[0].remaining).toBe(0));
});
describe("checkDraft", () => {
  const rem = remainingLines(items, [note("delivered", [[11, 3]])]);
  it("التعبئة المبدئية = كل المتبقي وتمر", () => { const c = checkDraft(prefillDraft(rem)); expect(c.ok).toBe(true); expect(c.total).toBe(5); expect(c.payload).toHaveLength(2); });
  it("أكبر من المتبقي خطأ over", () => { const c = checkDraft([{ productId: 11, qty: "4", remaining: 3 }]); expect(c.ok).toBe(false); expect(c.errors[11]).toBe("over"); });
  it("سالب/نص خطأ invalid، والصفر والفارغ يُهملان", () => {
    expect(checkDraft([{ productId: 1, qty: "-1", remaining: 5 }]).errors[1]).toBe("invalid");
    expect(checkDraft([{ productId: 1, qty: "abc", remaining: 5 }]).errors[1]).toBe("invalid");
    const e = checkDraft([{ productId: 1, qty: "0", remaining: 5 }, { productId: 2, qty: "", remaining: 5 }]); expect(e.empty).toBe(true); expect(e.ok).toBe(false);
  });
  it("جزء ناجح مع جزء خاطئ لا يُقبل", () => expect(checkDraft([{ productId: 1, qty: "1", remaining: 5 }, { productId: 2, qty: "9", remaining: 5 }]).ok).toBe(false));
});
describe("الترقيم والتصفية", () => {
  it("DN-2026-0007", () => expect(noteLabel({ note_year: 2026, note_no: 7 })).toBe("DN-2026-0007"));
  const mk = (id: number, status: "delivered" | "cancelled", date: string, customer: string): NoteView => ({
    id, organization_id: 1, branch_id: 72, invoice_id: id, note_year: 2026, note_no: id, note_date: date, status, receiver_name: "علي", receiver_phone: null, driver_name: null, vehicle_no: null, notes: null,
    items: [{ product_id: 1, code: "HY86590-28000", description: "كلبس", qty: 1 }], items_count: 1, total_qty: 1, created_by: null, created_at: "", cancelled_at: null, cancel_reason: null, invoiceLabel: `INV-${id}`, customer });
  const rows = [mk(1, "delivered", "2026-12-01", "مؤسسة النور"), mk(2, "cancelled", "2026-12-10", "شركة الأمل")];
  it("حالة وتاريخ وبحث ذكي", () => {
    expect(filterNotes(rows, { ...EMPTY_NOTE_FILTER, status: "cancelled" }).map((r) => r.id)).toEqual([2]);
    expect(filterNotes(rows, { ...EMPTY_NOTE_FILTER, from: "2026-12-05" }).map((r) => r.id)).toEqual([2]);
    expect(filterNotes(rows, { ...EMPTY_NOTE_FILTER, q: "النور" }).map((r) => r.id)).toEqual([1]);
    expect(filterNotes(rows, { ...EMPTY_NOTE_FILTER, q: "hy86590" }).map((r) => r.id)).toEqual([1, 2]);
    expect(filterNotes(rows, { ...EMPTY_NOTE_FILTER, q: "DN-2026-0002" }).map((r) => r.id)).toEqual([2]);
  });
});

describe("فتح مذكرات فاتورة من السجل", () => {
  const n = (id: number, invoice_id: number, status: "delivered" | "cancelled"): NoteView => ({
    id, organization_id: 1, branch_id: 72, invoice_id, note_year: 2026, note_no: id, note_date: "2026-12-01", status, receiver_name: null, receiver_phone: null, driver_name: null, vehicle_no: null, notes: null,
    items: [{ product_id: 1, code: "A", description: "x", qty: 1 }], items_count: 1, total_qty: 1, created_by: null, created_at: "", cancelled_at: null, cancel_reason: null, invoiceLabel: `INV-${invoice_id}`, customer: "c" });
  const rows = [n(1, 10, "delivered"), n(2, 10, "cancelled"), n(3, 11, "delivered"), n(4, 11, "delivered")];
  it("التصفية بالفاتورة وحدها", () => {
    expect(filterNotes(rows, { ...EMPTY_NOTE_FILTER, invoiceId: 10 }).map((r) => r.id)).toEqual([1, 2]);
    expect(filterNotes(rows, { ...EMPTY_NOTE_FILTER, invoiceId: null }).map((r) => r.id)).toEqual([1, 2, 3, 4]);
    expect(filterNotes(rows, { ...EMPTY_NOTE_FILTER, invoiceId: 99 })).toEqual([]);
  });
  it("المذكرة الفعّالة الوحيدة تُفتح مباشرة، وإلا لا", () => {
    expect(soleActiveNote(rows, 10)?.id).toBe(1);      // الملغاة لا تُحسب
    expect(soleActiveNote(rows, 11)).toBeNull();       // اثنتان فعّالتان
    expect(soleActiveNote(rows, 99)).toBeNull();
    expect(soleActiveNote([n(5, 12, "cancelled")], 12)).toBeNull();
  });
});
