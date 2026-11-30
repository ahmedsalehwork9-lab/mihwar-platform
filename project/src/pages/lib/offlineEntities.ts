// =============================================================
// src/pages/lib/offlineEntities.ts
// إنشاء عميل/مورد وصنف جديد بلا إنترنت:
//  • الإنشاء يُحفظ في الطابور ويُنفَّذ عبر create_party_idem / create_product_idem (مفتاح تكرار ثابت).
//  • الكيان المحلي يأخذ رقمًا سالبًا ويُضاف للنسخ المحلية ليُستعمل فورًا في فواتير بلا إنترنت.
//  • عند رفع الإنشاء يُحفظ الربط (رقم محلي → رقم حقيقي)، وتستعمله معالجات الفواتير لاستبدال الأرقام السالبة.
// الطابور FIFO فالإنشاء يُرفع دائمًا قبل الفواتير التي تستعمله.
// =============================================================
import { supabase } from "./supabase";
import { saveCache, loadCache, cacheKey } from "../../lib/offline/cache";
import { enqueue, registerOfflineHandler, isNetworkError, newOpId } from "../../lib/offline/queue";

export const PARTY_OP = "party_create";
export const PRODUCT_OP = "product_create";
export type EntityKind = "party" | "product";

export type PartyRpcPayload = {
  idempotency_key: string; branch_id: number | null; type: "customer" | "supplier"; name: string; account_id: number | null;
  credit_days: number; phone: string | null; address: string | null; tax_number: string | null; notes: string | null;
};
export type ProductRpcPayload = {
  idempotency_key: string; shop_id: number; product_code: string; product_name: string; brand: string | null; model: string | null; barcode: string | null;
  quantity: number; price: number; selling_price: number | null; margin_percent: number | null; category: string | null; warehouse_id: number | null;
};
export type EntityOp = { orgId: number; kind: EntityKind; localId: number; payload: PartyRpcPayload | ProductRpcPayload; label: string };

export const isLocalId = (id: number | null | undefined): boolean => typeof id === "number" && id < 0;
/** رقم محلي سالب فريد. */
export function newLocalId(): number { return -(Date.now() * 1000 + Math.floor(Math.random() * 1000)); }

const MAP_KEY = cacheKey("entity-id-map");
type IdMap = { party: Record<string, number>; product: Record<string, number> };
async function loadMap(): Promise<IdMap> { return (await loadCache<IdMap>(MAP_KEY))?.data ?? { party: {}, product: {} }; }
async function saveMapEntry(kind: EntityKind, local: number, real: number): Promise<void> {
  const m = await loadMap(); m[kind][String(local)] = real; await saveCache(MAP_KEY, m);
}

/** يعيد الرقم الحقيقي: الموجب كما هو، والسالب من جدول الربط (null إن لم يُرفع بعد). */
export async function resolveEntityId(kind: EntityKind, id: number | null | undefined): Promise<number | null> {
  if (id == null) return null;
  if (id > 0) return id;
  const v = (await loadMap())[kind][String(id)];
  return v ?? null;
}

/** يستبدل الأرقام المحلية (عميل/صنف) داخل حمولة فاتورة. يعيد null مع سبب إن تعذّر. */
export async function remapInvoiceIds<T extends object>(input: T): Promise<{ ok: true; payload: T } | { ok: false; error: string }> {
  type Loose = { party_id?: number | null; items?: { product_id?: number | null }[]; tenders?: { party_id?: number | null }[] };
  const p = input as Loose;
  const out: Loose = { ...p };
  const noParty = "العميل الجديد لم يُرفع بعد أو فشل رفعه — راجع عملية «إنشاء عميل» في القائمة";
  const noProduct = "الصنف الجديد لم يُرفع بعد أو فشل رفعه — راجع عملية «إنشاء صنف» في القائمة";
  if (isLocalId(p.party_id)) {
    const r = await resolveEntityId("party", p.party_id);
    if (r == null) return { ok: false, error: noParty };
    out.party_id = r;
  }
  if (p.items) {
    const items: NonNullable<Loose["items"]> = [];
    for (const it of p.items) {
      if (isLocalId(it.product_id)) {
        const r = await resolveEntityId("product", it.product_id);
        if (r == null) return { ok: false, error: noProduct };
        items.push({ ...it, product_id: r });
      } else items.push(it);
    }
    out.items = items;
  }
  if (p.tenders) {
    const tenders: NonNullable<Loose["tenders"]> = [];
    for (const t of p.tenders) {
      if (isLocalId(t.party_id)) {
        const r = await resolveEntityId("party", t.party_id);
        if (r == null) return { ok: false, error: noParty };
        tenders.push({ ...t, party_id: r });
      } else tenders.push(t);
    }
    out.tenders = tenders;
  }
  return { ok: true, payload: out as unknown as T };
}

