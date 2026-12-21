// =============================================================
// src/pages/sales/endCustomers/endCustomerLogic.ts
// عملاء مراكز الصيانة: تحقق، بحث ذكي، وتجميع التقارير (دوال نقية).
// =============================================================
import { smartMatch } from "../../lib/smartSearch";

export type EndCustomer = {
  id: number; organization_id: number; party_id: number; name: string;
  phone: string | null; vehicle: string | null; notes: string | null; is_active: boolean;
};
/** سيارة تتبع عميل المركز (لعميل المركز أسطول: سيارة أو أكثر). */
export type EndVehicle = {
  id: number; organization_id: number; end_customer_id: number; plate: string | null; model: string | null; notes: string | null; is_active: boolean;
};
export type InvoiceRow = {
  id: number; invoice_no: number; invoice_year: number; date: string; party_id: number | null; customer_name: string | null;
  end_customer_id: number | null; end_vehicle_id?: number | null; total: number; paid_amount: number; status?: string | null;
};
export type EndCustomerDraft = { name: string; phone: string; vehicle: string; notes: string };
export const EMPTY_END_DRAFT: EndCustomerDraft = { name: "", phone: "", vehicle: "", notes: "" };

/** مسودة سيارة في نافذة العميل: id موجود = محفوظة سابقًا (تُعطَّل ولا تُحذف). */
export type VehicleDraft = { id?: number; plate: string; model: string; notes: string; active: boolean };
export const EMPTY_VEHICLE: VehicleDraft = { plate: "", model: "", notes: "", active: true };
const squash = (v: string | null | undefined): string => (v ?? "").trim().replace(/\s+/g, " ");
/** نص عرض السيارة: «لوحة · طراز». */
export const vehicleLabel = (v: { plate?: string | null; model?: string | null }): string => [squash(v.plate), squash(v.model)].filter(Boolean).join(" · ");
/** مفتاح التفرّد كما في قاعدة البيانات: اللوحة بلا مسافات، وإن لم توجد فالطراز. */
const vehicleKey = (v: { plate?: string | null; model?: string | null }): string => ((v.plate ?? "").trim() ? (v.plate ?? "") : (v.model ?? "")).replace(/\s+/g, "").toLowerCase();
export type VehicleRowError = { ar: string; en: string } | null;
/** يتحقق من قائمة سيارات العميل؛ يعيد خطأً لكل صف (أو null). */
export function validateVehicles(list: VehicleDraft[]): VehicleRowError[] {
  const seen = new Map<string, number>();
  return list.map((d, i) => {
    const plate = squash(d.plate), model = squash(d.model);
    if (!plate && !model) return { ar: "اكتب اللوحة أو الطراز", en: "Enter a plate or a model" };
    if (plate.length > 40) return { ar: "اللوحة أطول من 40 حرفًا", en: "Plate is longer than 40 characters" };
    if (model.length > 120) return { ar: "الطراز أطول من 120 حرفًا", en: "Model is longer than 120 characters" };
    if (squash(d.notes).length > 300) return { ar: "الملاحظات أطول من 300 حرف", en: "Notes are longer than 300 characters" };
    const k = vehicleKey({ plate, model });
    if (seen.has(k)) return { ar: `مكررة مع السيارة رقم ${(seen.get(k) ?? 0) + 1}`, en: `Duplicate of vehicle #${(seen.get(k) ?? 0) + 1}` };
    seen.set(k, i); return null;
  });
}
export const buildVehiclePayload = (d: VehicleDraft) => ({ plate: squash(d.plate) || null, model: squash(d.model) || null, notes: squash(d.notes) || null });
export const toVehicleDraft = (v: EndVehicle): VehicleDraft => ({ id: v.id, plate: v.plate ?? "", model: v.model ?? "", notes: v.notes ?? "", active: v.is_active });
/** سيارات عميل: النشطة أولًا. */
export const vehiclesOf = (all: EndVehicle[], endId: number): EndVehicle[] => all.filter((v) => v.end_customer_id === endId).sort((a, b) => Number(b.is_active) - Number(a.is_active) || vehicleLabel(a).localeCompare(vehicleLabel(b)));

const EXCLUDED = new Set(["void", "voided", "cancelled", "canceled", "reversed"]);
export const isCounted = (r: { status?: string | null }): boolean => !EXCLUDED.has(String(r.status ?? "").toLowerCase());
const n2 = (x: unknown): number => Math.round((Number(x) || 0) * 100) / 100;

export type EndFieldErrors = Partial<Record<"name" | "phone", { ar: string; en: string }>>;
export function validateEndDraft(d: EndCustomerDraft, existing: EndCustomer[], editId?: number): EndFieldErrors {
  const e: EndFieldErrors = {};
  const nm = d.name.trim().replace(/\s+/g, " ");
  if (nm.length < 2 || nm.length > 120) e.name = { ar: "الاسم مطلوب (حرفان فأكثر)", en: "Name is required (2+ characters)" };
  const ph = d.phone.trim();
  if (ph && !/^[0-9+\s-]{6,30}$/.test(ph)) e.phone = { ar: "رقم هاتف غير صالح", en: "Invalid phone number" };
  else if (!e.name && existing.some((x) => x.id !== editId && x.name.trim() === nm && (x.phone ?? "") === ph)) e.name = { ar: "عميل بنفس الاسم والهاتف موجود لهذا المركز", en: "A customer with this name and phone already exists for this center" };
  return e;
}
export const buildEndPayload = (d: EndCustomerDraft) => ({
  name: d.name.trim().replace(/\s+/g, " "), phone: d.phone.trim() || null, vehicle: d.vehicle.trim() || null, notes: d.notes.trim() || null,
});
export const matchesEndCustomer = (q: string, e: EndCustomer, vehicles: EndVehicle[] = []): boolean =>
  smartMatch(q, e.name, e.phone, e.vehicle, ...vehicles.filter((v) => v.end_customer_id === e.id).flatMap((v) => [v.plate, v.model]));

