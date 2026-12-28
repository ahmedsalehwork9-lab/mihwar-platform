import { describe, expect, it } from "vitest";
import { addDays, allowedActions, bucketOf, buildPatch, buildRows, countByBucket, daysBetween, matchFollow } from "./followupLogic";
import type { GLQuotation } from "../../../lib/accountingDb";

const T = "2026-12-28";
const q = (o: Partial<GLQuotation>): GLQuotation => ({ id: 1, organization_id: 1, branch_id: 73, quotation_no: 1, quotation_year: 2026, date: "2026-12-20", valid_until: "2027-01-30", party_id: 1, customer_name: "عميل", items: [], subtotal: 100, discount_amount: 0, tax_rate: 15, tax_amount: 15, tax_inclusive: false, total: 115, notes: null, status: "draft", invoice_id: null, extra: null, ...o } as GLQuotation);

describe("متابعة العروض", () => {
  it("التواريخ", () => { expect(daysBetween("2026-12-20", T)).toBe(8); expect(addDays("2026-12-30", 3)).toBe("2027-01-02"); });
  it("التصنيف بالأولوية", () => {
    expect(bucketOf(q({ valid_until: "2026-12-01" }), T)).toBe("expired");
    expect(bucketOf(q({ status: "sent", valid_until: "2026-12-01" }), T)).toBe("expired");
    expect(bucketOf(q({ status: "accepted" }), T)).toBe("accepted_open");
    expect(bucketOf(q({ status: "sent", valid_until: "2026-12-30" }), T)).toBe("expiring");
    expect(bucketOf(q({ status: "sent", extra: { sent_at: "2026-12-20" } as never }), T)).toBe("no_reply");
    expect(bucketOf(q({ status: "sent", extra: { sent_at: "2026-12-27" } as never }), T)).toBeNull();
    expect(bucketOf(q({ status: "sent", date: "2026-12-10", extra: null }), T)).toBe("no_reply");
    expect(bucketOf(q({ date: "2026-12-20" }), T)).toBe("draft_stale");
    expect(bucketOf(q({ date: "2026-12-28" }), T)).toBeNull();
  });
  it("المحوَّل/المرفوض مستبعد", () => {
    expect(bucketOf(q({ status: "converted" }), T)).toBeNull(); expect(bucketOf(q({ invoice_id: 5 }), T)).toBeNull(); expect(bucketOf(q({ status: "rejected" }), T)).toBeNull();
  });
  it("الصفوف مرتبة وبالملخص", () => {
    const rows = buildRows([q({ id: 1, status: "accepted", total: 50 }), q({ id: 2, valid_until: "2026-12-01", total: 10 }), q({ id: 3, status: "accepted", total: 500 })], (x) => x.customer_name ?? "", () => "055", T);
    expect(rows.map((r) => r.q.id)).toEqual([2, 3, 1]);
    const c = countByBucket(rows); expect(c.accepted_open).toEqual({ count: 2, total: 550 }); expect(c.expired.count).toBe(1);
    expect(matchFollow(rows[0], "QT-2026-0001")).toBe(true); expect(matchFollow(rows[0], "غير موجود")).toBe(false);
  });
  it("buildPatch: إرسال/قبول/رفض/تمديد/ملاحظة", () => {
    const s = buildPatch(q({}), "sent", T); expect(s.ok && s.patch.status).toBe("sent"); expect(s.ok && s.patch.extra.sent_at).toBe(T);
    expect(buildPatch(q({ status: "sent" }), "sent", T)).toEqual({ ok: false, error: "not_allowed" });
    const a = buildPatch(q({ status: "sent", extra: { customer_phone: "1" } as never }), "accepted", T); expect(a.ok && a.patch.extra).toMatchObject({ accepted_at: T, customer_phone: "1" });
    expect(buildPatch(q({}), "rejected", T)).toEqual({ ok: false, error: "reason_required" });
    const r = buildPatch(q({}), "rejected", T, { reason: " سعر " }); expect(r.ok && r.patch.extra.closed_reason).toBe("سعر");
    const e1 = buildPatch(q({ valid_until: "2026-12-01" }), "extend", T, { days: 7 }); expect(e1.ok && e1.patch.valid_until).toBe("2027-01-04");
    const e2 = buildPatch(q({ valid_until: "2027-01-10" }), "extend", T, { days: 7 }); expect(e2.ok && e2.patch.valid_until).toBe("2027-01-17");
    expect(buildPatch(q({}), "extend", T, { days: 0 })).toEqual({ ok: false, error: "days_invalid" });
    const n = buildPatch(q({}), "note", T, { note: "اتصلت" }); expect(n.ok && n.patch.extra.follow_note).toBe("اتصلت"); expect(n.ok && n.patch.status).toBeUndefined();
  });
  it("المحوَّل لا يُعدَّل والإجراءات المسموحة", () => {
    expect(buildPatch(q({ status: "converted" }), "note", T)).toEqual({ ok: false, error: "converted" });
    expect(buildPatch(q({ invoice_id: 3 }), "sent", T)).toEqual({ ok: false, error: "converted" });
    expect(allowedActions(q({}))).toEqual(["sent", "note", "extend", "accepted", "rejected"]);
    expect(allowedActions(q({ status: "accepted" }))).toEqual(["note", "extend", "rejected"]);
    expect(allowedActions(q({ status: "rejected" }))).toEqual([]);
  });
});