export async function queueNewParty(orgId: number, payload: PartyRpcPayload): Promise<number> {
  const localId = newLocalId();
  const label = `إنشاء ${payload.type === "supplier" ? "مورد" : "عميل"}: ${payload.name}`;
  await enqueue<EntityOp>(PARTY_OP, { orgId, kind: "party", localId, payload, label }, label, { id: payload.idempotency_key });
  return localId;
}
export async function queueNewProduct(orgId: number, payload: ProductRpcPayload): Promise<number> {
  const localId = newLocalId();
  const label = `إنشاء صنف: ${payload.product_code} — ${payload.product_name}`;
  await enqueue<EntityOp>(PRODUCT_OP, { orgId, kind: "product", localId, payload, label }, label, { id: payload.idempotency_key });
  return localId;
}

export type EntityRpcResult = { ok: true; id: number; duplicate: boolean } | { ok: false; error: string; missing: boolean };
async function callRpc(fn: string, orgId: number, payload: unknown): Promise<EntityRpcResult> {
  const { data, error } = await supabase.rpc(fn, { p_org: orgId, p: payload });
  if (error) return { ok: false, error: error.message, missing: error.code === "PGRST202" || /could not find the function|schema cache/i.test(error.message || "") };
  const r = data as { ok?: boolean; id?: number; duplicate?: boolean } | null;
  if (!r?.ok || r.id == null) return { ok: false, error: "empty response", missing: false };
  return { ok: true, id: Number(r.id), duplicate: Boolean(r.duplicate) };
}
export const createPartyRpc = (orgId: number, p: PartyRpcPayload) => callRpc("create_party_idem", orgId, p);
export const createProductRpc = (orgId: number, p: ProductRpcPayload) => callRpc("create_product_idem", orgId, p);

/** يضيف عنصرًا لقائمة داخل نسخة محلية موجودة (مثل pps في نسخة نقطة البيع/الفاتورة). */
export async function appendToCachedList<T extends { id: number }>(key: string, field: string, item: T): Promise<void> {
  const c = await loadCache<Record<string, unknown>>(key);
  if (!c) return;
  const list = (Array.isArray(c.data[field]) ? (c.data[field] as T[]) : []).filter((x) => x.id !== item.id);
  await saveCache(key, { ...c.data, [field]: [...list, item] });
}
/** يضيف عنصرًا لنسخة قائمة (مصفوفة) مباشرة، مثل نسخة أصناف الفرع. */
export async function appendToCachedArray<T extends { id: number }>(key: string, item: T): Promise<void> {
  const c = await loadCache<T[]>(key);
  if (!c) return;
  await saveCache(key, [...c.data.filter((x) => x.id !== item.id), item]);
}

let registered = false;
export function registerEntityOfflineHandlers(): void {
  if (registered) return;
  registered = true;
  for (const [type, fn] of [[PARTY_OP, createPartyRpc], [PRODUCT_OP, createProductRpc]] as const) {
    registerOfflineHandler<EntityOp>(type, async (op) => {
      const r = await fn(op.payload.orgId, op.payload.payload as never);
      if (r.ok) { await saveMapEntry(op.payload.kind, op.payload.localId, r.id); return r.duplicate ? { ok: true, warnings: ["رُفع سابقًا — لم يتكرر"] } : { ok: true }; }
      if (isNetworkError(r.error)) return { ok: false, error: r.error, retry: true };
      if (r.missing) return { ok: false, error: "دالة الإنشاء غير مُركَّبة في قاعدة البيانات بعد.", retry: false };
      return { ok: false, error: `${op.payload.label}: ${r.error}`, retry: false };
    });
  }
}
export { newOpId };
