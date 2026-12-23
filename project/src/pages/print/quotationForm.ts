// =============================================================
// src/pages/print/quotationForm.ts
// نموذج عرض السعر (على تصميم نموذج المنشأة): ترويسة الهوية + عنوان العرض + بيانات المستند والعميل
// + جدول (كود/صنف/وحدة/كمية/سعر/مبلغ/ضريبة/إجمالي) + ملخص + حسابات البنوك + البائع وموافقة العميل.
// عرض فقط: لا يمس أي منطق محاسبي. كل نص مُهرَّب.
// =============================================================
import { splitItem } from "./itemCode";
import type { PrintOrg } from "../sales/salesInvoiceApi";
import { loadPrintPrefs, browserStore, makeT, resolveDocLang, type PrintPrefs } from "../branchSettings/printPrefs";
import { esc, money, safeUrl, printFooterHTML } from "./brandPrint";
import { documentHTML } from "./printCore";
import { amountInWords, wordsCurrency } from "./tafqeet";
import { getPrintBanks } from "../lib/orgBanksLogic";
import { ibanPretty } from "../lib/orgBanksLogic";
import type { OrgBank } from "../lib/orgBanksLogic";

/** هوية المستند: العنوان وتسمية الرقم والطرف والتوقيعات. الافتراضي = عرض سعر. */
export type FormMeta = { titleEn: string; titleAr: string; numberEn: string; numberAr: string; partyEn: string; partyAr: string; left: [string, string]; right: [string, string]; banks: boolean; typeEn: string; typeAr: string; /** مستند بلا ضريبة (مثل سند تحويل): أعمدة التكلفة والقيمة فقط وملخص واحد */ plain?: { priceEn: string; priceAr: string; amountEn: string; amountAr: string; totalEn: string; totalAr: string } };
export const QUOTE_META: FormMeta = { titleEn: "Sales Quotation", titleAr: "عرض سعر مبيعات", numberEn: "Quotation No", numberAr: "رقم العرض", partyEn: "Customer", partyAr: "اسم العميل", left: ["Sales Man", "البائع"], right: ["Customer Approval", "موافقة العميل"], banks: true, typeEn: "Sales quotation", typeAr: "عرض بيع" };

export type QFormItem = { code?: string | null; description: string; unit?: string | null; qty: number; unit_price: number; line_total: number };
export type QFormData = {
  number: string; date: string; validUntil?: string | null; typeLabel?: string; refNo?: string | null; branchLabel?: string | null; deliveryTime?: string | null;
  customer: { name: string; taxNo?: string | null; phone?: string | null; address?: string | null; rep?: string | null };
  items: QFormItem[]; subtotal: number; discount: number; taxRate: number; tax: number; total: number; taxInclusive?: boolean;
  meta?: FormMeta; info?: [string, string][]; paid?: number | null; remaining?: number | null; payLabel?: string | null; qr?: string; currencyCode?: string; preDiscount?: number | null; banks: OrgBank[]; salesman?: { name?: string | null; phone?: string | null } | null; notes?: string | null; currency?: string; branchId?: number | null; draft?: boolean;
};

export type QFormLine = { code: string; description: string; unit: string; qty: number; price: number; amount: number; vat: number; total: number };

/**
 * تفصيل كل سطر: السعر والمبلغ قبل الضريبة ثم الضريبة والإجمالي.
 * الخصم موزّع بنسبة قيمة السطر، والفرق التقريبي يُحمَّل على آخر سطر ليطابق مجموع الأسطر إجمالي العرض بالهللة.
 */
