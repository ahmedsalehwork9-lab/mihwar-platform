// =============================================================
// poHandoff.ts — تمرير أمر شراء إلى نموذج فاتورة المشتريات (تعبئة مسبقة للمراجعة فقط، لا حفظ تلقائي).
// ينتقل عبر sessionStorage مرة واحدة (يُستهلك عند القراءة).
// =============================================================
import { parseItems, poNumber, type POItem, type PurchaseOrder } from "./poLogic";

export const PO_HANDOFF_KEY = "mihwar_po_to_invoice";
export type PoHandoff = { poId: number; poNo: string; supplierName: string; supplierPartyId: number | null; items: POItem[]; taxRate: number };

export const buildHandoff = (o: PurchaseOrder): PoHandoff => ({ poId: o.id, poNo: poNumber(o), supplierName: o.supplier_name ?? "", supplierPartyId: o.party_id, items: o.items, taxRate: o.tax_rate });

export function parseHandoff(raw: string | null): PoHandoff | null {
  if (!raw) return null;
  try {
    const j = JSON.parse(raw) as Record<string, unknown>; if (!j || typeof j !== "object") return null;
    const items = parseItems(j.items); if (!items.length) return null;
    return { poId: Number(j.poId) || 0, poNo: typeof j.poNo === "string" ? j.poNo : "", supplierName: typeof j.supplierName === "string" ? j.supplierName : "", supplierPartyId: j.supplierPartyId == null ? null : Number(j.supplierPartyId), items, taxRate: Number.isFinite(Number(j.taxRate)) ? Number(j.taxRate) : 15 };
  } catch { return null; }
}
export const peekHandoff = (): boolean => { try { return parseHandoff(sessionStorage.getItem(PO_HANDOFF_KEY)) != null; } catch { return false; } };
export function takeHandoff(): PoHandoff | null { try { const h = parseHandoff(sessionStorage.getItem(PO_HANDOFF_KEY)); sessionStorage.removeItem(PO_HANDOFF_KEY); return h; } catch { return null; } }
export function putHandoff(h: PoHandoff): boolean { try { sessionStorage.setItem(PO_HANDOFF_KEY, JSON.stringify(h)); return true; } catch { return false; } }
