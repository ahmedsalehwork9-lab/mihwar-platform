// =============================================================
// src/pages/print/quotationForm.ts
// نموذج عرض السعر (على تصميم نموذج المنشأة): ترويسة الهوية + عنوان العرض + بيانات المستند والعميل
// + جدول (كود/صنف/وحدة/كمية/سعر/مبلغ/ضريبة/إجمالي) + ملخص + حسابات البنوك + البائع وموافقة العميل.
// عرض فقط: لا يمس أي منطق محاسبي. كل نص مُهرَّب.
// =============================================================
import type { PrintOrg } from "../sales/salesInvoiceApi";
import { loadPrintPrefs, browserStore, makeT, resolveDocLang, type PrintPrefs } from "../branchSettings/printPrefs";
import { esc, money, safeUrl } from "./brandPrint";
import { documentHTML } from "./printCore";
import { ibanPretty } from "../lib/orgBanksLogic";
import type { OrgBank } from "../lib/orgBanksLogic";

export type QFormItem = { code?: string | null; description: string; unit?: string | null; qty: number; unit_price: number; line_total: number };
export type QFormData = {
  number: string; date: string; validUntil?: string | null; typeLabel?: string; refNo?: string | null; branchLabel?: string | null; deliveryTime?: string | null;
  customer: { name: string; taxNo?: string | null; phone?: string | null; address?: string | null; rep?: string | null };
  items: QFormItem[]; subtotal: number; discount: number; taxRate: number; tax: number; total: number; taxInclusive?: boolean;
  banks: OrgBank[]; salesman?: { name?: string | null; phone?: string | null } | null; notes?: string | null; currency?: string; branchId?: number | null; draft?: boolean;
};

export type QFormLine = { code: string; description: string; unit: string; qty: number; price: number; amount: number; vat: number; total: number };

/**
 * تفصيل كل سطر: السعر والمبلغ قبل الضريبة ثم الضريبة والإجمالي.
 * الخصم موزّع بنسبة قيمة السطر، والفرق التقريبي يُحمَّل على آخر سطر ليطابق مجموع الأسطر إجمالي العرض بالهللة.
 */
export function lineBreakdown(items: QFormItem[], taxRate: number, inclusive: boolean, discount: number, grandTotal: number): QFormLine[] {
  const r = (Number(taxRate) || 0) / 100;
  const net = (v: number): number => (inclusive ? v / (1 + r) : v);
  const grossExcl = items.reduce((s, i) => s + net(Number(i.line_total) || 0), 0);
  const discExcl = Math.min(Math.max(inclusive ? (Number(discount) || 0) / (1 + r) : Number(discount) || 0, 0), grossExcl);
  const k = grossExcl > 0 ? (grossExcl - discExcl) / grossExcl : 1;
  const out: QFormLine[] = items.map((i) => {
    const qty = Number(i.qty) || 0;
    const amount = Math.round(net(Number(i.line_total) || 0) * k * 100) / 100;
    const vat = Math.round(amount * r * 100) / 100;
    return { code: i.code ?? "", description: i.description, unit: i.unit ?? "", qty, price: qty > 0 ? Math.round((amount / qty) * 100) / 100 : 0, amount, vat, total: Math.round((amount + vat) * 100) / 100 };
  });
  if (out.length) { const sum = Math.round(out.reduce((s, l) => s + l.total, 0) * 100) / 100; const diff = Math.round((grandTotal - sum) * 100) / 100; if (diff !== 0 && Math.abs(diff) < 0.5) { const l = out[out.length - 1]; l.total = Math.round((l.total + diff) * 100) / 100; l.vat = Math.round((l.vat + diff) * 100) / 100; } }
  return out;
}