export function lineBreakdown(items: QFormItem[], taxRate: number, inclusive: boolean, discount: number, grandTotal: number, targetSubtotal?: number): QFormLine[] {
  const r = (Number(taxRate) || 0) / 100;
  const net = (v: number): number => (inclusive ? v / (1 + r) : v);
  const grossExcl = items.reduce((s, i) => s + net(Number(i.line_total) || 0), 0);
  const discExcl = targetSubtotal != null ? Math.max(grossExcl - targetSubtotal, 0) : Math.min(Math.max(inclusive ? (Number(discount) || 0) / (1 + r) : Number(discount) || 0, 0), grossExcl);
  const k = grossExcl > 0 ? (grossExcl - discExcl) / grossExcl : 1;
  const out: QFormLine[] = items.map((i) => {
    const qty = Number(i.qty) || 0;
    const amount = Math.round(net(Number(i.line_total) || 0) * k * 100) / 100;
    const vat = Math.round(amount * r * 100) / 100;
    const sp = splitItem(i.description, i.code);
    return { code: sp.code, description: sp.name, unit: i.unit ?? "", qty, price: qty > 0 ? Math.round((amount / qty) * 100) / 100 : 0, amount, vat, total: Math.round((amount + vat) * 100) / 100 };
  });
  if (out.length) { const sum = Math.round(out.reduce((s, l) => s + l.total, 0) * 100) / 100; const diff = Math.round((grandTotal - sum) * 100) / 100; if (diff !== 0 && Math.abs(diff) < 0.5) { const l = out[out.length - 1]; l.total = Math.round((l.total + diff) * 100) / 100; l.vat = Math.round((l.vat + diff) * 100) / 100; } }
  return out;
}

