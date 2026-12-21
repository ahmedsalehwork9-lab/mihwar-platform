// تحويل صف فاتورة مبيعات في محور (gl_sales_invoices) إلى مدخل فاتورة ZATCA — يعمل على الخادم فقط، فلا يُقبل محتوى من العميل.
import { debitNumber, invoiceNumber, returnNumber } from "./doc-number.ts";
import { computeTotals, fmt, toHalala, type ZatcaInvoiceInput, type ZatcaParty } from "./build.ts";

export type InvoiceRow = {
  id: number; organization_id: number; branch_id: number | null; invoice_no: number; invoice_year: number; status: string;
  tax_rate: number | string; tax_inclusive: boolean; total: number | string; payment_type: string | null; payment_method: string | null;
  items: { qty: number; unit_price: number; line_total: number; description: string }[];
  issue_snapshot: {
    seller?: { name?: string | null; tax_number?: string | null; commercial_registration?: string | null } | null;
    buyer?: BuyerSnap | null;
  } | null;
};
/** المشتري كما يُحفظ في لقطة الإصدار (حقول العنوان المهيكل اختيارية في اللقطات القديمة). */
export type BuyerSnap = {
  party_id?: number | null; name?: string | null; tax_number?: string | null; street?: string | null; building?: string | null;
  district?: string | null; city?: string | null; postal_code?: string | null; address?: string | null;
};
/** صف العميل الحي (gl_parties): يكمل ما نقص من لقطة المشتري، ولا يستبدل ما فيها. */
export type PartyRow = { name: string | null; tax_number: string | null; street_name: string | null; building_number: string | null; district: string | null; city: string | null; postal_code: string | null };
export type ShopRow = { street_name: string | null; building_number: string | null; district: string | null; postal_code: string | null; city: string | null; commercial_registration: string | null; /** بادئة ترقيم الفرع (shops.print_prefs.invPrefix) */ invPrefix?: string | null };

/** هوية بائع بيئة التجربة: شهادة الـSDK التجريبية مربوطة بهذا الرقم الضريبي، ولا تقبل الهيئة غيره. لا تُستعمل في الإنتاج. */
export const SANDBOX_SELLER = { name: "شركة السرعة القصوى", vat: "399999999900003", crn: "1010010000", street: "Prince Sultan", building: "2322", district: "Al-Murabba", city: "Riyadh", postal: "23333" };

const r4 = (n: number) => Math.round(n * 10000) / 10000;

const clean = (v: unknown): string => String(v ?? "").trim();
const digits = (v: unknown): string => clean(v).replace(/[\s\-]/g, "");

/**
 * المشتري ونوع المستند: من لديه رقم ضريبي → فاتورة ضريبية (B2B) تحتاج عنوانه الوطني كاملًا، وإلا مبسّطة.
 * يكمل العنوان الناقص في اللقطة من صف العميل الحي (دون استبدال ما في اللقطة).
 */
export function buyerOf(b: BuyerSnap | null | undefined, party?: PartyRow | null): { kind: "simplified" | "standard"; buyer: ZatcaParty | null } {
  const vat = digits(b?.tax_number) || digits(party?.tax_number);
  const name = clean(b?.name) || clean(party?.name);
  if (!vat) return { kind: "simplified", buyer: name ? { name } : null };
  const pick = (a: unknown, fb: unknown) => clean(a) || clean(fb);
  return {
    kind: "standard",
    buyer: {
      name, vat, street: pick(b?.street, party?.street_name), building: digits(pick(b?.building, party?.building_number)),
      district: pick(b?.district, party?.district), city: pick(b?.city, party?.city), postal: digits(pick(b?.postal_code, party?.postal_code)),
    },
  };
}

export function paymentCode(type: string | null, method: string | null): string {
  const m = (method ?? type ?? "").toLowerCase();
  if (m === "cash") return "10";
  if (m === "card") return "48";
  if (m === "transfer" || m === "bank") return "30";
  return "1";
}