const CSS = `
.qf-title{border:2px solid #000;display:inline-block;padding:4px 36px;font-size:15pt;font-weight:800;margin:6px 0 10px}
.qf-grid{width:100%;border:1px solid #000;margin-bottom:8px}.qf-grid td{border:0;padding:2px 8px;font-size:10.5pt;vertical-align:top}
.qf-grid .k{color:#000;font-weight:600;white-space:nowrap}.qf-grid .v{font-weight:800}
.qf-cust{width:100%;margin-bottom:8px}.qf-cust td{border:0;padding:1px 6px;font-size:10.5pt;vertical-align:top}.qf-cust .k{font-weight:700;white-space:nowrap;width:1%}
.qf-items{width:100%}.qf-items th{font-size:9.5pt}.qf-items td{font-size:10pt}
.qf-sum{border-collapse:collapse;width:auto;min-width:300px}.qf-sum td{border:1px solid #000;padding:2px 8px;font-size:10.5pt}.qf-sum .g td{font-weight:800}
.qf-banks{display:flex;gap:24px;margin-top:10px;font-size:10pt}.qf-bank{flex:1;min-width:0}.qf-bank div{margin:1px 0}
.qf-sign{display:flex;justify-content:space-between;margin-top:34px;border-top:1px solid #000;padding-top:6px;font-size:10.5pt}
`;

