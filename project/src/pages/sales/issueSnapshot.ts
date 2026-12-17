// =============================================================
// issueSnapshot.ts — لقطة الإصدار: بيانات البائع والمشتري كما كانت وقت إصدار المستند (تُبنى في الخادم عند الإدراج).
// إعادة الطباعة تستعملها فتخرج نفس المستند حتى لو تغيّر لاحقًا اسم المنشأة أو رقمها الضريبي أو بيانات العميل.
// المستندات القديمة (قبل القفل) بلا لقطة: تُطبع من البيانات الحالية كما كانت.
// =============================================================
import type { PrintOrg } from "./salesInvoiceApi";

export type IssueSnapshot = {
  v?: number;
  seller?: { name?: string | null; tax_number?: string | null; country?: string | null; commercial_registration?: string | null; phone?: string | null; email?: string | null; address?: string | null; branch_name?: string | null } | null;
  buyer?: { party_id?: number | null; name?: string | null; tax_number?: string | null; address?: string | null; city?: string | null; district?: string | null; street?: string | null; building?: string | null; postal_code?: string | null } | null;
};

export const hasSnapshot = (s: IssueSnapshot | null | undefined): s is IssueSnapshot => !!s && typeof s === "object" && !!s.seller;

/** بيانات البائع للطباعة: من اللقطة إن وُجدت (الشعار فقط من الحالي لأنه ليس بيانًا قانونيًا)، وإلا الحالية. */
export function orgForPrint(live: PrintOrg, snap: IssueSnapshot | null | undefined): PrintOrg {
  if (!hasSnapshot(snap)) return live;
  const s = snap.seller ?? {};
  return { ...live, name: s.name ?? live.name, tax_number: s.tax_number ?? null, country: s.country ?? live.country ?? null, commercial_registration: s.commercial_registration ?? null, phone: s.phone ?? null, email: s.email ?? null, address: s.address ?? null };
}

/** رقم المشتري الضريبي وعنوانه كما صدرا. بوجود لقطة تُهمَل القيم الحالية (حتى لا يتغيّر نوع الفاتورة بأثر رجعي). */
export function buyerForPrint(snap: IssueSnapshot | null | undefined, live: { tax?: string | null; address?: string | null }): { tax: string | null; address: string | null } {
  if (!hasSnapshot(snap)) return { tax: live.tax ?? null, address: live.address ?? null };
  const b = snap.buyer ?? {}; const addr = [b.address, b.city].filter(Boolean).join("، ");
  return { tax: b.tax_number ?? null, address: addr || null };
}