export function mapInvoice(inv: InvoiceRow, shop: ShopRow | null, env: "sandbox" | "simulation" | "production", party?: PartyRow | null): { input: Omit<ZatcaInvoiceInput, "icv" | "pih" | "uuid" | "issueDate" | "issueTime">; sourceTotal: string } {
  if (inv.status !== "posted") throw new Error("ZATCA_INVALID_INPUT: invoice is not posted");
  const rate = Number(inv.tax_rate);
  if (rate !== 15) throw new Error(`ZATCA_UNSUPPORTED: tax rate ${rate}% (only 15% implemented)`);
  const snap = inv.issue_snapshot;
  if (!snap?.seller) throw new Error("ZATCA_INVALID_INPUT: invoice has no issue snapshot");
  const who = buyerOf(snap.buyer, party);

  const d = inv.tax_inclusive ? 1 + rate / 100 : 1;
  const lines: { name: string; qty: number; unitPrice: number }[] = [];
  let allowance = 0;
  for (const it of inv.items ?? []) {
    const lt = Number(it.line_total), q = Number(it.qty);
    if (lt < 0) { allowance += -lt / d; continue; }
    if (!(lt > 0) || !(q > 0)) continue;
    lines.push({ name: String(it.description || "-"), qty: q, unitPrice: r4(lt / q / d) });
  }

  const seller = env === "sandbox" ? SANDBOX_SELLER : {
    name: String(snap.seller.name ?? ""), vat: String(snap.seller.tax_number ?? ""),
    crn: String(snap.seller.commercial_registration ?? shop?.commercial_registration ?? ""),
    street: shop?.street_name ?? "", building: shop?.building_number ?? "", district: shop?.district ?? "", city: (shop?.city ?? "").trim(), postal: shop?.postal_code ?? "",
  };
  const input = {
    number: invoiceNumber(inv.branch_id, inv.invoice_year, inv.invoice_no, shop?.invPrefix),
    kind: who.kind, seller, buyer: who.buyer,
    lines, documentAllowance: allowance > 0 ? { amount: Math.round(allowance * 100) / 100, reason: "خصم على الفاتورة" } : null,
    paymentMeansCode: paymentCode(inv.payment_type, inv.payment_method),
  };
  // مطابقة الإجمالي: لا نوقّع فاتورة يختلف إجماليها عما دفعه العميل.
  const calc = computeTotals(input as unknown as ZatcaInvoiceInput).totals.payable;
  const stored = toHalala(Number(inv.total));
  if (Math.abs(calc - stored) > 1) throw new Error(`ZATCA_RECONCILE: computed ${fmt(calc)} vs invoice total ${fmt(stored)}`);
  return { input, sourceTotal: fmt(stored) };
}

// ───────────── الإشعارات (مرتجع = إشعار دائن، إشعار مدين) ─────────────
export type NoteOriginal = { branch_id: number | null; invoice_no: number; invoice_year: number; tax_rate: number | string; tax_inclusive: boolean; /** رقمها في XML كما صدر (إن كانت مُصدَرة) */ issuedNumber?: string | null };
export type ReturnRow = {
  id: number; return_no: number; return_year: number; organization_id: number; branch_id: number | null; status: string; total: number | string;
  items: { qty: number; unit_price: number; line_total: number; description: string }[];
  refund_mode: string | null; notes: string | null; issue_snapshot: InvoiceRow["issue_snapshot"];
};
export type DebitRow = {
  id: number; debit_no: number; debit_year: number; organization_id: number; branch_id: number | null; status: string; total: number | string;
  items: { qty: number; unit_price: number; line_total: number; description: string }[];
  reason: string; mode: string | null; issue_snapshot: InvoiceRow["issue_snapshot"];
};
type NoteMapped = ReturnType<typeof mapInvoice>;

export const DEFAULT_CREDIT_REASON = "In case of goods or services refund | عند ترجيع السلع أو الخدمات";

