import { describe, expect, it } from "vitest";
import { canCancelRequest, checkDraft, draftFromSuggestions, filterRequests, localizeRpcError, parseItems, parseQty, parseRequest, pendingCount, reqNumber, type ReorderRequest } from "./requestsLogic";
import { smartMatch } from "../../lib/smartSearch";
import { actionLabel, actionTone } from "../../accounting/audit/auditLogic";
import type { Suggestion } from "./reorderLogic";

const sug = (o: Partial<Suggestion>): Suggestion => ({ branchId: 72, productId: 1, code: "A1", name: "Filter", qty: 2, daily: 1, daysLeft: 2, reorderPoint: 5, need: 10, transfers: [], buyQty: 10, action: "buy", urgency: "low", cost: 10.5, buyValue: 105, ...o });
const req = (o: Partial<ReorderRequest>): ReorderRequest => ({ id: 1, branchId: 72, year: 2026, no: 7, status: "pending", items: [], itemsCount: 1, estValue: 0, notes: "", createdBy: "u1", createdAt: "2026-12-23T08:00:00Z", decidedBy: null, decidedAt: null, reason: "", ...o });

describe("requestsLogic", () => {
  it("رقم الطلب", () => { expect(reqNumber({ year: 2026, no: 7 })).toBe("RR-2026-0007"); });
  it("تحليل صف الطلب وأصنافه", () => {
    const r = parseRequest({ id: 3, branch_id: 72, req_year: 2026, req_no: 3, status: "approved", items: [{ product_id: 5, code: "X", name: "Pad", on_hand: 0, reorder_level: 5, min_qty: null, cost: 40, suggested: 5, qty: 6 }], items_count: 1, est_value: "240.00", notes: null, decided_at: "2026-12-24T00:00:00Z" });
    expect(r?.status).toBe("approved"); expect(r?.estValue).toBe(240); expect(r?.items[0]).toMatchObject({ productId: 5, qty: 6, minQty: null, reorderLevel: 5 });
  });
  it("صف بحالة غير معروفة أو بلا معرّف يُهمل", () => {
    expect(parseRequest({ id: 1, status: "weird" })).toBeNull(); expect(parseRequest({ status: "pending" })).toBeNull();
    expect(parseItems("x")).toEqual([]); expect(parseItems([null, { product_id: 0 }, { product_id: 2, qty: 1 }])).toHaveLength(1);
  });
  it("المسودة: أصناف الفرع المطلوب شراؤها فقط، مرتبة بالاسم", () => {
    const d = draftFromSuggestions([sug({ productId: 2, name: "B" }), sug({ productId: 3, name: "A" }), sug({ productId: 4, buyQty: 0 }), sug({ productId: 5, branchId: 73 })], 72);
    expect(d.map((x) => x.productId)).toEqual([3, 2]); expect(d[0].qty).toBe("10");
  });
  it("الكمية: موجبة منتهية ≤ 10 ملايين", () => {
    expect(parseQty("5")).toBe(5); expect(parseQty(" 2.5 ")).toBe(2.5); expect(parseQty("1.23456")).toBe(1.235);
    for (const bad of ["", "0", "-1", "abc", "1e9", "Infinity", "   "]) expect(parseQty(bad), bad).toBeNull();
  });
  it("فحص المسودة: يعدّ غير الصالح ويحسب القيمة ويحتفظ بالمقترح", () => {
    const d = draftFromSuggestions([sug({ productId: 1, buyQty: 10, cost: 10 }), sug({ productId: 2, buyQty: 4, cost: 5 })], 72);
    d[1].qty = "0"; const c = checkDraft(d);
    expect(c.invalid).toBe(1); expect(c.payload).toEqual([{ product_id: 1, qty: 10, suggested: 10 }]); expect(c.value).toBe(100);
  });
  it("رسالة الخطأ تُعرض بلغة الواجهة", () => {
    const m = "this branch already has a pending request — لهذا الفرع طلب معلّق بالفعل";
    expect(localizeRpcError(m, "ar")).toBe("لهذا الفرع طلب معلّق بالفعل"); expect(localizeRpcError(m, "en")).toBe("this branch already has a pending request");
    expect(localizeRpcError("boom", "ar")).toBe("boom");
  });
  it("الإلغاء: المعلّق فقط، لصاحبه (بصلاحية الإنشاء) أو لمن يعتمد", () => {
    expect(canCancelRequest(req({}), "u1", true, false)).toBe(true);
    expect(canCancelRequest(req({}), "u2", true, false)).toBe(false);
    expect(canCancelRequest(req({}), "u2", false, true)).toBe(true);
    expect(canCancelRequest(req({}), "u1", false, false)).toBe(false);
    expect(canCancelRequest(req({ status: "approved" }), "u1", true, true)).toBe(false);
  });
  it("التصفية بالحالة والفرع والبحث الذكي", () => {
    const rows = [req({ id: 1, items: [{ productId: 1, code: "A1", name: "فلتر زيت", onHand: 0, reorderLevel: null, minQty: null, cost: 1, suggested: 1, qty: 1 }] }), req({ id: 2, branchId: 73, status: "approved", no: 8 })];
    const bn = (id: number): string => (id === 72 ? "الثقبة" : "دلة");
    expect(filterRequests(rows, { status: "pending", branch: null }, "", bn, smartMatch).map((r) => r.id)).toEqual([1]);
    expect(filterRequests(rows, { status: "all", branch: 73 }, "", bn, smartMatch).map((r) => r.id)).toEqual([2]);
    expect(filterRequests(rows, { status: "all", branch: null }, "فلتر", bn, smartMatch).map((r) => r.id)).toEqual([1]);
    expect(filterRequests(rows, { status: "all", branch: null }, "RR-2026-0008", bn, smartMatch).map((r) => r.id)).toEqual([2]);
    expect(pendingCount(rows)).toBe(1);
  });
  it("سجل التدقيق يعرف إجراءات إعادة الطلب", () => {
    expect(actionLabel("reorder_approve", true)).toBe("اعتماد طلب إعادة طلب"); expect(actionLabel("reorder_create", false)).toBe("Reorder request sent");
    expect(actionTone("reorder_approve")).toBe("good"); expect(actionTone("reorder_reject")).toBe("bad");
  });
});
