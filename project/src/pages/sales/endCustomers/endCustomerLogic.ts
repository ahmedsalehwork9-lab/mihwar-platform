// =============================================================
// src/pages/sales/endCustomers/endCustomerLogic.ts
// عملاء مراكز الصيانة: تحقق، بحث ذكي، وتجميع التقارير (دوال نقية).
// =============================================================
import { smartMatch } from "../../lib/smartSearch";

export type EndCustomer = {
  id: number; organization_id: number; party_id: number; name: string;
  phone: string | null; vehicle: string | null; notes: string | null; is_active: boolean;
};
export type InvoiceRow = {
  id: number; invoice_no: number; invoice_year: number; date: string; party_id: number | null; customer_name: string | null;
  end_customer_id: number | null; total: number; paid_amount: number; status?: string | null;
};
export type EndCustomerDraft = { name: string; phone: string; vehicle: string; notes: string };
export const EMPTY_END_DRAFT: EndCustomerDraft = { name: "", phone: "", vehicle: "", notes: "" };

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
export const matchesEndCustomer = (q: string, e: EndCustomer): boolean => smartMatch(q, e.name, e.phone, e.vehicle);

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
export function groupByEndCustomer(rows: InvoiceRow[], ends: EndCustomer[], centerNames: Map<number, string>): EndGroup[] {
  const m = new Map<number, EndGroup>();
  for (const r of rows) {
    if (!isCounted(r) || r.end_customer_id == null) continue;
    const e = ends.find((x) => x.id === r.end_customer_id); if (!e) continue;
    let g = m.get(e.id);
    if (!g) { g = { ...zero(), id: e.id, name: e.name, phone: e.phone, vehicle: e.vehicle, centerId: e.party_id, centerName: centerNames.get(e.party_id) ?? `#${e.party_id}` }; m.set(e.id, g); }
    add(g, r);
  }
  return [...m.values()].sort((a, b) => b.total - a.total);
}
export const matchesGroup = (q: string, ...f: unknown[]): boolean => smartMatch(q, ...f);

export function toCsv(head: string[], body: (string | number)[][]): string {
  const esc = (v: string | number) => { const s = String(v ?? ""); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return "﻿" + [head, ...body].map((r) => r.map(esc).join(",")).join("\r\n");
}