function sellerOf(snap: NonNullable<InvoiceRow["issue_snapshot"]>, shop: ShopRow | null, env: "sandbox" | "simulation" | "production") {
  return env === "sandbox" ? SANDBOX_SELLER : {
    name: String(snap.seller?.name ?? ""), vat: String(snap.seller?.tax_number ?? ""),
    crn: String(snap.seller?.commercial_registration ?? shop?.commercial_registration ?? ""),
    street: shop?.street_name ?? "", building: shop?.building_number ?? "", district: shop?.district ?? "", city: (shop?.city ?? "").trim(), postal: shop?.postal_code ?? "",
  };
}

function mapNote(kind: "credit" | "debit", num: string, row: ReturnRow | DebitRow, orig: NoteOriginal, shop: ShopRow | null, env: "sandbox" | "simulation" | "production", pay: string, reason: string, party?: PartyRow | null): NoteMapped {
  if (row.status !== "posted") throw new Error("ZATCA_INVALID_INPUT: document is not posted");
  const rate = Number(orig.tax_rate);
  if (rate !== 15) throw new Error(`ZATCA_UNSUPPORTED: tax rate ${rate}% (only 15% implemented)`);
  const snap = row.issue_snapshot;
  if (!snap?.seller) throw new Error("ZATCA_INVALID_INPUT: document has no issue snapshot");
  const who = buyerOf(snap.buyer, party);
  // المرتجع يُنسخ من الفاتورة الأصلية بأسعارها (قد تكون شاملة)، وإشعار المدين أسعاره صافية دائمًا.
  const d = kind === "credit" && orig.tax_inclusive ? 1 + rate / 100 : 1;
  const lines: { name: string; qty: number; unitPrice: number }[] = [];
  let allowance = 0;
  for (const it of row.items ?? []) {
    const lt = Number(it.line_total), q = Number(it.qty);
    if (lt < 0) { allowance += -lt / d; continue; }
    if (!(lt > 0) || !(q > 0)) continue;
    lines.push({ name: String(it.description || "-"), qty: q, unitPrice: r4(lt / q / d) });
  }
  const input = {
    number: num,
    kind: who.kind, docKind: kind, billingRef: (orig.issuedNumber ?? "").trim() || invoiceNumber(orig.branch_id, orig.invoice_year, orig.invoice_no, shop?.invPrefix), reason,
    seller: sellerOf(snap, shop, env), buyer: who.buyer,
    lines, documentAllowance: allowance > 0 ? { amount: Math.round(allowance * 100) / 100, reason: "خصم على الفاتورة" } : null, paymentMeansCode: pay,
  };
  const calc = computeTotals(input as unknown as ZatcaInvoiceInput).totals.payable;
  const stored = toHalala(Number(row.total));
  if (Math.abs(calc - stored) > 1) throw new Error(`ZATCA_RECONCILE: computed ${fmt(calc)} vs document total ${fmt(stored)}`);
  return { input, sourceTotal: fmt(stored) };
}

/** مرتجع مبيعات (إشعار دائن). السبب: ملاحظة المرتجع، وإلا النص القياسي. */
export function mapReturn(ret: ReturnRow, orig: NoteOriginal, shop: ShopRow | null, env: "sandbox" | "simulation" | "production", party?: PartyRow | null): NoteMapped {
  const m = (ret.refund_mode ?? "").toLowerCase();
  return mapNote("credit", returnNumber(ret.branch_id, ret.return_year, ret.return_no, shop?.invPrefix), ret, orig, shop, env, paymentCode(m, m), (ret.notes ?? "").trim() || DEFAULT_CREDIT_REASON, party);
}

/** إشعار مدين مبيعات. */
export function mapDebit(dn: DebitRow, orig: NoteOriginal, shop: ShopRow | null, env: "sandbox" | "simulation" | "production", party?: PartyRow | null): NoteMapped {
  const m = (dn.mode ?? "").toLowerCase();
  return mapNote("debit", debitNumber(dn.branch_id, dn.debit_year, dn.debit_no, shop?.invPrefix), dn, orig, shop, env, paymentCode(m, m), dn.reason.trim(), party);
}
