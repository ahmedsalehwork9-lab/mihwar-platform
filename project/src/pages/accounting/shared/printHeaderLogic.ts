// printHeaderLogic.ts — ترويسة الطباعة على مستوى المنشأة (منطق صرف بلا React ولا supabase).
// «كل الفروع»: اسم المنشأة + عنوان المقر الرئيسي. فرع محدد: اسمه وعنوانه هو. لا يُستعمل عنوان فرع المستخدم المسجّل.
export type HdrShop = {
  id: number; shop_name?: string | null; logo_url?: string | null; commercial_registration?: string | null; phone?: string | null; email?: string | null;
  address?: string | null; street_name?: string | null; building_number?: string | null; district?: string | null; city?: string | null; postal_code?: string | null;
  is_active?: boolean | null; shop_type?: string | null;
};
export type HeaderBranch = { name: string; address: string | null; phone: string | null };
export type HeaderInfo = {
  shop_name: string; logo_url: string | null; commercial_registration: string | null; phone: string | null; email: string | null; address: string | null; tax_number: string | null;
  legal_name: string | null; branches: Record<number, HeaderBranch>;
};

const has = (v: unknown): boolean => (v ?? "").toString().trim() !== "";

/** عنوان الفرع نصًّا: الحقل الحر أولًا ثم العنوان الوطني المجمّع. */
export function addressOf(s: Pick<HdrShop, "address" | "street_name" | "building_number" | "district" | "city"> | null | undefined): string | null {
  if (!s) return null;
  if (has(s.address)) return String(s.address).trim();
  const nat = [s.street_name, s.building_number, s.district, s.city].filter(has).map((x) => String(x).trim()).join("، ");
  return nat || null;
}

/** اكتمال العنوان: يرجّح الفرع صاحب العنوان الوطني الكامل (رمز بريدي ورقم مبنى). */
export function completeness(s: HdrShop): number {
  return (has(s.postal_code) ? 2 : 0) + (has(s.building_number) ? 2 : 0) + (has(s.street_name) ? 1 : 0) + (has(s.address) ? 1 : 0) + (has(s.district) ? 1 : 0) + (has(s.city) ? 1 : 0);
}

/** المقر الرئيسي: المحدَّد صراحةً، وإلا أكمل فرع نشط عنوانًا (غير مستودع)، وإلا null. */
export function pickHq(shops: HdrShop[], hqId: number | null | undefined): HdrShop | null {
  if (hqId != null) { const f = shops.find((s) => s.id === hqId); if (f) return f; }
  const cand = shops.filter((s) => s.is_active !== false && s.shop_type !== "warehouse" && addressOf(s));
  if (!cand.length) return null;
  return cand.slice().sort((a, b) => completeness(b) - completeness(a) || a.id - b.id)[0];
}

export function buildHeader(org: { name?: string | null; legal_name?: string | null; tax_number?: string | null }, shops: HdrShop[], hqId: number | null | undefined): HeaderInfo {
  const hq = pickHq(shops, hqId);
  const logo = hq?.logo_url ?? shops.find((s) => has(s.logo_url))?.logo_url ?? null;
  const cr = hq?.commercial_registration ?? shops.find((s) => has(s.commercial_registration))?.commercial_registration ?? null;
  const branches: Record<number, HeaderBranch> = {};
  for (const s of shops) branches[s.id] = { name: s.shop_name ?? `#${s.id}`, address: addressOf(s), phone: has(s.phone) ? String(s.phone) : null };
  return {
    shop_name: org.name || org.legal_name || hq?.shop_name || "", legal_name: org.legal_name ?? null, tax_number: org.tax_number ?? null, logo_url: logo, commercial_registration: cr,
    phone: hq?.phone ?? null, email: hq?.email ?? null, address: addressOf(hq), branches,
  };
}

/** ترويسة لفرع محدد: اسمه وعنوانه وهاتفه (لا عنوان المقر ولا عنوان المستخدم). بلا فرع: كما هي. */
export function forBranch<T extends object>(header: T | null | undefined, branchId: number | string | null | undefined): T & Partial<HeaderInfo> {
  const base = (header ?? {}) as T & Partial<HeaderInfo>;
  if (branchId == null || branchId === "") return base;
  const b = base.branches?.[Number(branchId)];
  if (!b) return base;
  return { ...base, shop_name: b.name, address: b.address, phone: b.phone };
}
