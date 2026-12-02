import { describe, expect, it } from "vitest";
import { EMPTY_END_DRAFT, buildEndPayload, groupByCenter, groupByEndCustomer, matchesEndCustomer, toCsv, validateEndDraft, type EndCustomer, type InvoiceRow } from "./endCustomerLogic";

const E = (id: number, party: number, name: string, phone: string | null = null): EndCustomer => ({ id, organization_id: 1, party_id: party, name, phone, vehicle: null, notes: null, is_active: true });
const R = (id: number, party: number, end: number | null, total: number, paid: number, status = "posted"): InvoiceRow =>
  ({ id, invoice_no: id, invoice_year: 2026, date: "2026-12-01", party_id: party, customer_name: party === 1 ? "مركز النور" : "مركز الأمل", end_customer_id: end, total, paid_amount: paid, status });
const ends = [E(1, 1, "أحمد"), E(2, 1, "سعد"), E(3, 2, "خالد")];

describe("validateEndDraft", () => {
  it("يطلب الاسم", () => expect(validateEndDraft(EMPTY_END_DRAFT, []).name).toBeTruthy());
  it("يرفض الهاتف غير الصالح", () => expect(validateEndDraft({ ...EMPTY_END_DRAFT, name: "أحمد", phone: "ab" }, []).phone).toBeTruthy());
  it("يمنع التكرار بنفس الاسم والهاتف ويسمح عند اختلاف الهاتف أو التعديل الذاتي", () => {
    expect(validateEndDraft({ ...EMPTY_END_DRAFT, name: " أحمد " }, ends).name).toBeTruthy();
    expect(validateEndDraft({ ...EMPTY_END_DRAFT, name: "أحمد", phone: "0500000000" }, ends)).toEqual({});
    expect(validateEndDraft({ ...EMPTY_END_DRAFT, name: "أحمد" }, ends, 1)).toEqual({});
  });
  it("الحمولة منظّفة", () => expect(buildEndPayload({ name: "  أحمد   علي ", phone: " ", vehicle: "", notes: "x" })).toEqual({ name: "أحمد علي", phone: null, vehicle: null, notes: "x" }));
});
describe("التجميع", () => {
  const rows = [R(1, 1, 1, 100, 40), R(2, 1, 1, 50, 50), R(3, 1, 2, 30, 0), R(4, 1, null, 20, 0), R(5, 2, 3, 70, 10), R(6, 1, 1, 999, 0, "void")];
  it("حسب المركز: يستثني الملغاة ويفصل غير المرتبط", () => {
    const g = groupByCenter(rows, ends);
    expect(g.map((x) => x.partyId)).toEqual([1, 2]);
    const c1 = g[0];
    expect([c1.count, c1.total, c1.paid, c1.due]).toEqual([4, 200, 90, 110]);
    expect([c1.unassigned.count, c1.unassigned.total]).toEqual([1, 20]);
    expect(c1.customers.map((k) => [k.name, k.total])).toEqual([["أحمد", 150], ["سعد", 30]]);
  });
  it("حسب العميل مع اسم المركز", () => {
    const g = groupByEndCustomer(rows, ends, new Map([[1, "مركز النور"], [2, "مركز الأمل"]]));
    expect(g.map((x) => [x.name, x.centerName, x.total, x.due])).toEqual([["أحمد", "مركز النور", 150, 60], ["خالد", "مركز الأمل", 70, 60], ["سعد", "مركز النور", 30, 30]]);
  });
});
describe("بحث وتصدير", () => {
  it("بحث ذكي بالاسم/الهاتف/السيارة", () => {
    const e = { ...E(1, 1, "أحمد", "0501234567"), vehicle: "ايسوزو ديماكس" };
    expect(matchesEndCustomer("احمد", e)).toBe(true); expect(matchesEndCustomer("1234", e)).toBe(true); expect(matchesEndCustomer("ديماكس", e)).toBe(true); expect(matchesEndCustomer("زيد", e)).toBe(false);
  });
  it("CSV يهرّب الفواصل ويضيف BOM", () => { const c = toCsv(["a", "b"], [["x,y", 1]]); expect(c.startsWith("﻿")).toBe(true); expect(c).toContain('"x,y",1'); });
});