export function buildQuotationFormHTML(d: QFormData, org: PrintOrg, ui: "ar" | "en", ppIn?: PrintPrefs): string {
  const pp = ppIn ?? loadPrintPrefs(browserStore(), d.branchId ?? null);
  const { ar, lang } = resolveDocLang(pp, ui); const T = makeT(pp, ui);
  const cur = d.currency ?? "";
  const logo = pp.showLogo ? safeUrl(org.logo_url) : null;
  const ln = (label: string, v: string | null | undefined): string => (v ? `<div style="font-size:10.5pt">${esc(label)}: <b dir="ltr">${esc(v)}</b></div>` : "");
  const header = `<div style="display:flex;justify-content:space-between;align-items:center;gap:16px;margin-bottom:6px" data-print-header>
    <div>${logo ? `<img src="${esc(logo)}" alt="" style="height:70px;max-width:190px;object-fit:contain">` : ""}</div>
    <div style="text-align:${ar ? "left" : "right"}"><div style="font-size:15pt;font-weight:800">${esc(org.name ?? "")}</div>
      ${ln(T("C.R.", "السجل التجاري"), org.commercial_registration)}${ln(T("VAT No", "الرقم الضريبي"), org.tax_number)}${ln(T("Contact", "رقم التواصل"), org.phone)}${ln(T("Email", "البريد الإلكتروني"), org.email)}
      ${org.address ? `<div style="font-size:10.5pt">${esc(org.address)}</div>` : ""}</div></div>`;
  const kv = (k: string, v: string | null | undefined): string => `<td class="k">${esc(k)}</td><td class="v" dir="auto">${esc(v || "—")}</td>`;
  const info = `<table class="qf-grid"><tbody>
    <tr>${kv(T("Quotation No", "رقم العرض"), d.number)}${kv(T("Date", "التاريخ"), d.date)}${kv(T("Branch", "الفرع"), d.branchLabel)}</tr>
    <tr>${kv(T("Type", "نوع المستند"), d.typeLabel ?? T("Sales quotation", "عرض بيع"))}${kv(T("Valid until", "صالح حتى"), d.validUntil)}${kv(T("Delivery time", "مدة التسليم"), d.deliveryTime)}</tr>
    <tr>${kv(T("Ref No", "المرجع"), d.refNo)}<td></td><td></td><td></td><td></td></tr></tbody></table>`;
  const c = d.customer;
  const cust = `<table class="qf-cust"><tbody>
    <tr><td class="k">${esc(T("Customer", "اسم العميل"))}</td><td><b>${esc(c.name || "—")}</b></td></tr>
    <tr><td class="k">${esc(T("Customer VAT No", "الرقم الضريبي للعميل"))}</td><td dir="ltr" style="text-align:${ar ? "right" : "left"}"><b>${esc(c.taxNo || "—")}</b></td></tr>
    <tr><td class="k">${esc(T("Mobile", "جوال العميل"))}</td><td dir="ltr" style="text-align:${ar ? "right" : "left"}">${esc(c.phone || "")}</td></tr>
    <tr><td class="k">${esc(T("Address", "عنوان العميل"))}</td><td>${esc(c.address || "")}</td></tr>
    <tr><td class="k">${esc(T("Customer rep.", "ممثل العميل"))}</td><td>${esc(c.rep || "")}</td></tr></tbody></table>`;
  const lines = lineBreakdown(d.items, d.taxRate, !!d.taxInclusive, d.discount, d.total);
  const num = (v: number): string => `<td class="num">${money(v)}</td>`;
  const rows = lines.map((l, i) => `<tr><td class="num">${i + 1}</td><td dir="ltr" style="text-align:center;white-space:nowrap;font-size:9pt">${esc(l.code)}</td><td style="text-align:start">${esc(l.description)}</td><td style="text-align:center">${esc(l.unit)}</td><td class="num">${esc(String(l.qty))}</td>${num(l.price)}${num(l.amount)}${num(l.vat)}${num(l.total)}</tr>`).join("");
  const th = [["#", "#"], ["Code", "الكود"], ["Item", "الصنف"], ["Unit", "الوحدة"], ["Qty", "الكمية"], ["Sales Price", "سعر البيع"], ["Amount", "المبلغ"], ["VAT", "الضريبة"], ["Total Amount", "الإجمالي"]]
    .map(([en, a]) => `<th>${esc(T(en, a))}</th>`).join("");
  const fillRows = Array.from({ length: Math.max(0, 8 - lines.length) }, () => `<tr>${"<td>&nbsp;</td>".repeat(9)}</tr>`).join("");
  const gross = Math.round((d.subtotal + (d.taxInclusive ? (Number(d.discount) || 0) / (1 + (Number(d.taxRate) || 0) / 100) : Number(d.discount) || 0)) * 100) / 100;
  const discExcl = Math.round((gross - d.subtotal) * 100) / 100;
  const sum = `<table class="qf-sum no-split"><tbody>
    <tr><td>${esc(T("Total", "الإجمالي"))}</td><td class="num">${money(gross)}</td></tr>
    <tr><td>${esc(T("Discount", "الخصم"))}</td><td class="num">${money(discExcl)}</td></tr>
    <tr><td>${esc(T("Net", "الصافي"))}</td><td class="num">${money(d.subtotal)}</td></tr>
    <tr><td>${esc(T("VAT", "الضريبة"))} ${esc(String(d.taxRate))}%</td><td class="num">${money(d.tax)}</td></tr>
    <tr class="g"><td>${esc(T("Net with VAT", "الصافي مع الضريبة"))}</td><td class="num">${money(d.total)}${cur ? ` ${esc(cur)}` : ""}</td></tr></tbody></table>`;
  const banks = d.banks.filter((b) => b.is_active && b.show_on_docs).slice(0, 4);
  const bankHtml = banks.length ? `<div class="qf-banks no-split">${banks.map((b) => `<div class="qf-bank"><div><b>${esc(ar || !b.bank_name_en ? b.bank_name : b.bank_name_en)}</b></div>
    ${b.account_holder ? `<div>${esc(b.account_holder)}</div>` : ""}${b.account_number ? `<div>${esc(T("Account No", "رقم الحساب"))}: <b dir="ltr">${esc(b.account_number)}</b></div>` : ""}${b.iban ? `<div>${esc(T("IBAN", "رقم الآيبان"))}: <b dir="ltr">${esc(ibanPretty(b.iban))}</b></div>` : ""}</div>`).join("")}</div>` : "";
  const sm = d.salesman?.name ? `${esc(d.salesman.name)}${d.salesman.phone ? ` <span dir="ltr">· ${esc(d.salesman.phone)}</span>` : ""}` : "";
  const sign = `<div class="qf-sign no-split"><div style="min-width:42%">${esc(T("Sales Man", "البائع"))}${sm ? `<div style="margin-top:14px;font-weight:700">${sm}</div>` : ""}</div><div style="min-width:42%;text-align:${ar ? "left" : "right"}">${esc(T("Customer Approval", "موافقة العميل"))}</div></div>`;
  const main = `<style>${CSS}</style><div class="qf-title">${esc(T("Sales Quotation", "عرض سعر مبيعات"))}${d.draft ? ` — ${esc(T("Draft", "مسودة"))}` : ""}</div>${info}${cust}
    <table class="qf-items"><thead><tr>${th}</tr></thead><tbody>${rows}${fillRows}</tbody></table>
    <div style="display:flex;justify-content:${ar ? "flex-start" : "flex-end"};margin-top:6px">${sum}</div>
    ${d.notes ? `<p style="font-size:10.5pt"><b>${esc(T("Notes", "ملاحظات"))}:</b> ${esc(d.notes)}</p>` : ""}${bankHtml}${sign}`;
  return documentHTML({ title: `${T("Quotation", "عرض سعر")} ${d.number}`, lang, ar, pp, header, main, footer: "" });
}
