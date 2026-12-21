import { describe, expect, it } from "vitest";
import { EMPTY_END_DRAFT, buildEndPayload, buildVehiclePayload, groupByCenter, groupByEndCustomer, groupByVehicle, matchesEndCustomer, toCsv, validateEndDraft, validateVehicles, vehicleLabel, vehiclesOf, type EndCustomer, type EndVehicle, type InvoiceRow } from "./endCustomerLogic";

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

const V = (id: number, end: number, plate: string | null, model: string | null = null, active = true): EndVehicle => ({ id, organization_id: 1, end_customer_id: end, plate, model, notes: null, is_active: active });
const D = (plate: string, model = "", id?: number) => ({ id, plate, model, notes: "", active: true });

describe("أسطول السيارات", () => {
  it("تسمية السيارة: لوحة · طراز", () => {
    expect(vehicleLabel({ plate: " أ ب ج  1234 ", model: "ايسوزو  ديماكس" })).toBe("أ ب ج 1234 · ايسوزو ديماكس");
    expect(vehicleLabel({ plate: null, model: "شاحنة" })).toBe("شاحنة");
  });
  it("التحقق: يطلب لوحة أو طراز ويمنع التكرار (بلا اعتبار المسافات والحالة)", () => {
    expect(validateVehicles([D("", "")])[0]).toBeTruthy();
    const r = validateVehicles([D("ABC 1234"), D("abc1234"), D("XYZ 9"), D("", "رافعة"), D("", "رافعة")]);
    expect(r.map((x) => !!x)).toEqual([false, true, false, false, true]);
    expect(validateVehicles([D("ABC 1234", "ديماكس"), D("ABC 1235", "ديماكس")]).every((x) => x === null)).toBe(true);
  });
  it("حدود الطول", () => {
    expect(validateVehicles([D("x".repeat(41))])[0]).toBeTruthy();
    expect(validateVehicles([D("1", "y".repeat(121))])[0]).toBeTruthy();
  });
  it("الحمولة منظّفة", () => expect(buildVehiclePayload({ plate: "  ABC   12 ", model: "", notes: " ", active: true })).toEqual({ plate: "ABC 12", model: null, notes: null }));
  it("vehiclesOf: النشطة أولًا ولعميل واحد فقط", () => {
    const all = [V(1, 1, "B", null, false), V(2, 1, "A"), V(3, 2, "C")];
    expect(vehiclesOf(all, 1).map((v) => v.id)).toEqual([2, 1]);
  });
  it("البحث الذكي يجد العميل بأي لوحة من أسطوله", () => {
    const e = E(1, 1, "شركة المقاولات");
    const all = [V(1, 1, "ABC 1234", "هايلكس"), V(2, 1, "XYZ 777", "شاحنة"), V(3, 9, "QQQ 1")];
    expect(matchesEndCustomer("xyz", e, all)).toBe(true); expect(matchesEndCustomer("هايلكس", e, all)).toBe(true);
    expect(matchesEndCustomer("QQQ", e, all)).toBe(false);
  });
  const rows = [
    { ...R(1, 1, 1, 100, 40), end_vehicle_id: 10 }, { ...R(2, 1, 1, 50, 50), end_vehicle_id: 10 }, { ...R(3, 1, 1, 30, 0), end_vehicle_id: 11 },
    { ...R(4, 1, 1, 20, 0), end_vehicle_id: null }, { ...R(5, 1, null, 5, 0), end_vehicle_id: null }, { ...R(6, 1, 1, 999, 0, "void"), end_vehicle_id: 10 },
  ];
  const veh = [V(10, 1, "ABC 1"), V(11, 1, "XYZ 2")];
  it("تقرير لكل سيارة: يجمع الفواتير ويفصل «بدون سيارة» ويستثني الملغاة وغير المرتبطة بعميل", () => {
    const g = groupByVehicle(rows, ends, veh, new Map([[1, "مركز النور"]]));
    expect(g.map((x) => [x.label, x.endName, x.count, x.total, x.paid, x.due])).toEqual([["ABC 1", "أحمد", 2, 150, 90, 60], ["XYZ 2", "أحمد", 1, 30, 0, 30], ["", "أحمد", 1, 20, 0, 20]]);
    expect(g[2].vehicleId).toBeNull();
  });
  it("تقرير العميل يعرض أسطوله النشط ويرجع للحقل القديم عند غياب السيارات", () => {
    const names = new Map([[1, "مركز النور"]]);
    const withFleet = groupByEndCustomer(rows, ends, names, [V(10, 1, "ABC 1"), V(11, 1, "XYZ 2"), V(12, 1, "OLD 3", null, false)]);
    expect(withFleet[0].vehicle).toBe("ABC 1، XYZ 2");
    const legacy = groupByEndCustomer(rows, [{ ...ends[0], vehicle: "قديمة" }], names, []);
    expect(legacy[0].vehicle).toBe("قديمة");
  });
});
