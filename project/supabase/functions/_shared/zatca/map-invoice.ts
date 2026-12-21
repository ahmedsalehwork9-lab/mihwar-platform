// تحويل صف فاتورة مبيعات في محور (gl_sales_invoices) إلى مدخل فاتورة ZATCA — يعمل على الخادم فقط، فلا يُقبل محتوى من العميل.
import { computeTotals, fmt, toHalala, type ZatcaInvoiceInput } from "./build.ts";

export type InvoiceRow = {
  id: number; organization_id: number; branch_id: number | null; invoice_no: number; invoice_year: number; status: string;
  tax_rate: number | string; tax_inclusive: boolean; total: number | string; payment_type: string | null; payment_method: string | null;
  items: { qty: number; unit_price: number; line_total: number; description: string }[];
  issue_snapshot: {
    seller?: { name?: string | null; tax_number?: string | null; commercial_registration?: string | null } | null;
    buyer?: { name?: string | null; tax_number?: string | null } | null;
  } | null;
};
export type ShopRow = { street_name: string | null; building_number: string | null; district: string | null; postal_code: string | null; city: string | null; commercial_registration: string | null };

/** هوية بائع بيئة التجربة: شهادة الـSDK التجريبية مربوطة بهذا الرقم الضريبي، ولا تقبل الهيئة غيره. لا تُستعمل في الإنتاج. */
export const SANDBOX_SELLER = { name: "شركة السرعة القصوى", vat: "399999999900003", crn: "1010010000", street: "Prince Sultan", building: "2322", district: "Al-Murabba", city: "Riyadh", postal: "23333" };

const r4 = (n: number) => Math.round(n * 10000) / 10000;

export function paymentCode(type: string | null, method: string | null): string {
  const m = (method ?? type ?? "").toLowerCase();
  if (m === "cash") return "10";
  if (m === "card") return "48";
  if (m === "transfer" || m === "bank") return "30";
  return "1";
}

export function mapInvoice(inv: InvoiceRow, shop: ShopRow | null, env: "sandbox" | "simulation" | "production"): { input: Omit<ZatcaInvoiceInput, "icv" | "pih" | "uuid" | "issueDate" | "issueTime">; sourceTotal: string } {
  if (inv.status !== "posted") throw new Error("ZATCA_INVALID_INPUT: invoice is not posted");
  const rate = Number(inv.tax_rate);
  if (rate !== 15) throw new Error(`ZATCA_UNSUPPORTED: tax rate ${rate}% (only 15% implemented)`);
  const snap = inv.issue_snapshot;
  if (!snap?.seller) throw new Error("ZATCA_INVALID_INPUT: invoice has no issue snapshot");
  if ((snap.buyer?.tax_number ?? "").trim()) throw new Error("ZATCA_UNSUPPORTED: buyer has a VAT number — standard (B2B) invoice needs clearance, not built yet");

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
    number: `${inv.branch_id ?? 0}-${inv.invoice_year}-${inv.invoice_no}`,
    kind: "simplified" as const, seller, buyer: snap.buyer?.name ? { name: snap.buyer.name } : null,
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
export type NoteOriginal = { branch_id: number | null; invoice_no: number; invoice_year: number; tax_rate: number | string; tax_inclusive: boolean };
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

function mapNote(kind: "credit" | "debit", num: string, row: ReturnRow | DebitRow, orig: NoteOriginal, shop: ShopRow | null, env: "sandbox" | "simulation" | "production", pay: string, reason: string): NoteMapped {
  if (row.status !== "posted") throw new Error("ZATCA_INVALID_INPUT: document is not posted");
  const rate = Number(orig.tax_rate);
  if (rate !== 15) throw new Error(`ZATCA_UNSUPPORTED: tax rate ${rate}% (only 15% implemented)`);
  const snap = row.issue_snapshot;
  if (!snap?.seller) throw new Error("ZATCA_INVALID_INPUT: document has no issue snapshot");
  if ((snap.buyer?.tax_number ?? "").trim()) throw new Error("ZATCA_UNSUPPORTED: buyer has a VAT number — standard (B2B) documents need clearance, not built yet");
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
    kind: "simplified" as const, docKind: kind, billingRef: `${orig.branch_id ?? 0}-${orig.invoice_year}-${orig.invoice_no}`, reason,
    seller: sellerOf(snap, shop, env), buyer: snap.buyer?.name ? { name: snap.buyer.name } : null,
    lines, documentAllowance: allowance > 0 ? { amount: Math.round(allowance * 100) / 100, reason: "خصم على الفاتورة" } : null, paymentMeansCode: pay,
  };
  const calc = computeTotals(input as unknown as ZatcaInvoiceInput).totals.payable;
  const stored = toHalala(Number(row.total));
  if (Math.abs(calc - stored) > 1) throw new Error(`ZATCA_RECONCILE: computed ${fmt(calc)} vs document total ${fmt(stored)}`);
  return { input, sourceTotal: fmt(stored) };
}

/** مرتجع مبيعات (إشعار دائن). السبب: ملاحظة المرتجع، وإلا النص القياسي. */
export function mapReturn(ret: ReturnRow, orig: NoteOriginal, shop: ShopRow | null, env: "sandbox" | "simulation" | "production"): NoteMapped {
  const m = (ret.refund_mode ?? "").toLowerCase();
  return mapNote("credit", `${ret.branch_id ?? 0}-R-${ret.return_year}-${ret.return_no}`, ret, orig, shop, env, paymentCode(m, m), (ret.notes ?? "").trim() || DEFAULT_CREDIT_REASON);
}

/** إشعار مدين مبيعات. */
export function mapDebit(dn: DebitRow, orig: NoteOriginal, shop: ShopRow | null, env: "sandbox" | "simulation" | "production"): NoteMapped {
  const m = (dn.mode ?? "").toLowerCase();
  return mapNote("debit", `${dn.branch_id ?? 0}-D-${dn.debit_year}-${dn.debit_no}`, dn, orig, shop, env, paymentCode(m, m), dn.reason.trim());
}
