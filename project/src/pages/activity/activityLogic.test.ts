import { describe, expect, it } from "vitest";
import { describeActivity, fmtAt, parseRow, sortActivity } from "./activityLogic";

describe("سجل نشاط المستندات", () => {
  it("إنشاء", () => {
    expect(describeActivity({ action: "created", changes: { status: "draft", total: 115 }, note: null }, "ar")).toEqual({ icon: "create", title: "أُنشئ", detail: "مسودة · الإجمالي 115" });
    expect(describeActivity({ action: "created", changes: null, note: null }, "en").title).toBe("Created");
  });
  it("تغيّر الحالة مع تفاصيل الحقول", () => {
    const d = describeActivity({ action: "status_sent", changes: { fields: ["extra", "status", "valid_until"], status: { from: "draft", to: "sent" }, valid_until: { from: "2027-01-01", to: "2027-02-01" } }, note: null }, "ar");
    expect(d.title).toBe("الحالة: مُرسَل"); expect(d.detail).toBe("مسودة → مُرسَل · صالح حتى: 2027-01-01 ← 2027-02-01"); expect(d.icon).toBe("status");
    expect(describeActivity({ action: "status_cancelled", changes: { status: { from: "posted", to: "cancelled" } }, note: null }, "en")).toMatchObject({ icon: "cancel", title: "Status: Cancelled", detail: "Posted → Cancelled" });
  });
  it("تعديل: قيم قبل/بعد وحقول بلا قيم", () => {
    const d = describeActivity({ action: "updated", changes: { fields: ["items", "paid_amount"], paid_amount: { from: 0, to: 50 } }, note: null }, "ar");
    expect(d).toEqual({ icon: "edit", title: "عُدِّل", detail: "المدفوع: 0 ← 50 · تغيّر: الأصناف" });
  });
  it("أحداث الواجهة", () => {
    expect(describeActivity({ action: "shared_whatsapp", changes: null, note: "966555" }, "ar")).toEqual({ icon: "share", title: "أُرسل بواتساب", detail: "966555" });
    expect(describeActivity({ action: "printed", changes: null, note: null }, "en").title).toBe("Printed");
  });
  it("الترتيب والتحليل والوقت", () => {
    const rows = [parseRow({ id: 1, doc_type: "quotation", doc_id: 5, action: "created", at: "2026-12-28T10:00:00Z" }), parseRow({ id: 2, doc_type: "quotation", doc_id: 5, action: "updated", at: "2026-12-28T11:00:00Z", actor_name: "أحمد" })];
    expect(sortActivity(rows).map((r) => r.id)).toEqual([2, 1]); expect(rows[1].actorName).toBe("أحمد");
    expect(fmtAt("2026-12-28T10:00:00Z", "en")).toContain("2026"); expect(fmtAt("bad", "ar")).toBe("bad");
  });
});