/** هل أسعار الأسطر شاملة الضريبة؟ تُستنتج من القيم المخزّنة: مجموع الأسطر ≈ الإجمالي مع ضريبة موجبة. */
export function inferInclusive(sumLines: number, total: number, tax: number): boolean {
  return (Number(tax) || 0) > 0 && Math.abs((Number(sumLines) || 0) - (Number(total) || 0)) < 0.02;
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
  const m = d.meta ?? QUOTE_META; const isQuote = m === QUOTE_META; const full = isQuote || m.banks;
  const cur = d.currency ?? "";
  const logo = pp.showLogo ? safeUrl(org.logo_url) : null;
  const ln = (label: string, v: string | null | undefined): string => (v ? `<div style="font-size:10.5pt">${esc(label)}: <span dir="ltr">${esc(v)}</span></div>` : "");
  const header = `<div style="display:flex;justify-content:space-between;align-items:center;gap:16px;margin-bottom:6px" data-print-header>
    <div data-print-company style="text-align:${ar ? "right" : "left"}"><div style="font-size:15pt;font-weight:800">${esc(org.name ?? "")}</div>
      ${ln(T("C.R.", "السجل التجاري"), org.commercial_registration)}${ln(T("VAT No", "الرقم الضريبي"), org.tax_number)}${ln(T("Phone", "رقم التواصل"), org.phone)}${ln(T("Email", "البريد الإلكتروني"), org.email)}
      ${org.address ? `<div style="font-size:10.5pt">${esc(org.address)}</div>` : ""}</div>
    <div data-print-logo>${logo ? `<img src="${esc(logo)}" alt="" style="height:70px;max-width:190px;object-fit:contain">` : ""}</div></div>`;
  const cells: [string, string | null | undefined][] = [
    [T(m.numberEn, m.numberAr), d.number], [T("Date", "التاريخ"), d.date], [T("Branch", "الفرع"), d.branchLabel],
    [T("Type", "نوع المستند"), d.typeLabel ?? T(m.typeEn, m.typeAr)], [T("Valid until", "صالح حتى"), d.validUntil], [T("Delivery time", "مدة التسليم"), d.deliveryTime], [T("Ref No", "المرجع"), d.refNo],
    ...(d.info ?? []).map(([k, v]) => [k, v] as [string, string]),
  ];
  const shown = cells.filter(([, v], idx) => idx < 2 || idx === 3 || (isQuote && idx < 7) || (v != null && String(v).trim() !== ""));
  const gridRows: string[] = [];
  for (let n = 0; n < shown.length; n += 3) {
    const part = shown.slice(n, n + 3);
    gridRows.push(`<tr>${part.map(([k, v]) => `<td class="k">${esc(k)}</td><td class="v" dir="auto">${esc(v || "—")}</td>`).join("")}${"<td></td><td></td>".repeat(3 - part.length)}</tr>`);
  }
  const info = `<table class="qf-grid"><tbody>${gridRows.join("")}</tbody></table>`;
  const c = d.customer;
  const partyRow = (label: string, v: string | null | undefined, ltr = false): string => (v || full ? `<tr><td class="k">${esc(label)}</td><td${ltr ? ` dir="ltr" style="text-align:${ar ? "right" : "left"}"` : ""}>${esc(v || "")}</td></tr>` : "");
  const cust = `<table class="qf-cust"><tbody>
    <tr><td class="k">${esc(T(m.partyEn, m.partyAr))}</td><td><b>${esc(c.name || "—")}</b></td></tr>
    ${partyRow(full ? T("Customer VAT No", "الرقم الضريبي للعميل") : T("VAT No", "الرقم الضريبي"), c.taxNo, true)}
    ${partyRow(T("Mobile", "الجوال"), c.phone, true)}${partyRow(T("Address", "العنوان"), c.address)}${partyRow(T("Representative", "الممثل"), c.rep)}</tbody></table>`;
  const incl = !!d.taxInclusive;
  const lines = lineBreakdown(d.items, d.taxRate, incl, d.discount, d.total, d.subtotal);
  const num = (v: number): string => `<td class="num">${money(v)}</td>`;
  const rows = lines.map((l, i) => `<tr><td class="num">${i + 1}</td><td dir="ltr" style="text-align:center;white-space:nowrap;font-size:9pt">${esc(l.code)}</td><td style="text-align:start">${esc(l.description)}</td><td style="text-align:center">${esc(l.unit)}</td><td class="num">${esc(String(l.qty))}</td>${num(l.price)}${num(l.amount)}${m.plain ? "" : `${num(l.vat)}${num(l.total)}`}</tr>`).join("");
  const th = (m.plain
    ? [["#", "#"], ["Code", "الكود"], ["Item", "الصنف"], ["Unit", "الوحدة"], ["Qty", "الكمية"], [m.plain.priceEn, m.plain.priceAr], [m.plain.amountEn, m.plain.amountAr]]
    : [["#", "#"], ["Code", "الكود"], ["Item", "الصنف"], ["Unit", "الوحدة"], ["Qty", "الكمية"], ["Sales Price", "سعر البيع"], ["Amount", "المبلغ"], ["VAT", "الضريبة"], ["Total Amount", "الإجمالي"]])
    .map(([en, a]) => `<th>${esc(T(en, a))}</th>`).join("");
  const fillRows = Array.from({ length: Math.max(0, 8 - lines.length) }, () => `<tr>${"<td>&nbsp;</td>".repeat(m.plain ? 7 : 9)}</tr>`).join("");
  const gross = Math.round(lines.reduce((s, l) => s + l.amount, 0) * 100) / 100 + Math.max(0, Math.round((d.items.reduce((s, i) => s + (incl ? (Number(i.line_total) || 0) / (1 + (Number(d.taxRate) || 0) / 100) : Number(i.line_total) || 0), 0) - lines.reduce((s, l) => s + l.amount, 0)) * 100) / 100);
  const discExcl = d.preDiscount != null ? Math.max(0, Math.round(d.preDiscount * 100) / 100) : Math.max(0, Math.round((gross - d.subtotal) * 100) / 100);
  const grossShown = d.preDiscount != null ? Math.round((d.subtotal + discExcl) * 100) / 100 : gross;
  const paid = d.paid ?? null;
  const rem = d.remaining ?? (paid != null ? Math.max(0, Math.round((d.total - paid) * 100) / 100) : null);
  const sumRows = m.plain ? [`<tr class="g"><td>${esc(T(m.plain.totalEn, m.plain.totalAr))}</td><td class="num">${money(d.total)}${cur ? ` ${esc(cur)}` : ""}</td></tr>`] : [
    `<tr><td>${esc(T("Total before VAT", "الإجمالي"))}</td><td class="num">${money(grossShown)}</td></tr>`,
    ...[`<tr><td>${esc(T("Discount", "الخصم"))}</td><td class="num">${money(discExcl)}</td></tr>`],
    ...[`<tr><td>${esc(T("Net", "الصافي"))}</td><td class="num">${money(d.subtotal)}</td></tr>`],
    `<tr><td>${esc(T("VAT", "الضريبة"))} <span dir="ltr">(${esc(String(d.taxRate))}%)</span></td><td class="num">${money(d.tax)}</td></tr>`,
    `<tr class="g"><td>${esc(T("Net with VAT", "الصافي مع الضريبة"))}</td><td class="num">${money(d.total)}${cur ? ` ${esc(cur)}` : ""}</td></tr>`,
    ...(paid != null ? [`<tr><td>${esc(T("Paid", "المدفوع"))}</td><td class="num">${money(paid)}</td></tr>`] : []),
    ...(rem != null ? [`<tr><td>${esc(T("Remaining", "المتبقي"))}</td><td class="num">${money(rem)}</td></tr>`] : []),
  ];
  const sum = `<table class="qf-sum no-split"><tbody>${sumRows.join("")}</tbody></table>`;
  const wordsTxt = d.total > 0 ? amountInWords(d.total, wordsCurrency(cur, d.currencyCode), ar ? "ar" : "en") : "";
  const words = wordsTxt ? `<div class="words no-split"><b>${esc(T("Amount in words", "المبلغ كتابةً"))}:</b> ${esc(wordsTxt)}</div>` : "";
  const bankList = m.banks ? (d.banks.length ? d.banks : getPrintBanks()) : [];
  const banks = bankList.filter((b) => b.is_active && b.show_on_docs).slice(0, 4);
  const bankHtml = banks.length ? `<div class="qf-banks no-split">${banks.map((b) => `<div class="qf-bank"><div><b>${esc(ar || !b.bank_name_en ? b.bank_name : b.bank_name_en)}</b></div>
    ${b.account_holder ? `<div>${esc(b.account_holder)}</div>` : ""}${b.account_number ? `<div>${esc(T("Account No", "رقم الحساب"))}: <b dir="ltr">${esc(b.account_number)}</b></div>` : ""}${b.iban ? `<div>${esc(T("IBAN", "رقم الآيبان"))}: <b dir="ltr">${esc(ibanPretty(b.iban))}</b></div>` : ""}</div>`).join("")}</div>` : "";
  const sm = d.salesman?.name ? `${esc(d.salesman.name)}${d.salesman.phone ? ` <span dir="ltr">· ${esc(d.salesman.phone)}</span>` : ""}` : "";
  const showSign = full || pp.showSignature;
  const sign = showSign ? `<div class="qf-sign no-split"><div style="min-width:42%">${esc(T(m.left[0], m.left[1]))}${sm ? `<div style="margin-top:14px;font-weight:700">${sm}</div>` : ""}</div><div style="min-width:42%;text-align:${ar ? "left" : "right"}">${esc(T(m.right[0], m.right[1]))}</div></div>` : "";
  const main = `<style>${CSS}</style><div class="qf-title">${esc(T(m.titleEn, m.titleAr))}${d.draft ? ` — ${esc(T("Draft", "مسودة"))}` : ""}</div>${info}${cust}
    <table class="qf-items"><thead><tr>${th}</tr></thead><tbody>${rows}${fillRows}</tbody></table>
    <div class="sum-row no-split" style="margin-top:6px"><div>${d.qr ?? ""}</div>${sum}</div>${words}
    ${d.notes ? `<p style="font-size:10.5pt"><b>${esc(T("Notes", "ملاحظات"))}:</b> ${esc(d.notes)}</p>` : ""}${bankHtml}${sign}`;
  const html = documentHTML({ title: `${T(m.titleEn, m.titleAr)} ${d.number}`, lang, ar, pp, header, main, footer: printFooterHTML({ pp, T }) });
  return html;
}