export type Money = { count: number; total: number; paid: number; due: number };
const zero = (): Money => ({ count: 0, total: 0, paid: 0, due: 0 });
const add = (m: Money, r: InvoiceRow) => { m.count += 1; m.total = n2(m.total + (Number(r.total) || 0)); m.paid = n2(m.paid + (Number(r.paid_amount) || 0)); m.due = n2(m.total - m.paid); };

export type CenterGroup = Money & { partyId: number; name: string; unassigned: Money; customers: (Money & { id: number | null; name: string })[] };
export function groupByCenter(rows: InvoiceRow[], ends: EndCustomer[]): CenterGroup[] {
  const endName = new Map(ends.map((e) => [e.id, e.name]));
  const centers = new Map<number, CenterGroup>();
  for (const r of rows) {
    if (!isCounted(r) || r.party_id == null) continue;
    let c = centers.get(r.party_id);
    if (!c) { c = { ...zero(), partyId: r.party_id, name: r.customer_name ?? `#${r.party_id}`, unassigned: zero(), customers: [] }; centers.set(r.party_id, c); }
    add(c, r);
    if (r.end_customer_id == null) { add(c.unassigned, r); continue; }
    let k = c.customers.find((x) => x.id === r.end_customer_id);
    if (!k) { k = { ...zero(), id: r.end_customer_id, name: endName.get(r.end_customer_id) ?? `#${r.end_customer_id}` }; c.customers.push(k); }
    add(k, r);
  }
  return [...centers.values()].sort((a, b) => b.total - a.total).map((c) => ({ ...c, customers: c.customers.sort((a, b) => b.total - a.total) }));
}

export type EndGroup = Money & { id: number; name: string; phone: string | null; vehicle: string | null; centerId: number; centerName: string };
export function groupByEndCustomer(rows: InvoiceRow[], ends: EndCustomer[], centerNames: Map<number, string>, vehicles: EndVehicle[] = []): EndGroup[] {
  const m = new Map<number, EndGroup>();
  const fleet = (e: EndCustomer): string | null => { const l = vehiclesOf(vehicles, e.id).filter((v) => v.is_active).map(vehicleLabel); return l.length ? l.join("، ") : e.vehicle; };
  for (const r of rows) {
    if (!isCounted(r) || r.end_customer_id == null) continue;
    const e = ends.find((x) => x.id === r.end_customer_id); if (!e) continue;
    let g = m.get(e.id);
    if (!g) { g = { ...zero(), id: e.id, name: e.name, phone: e.phone, vehicle: fleet(e), centerId: e.party_id, centerName: centerNames.get(e.party_id) ?? `#${e.party_id}` }; m.set(e.id, g); }
    add(g, r);
  }
  return [...m.values()].sort((a, b) => b.total - a.total);
}
export type VehicleGroup = Money & { key: string; vehicleId: number | null; label: string; endId: number; endName: string; centerId: number; centerName: string };
/** تقرير لكل سيارة: فواتير العميل المرتبطة بسيارة، وصف «بدون سيارة» لفواتير العميل غير المحددة السيارة. */
export function groupByVehicle(rows: InvoiceRow[], ends: EndCustomer[], vehicles: EndVehicle[], centerNames: Map<number, string>): VehicleGroup[] {
  const endById = new Map(ends.map((e) => [e.id, e])); const vById = new Map(vehicles.map((v) => [v.id, v]));
  const m = new Map<string, VehicleGroup>();
  for (const r of rows) {
    if (!isCounted(r) || r.end_customer_id == null) continue;
    const e = endById.get(r.end_customer_id); if (!e) continue;
    const v = r.end_vehicle_id != null ? vById.get(r.end_vehicle_id) : undefined;
    const key = `${e.id}:${v ? v.id : 0}`;
    let g = m.get(key);
    if (!g) { g = { ...zero(), key, vehicleId: v ? v.id : null, label: v ? vehicleLabel(v) : "", endId: e.id, endName: e.name, centerId: e.party_id, centerName: centerNames.get(e.party_id) ?? `#${e.party_id}` }; m.set(key, g); }
    add(g, r);
  }
  return [...m.values()].sort((a, b) => b.total - a.total);
}
export const matchesGroup = (q: string, ...f: unknown[]): boolean => smartMatch(q, ...f);

export function toCsv(head: string[], body: (string | number)[][]): string {
  const esc = (v: string | number) => { const s = String(v ?? ""); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return "﻿" + [head, ...body].map((r) => r.map(esc).join(",")).join("\r\n");
}
