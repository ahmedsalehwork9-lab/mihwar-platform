// =============================================================
// receiptHtml.ts — إيصال الكاشير الحراري (~280px): فاتورة ضريبية مبسّطة صادرة، أو تذكرة مؤقتة (أوفلاين) ليست فاتورة ضريبية.
// دوال نقية: العرض عربي دائمًا مع عنوان إنجليزي ثانوي؛ وقت الإصدار كاملًا (تاريخ + ساعة + ثانية) من المخزَّن؛ QR بوقت الإصدار نفسه.
// الفاتورة الصادرة تُبنى من الفاتورة المحفوظة (لقطة البائع + issued_at) فتخرج إعادة الطباعة مطابقة للأصل.
// =============================================================
import { qrAllowed, qrSvg, zatcaQrHTML } from "../../print/zatca";
import type { IssueSnapshot } from "../../sales/issueSnapshot";

export type ReceiptItem = { description?: string; qty?: number; line_total?: number };
export type ReceiptSeller = { name: string; taxNumber: string | null; country: string | null; commercialRegistration: string | null; address?: string | null; logoUrl: string | null; branchName: string };
export type ReceiptInput = {
  kind: "tax" | "provisional";
  number: string;               // رقم الفاتورة أو OFF-… للمؤقتة
  issuedAt: string;             // ISO كامل
  seller: ReceiptSeller;
  items: ReceiptItem[];
  subtotal: number; tax: number; total: number; taxRate: number;
  paymentHtml: string;          // نص جاهز (قد يحوي <br/>)
  qr?: boolean;                 // إتاحة الـQR (افتراضيًا true للضريبية)
  zatcaQr?: string | null;      // QR المرحلة الثانية الموقّع من الخادم (Base64)؛ يحلّ محل QR المرحلة الأولى
};

export const esc = (s: unknown): string => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string));
const money = (n: number): string => (Number(n) || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** وقت QR/الإصدار بصيغة ISO-8601 بلا أجزاء الثانية (UTC) — نفس صيغة فاتورة A4. */
export function isoStamp(issuedAt: string): string | null {
  const t = Date.parse(issuedAt); return Number.isNaN(t) ? null : new Date(t).toISOString().replace(/\.\d{3}Z$/, "Z");
}
/** تاريخ ووقت كاملان للعرض: dd/mm/yyyy HH:mm:ss (أرقام لاتينية ثابتة، بتوقيت الجهاز). */
export function fullStamp(issuedAt: string): string {
  const t = Date.parse(issuedAt); if (Number.isNaN(t)) return "";
  const d = new Date(t); const p = (n: number): string => String(n).padStart(2, "0");
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

/** البائع من لقطة الإصدار إن وُجدت (الشعار فقط من الحالي)، وإلا من البيانات الحالية. */
export function sellerFrom(snap: IssueSnapshot | null | undefined, live: ReceiptSeller): ReceiptSeller {
  const s = snap?.seller; if (!s) return live;
  return { name: s.name ?? live.name, taxNumber: s.tax_number ?? null, country: s.country ?? live.country, commercialRegistration: s.commercial_registration ?? null, address: s.address ?? live.address ?? null, logoUrl: live.logoUrl, branchName: s.branch_name ?? live.branchName };
}

/** هل يُطبع QR؟ ضريبية فقط + منشأة سعودية برقم ضريبي + وقت إصدار صالح. */
export function receiptHasQr(i: Pick<ReceiptInput, "kind" | "seller" | "issuedAt" | "qr">): boolean {
  return i.kind === "tax" && i.qr !== false && qrAllowed({ country: i.seller.country, tax_number: i.seller.taxNumber }) && isoStamp(i.issuedAt) != null;
}

export function buildReceiptHTML(i: ReceiptInput): string {
  const tax = i.kind === "tax"; const stamp = fullStamp(i.issuedAt);
  const rows = i.items.map((it) => `<tr><td style="text-align:right;padding:2px 4px">${esc(it.description)}</td><td style="text-align:center;padding:2px 4px;direction:ltr">${esc(it.qty)}</td><td style="text-align:left;padding:2px 4px;direction:ltr">${money(Number(it.line_total))}</td></tr>`).join("");
  const logo = i.seller.logoUrl ? `<div style="text-align:center"><img src="${esc(i.seller.logoUrl)}" style="max-height:46px;object-fit:contain"/></div>` : "";
  const vatNo = i.seller.taxNumber ? `<div style="text-align:center;font-size:11px">الرقم الضريبي / VAT No.: <span dir="ltr">${esc(i.seller.taxNumber)}</span></div>` : "";
  const adr = i.seller.address && i.seller.address.trim() ? `<div style="text-align:center;font-size:10px;color:#555">${esc(i.seller.address)}</div>` : "";
  const cr = i.seller.commercialRegistration ? `<div style="text-align:center;font-size:10px;color:#555">س.ت / CR: <span dir="ltr">${esc(i.seller.commercialRegistration)}</span></div>` : "";
  const title = tax
    ? `<div style="text-align:center;font-size:13px;font-weight:800;margin-top:4px">فاتورة ضريبية مبسّطة</div><div style="text-align:center;font-size:10px;color:#444">Simplified Tax Invoice</div>`
    : `<div style="text-align:center;font-size:13px;font-weight:800;margin-top:4px;border:2px solid #111;padding:3px">تذكرة مؤقتة — ليست فاتورة ضريبية</div><div style="text-align:center;font-size:10px;color:#444">Provisional ticket — not a tax invoice</div>`;
  const qr = i.kind === "tax" && i.zatcaQr ? `<div data-zatca-qr data-receipt-qr style="break-inside:avoid">${qrSvg(i.zatcaQr, 110)}</div>` : receiptHasQr(i) ? zatcaQrHTML({ seller: i.seller.name, vatNumber: i.seller.taxNumber ?? "", timestamp: isoStamp(i.issuedAt) as string, total: i.total, vat: i.tax }).replace('<div data-zatca-qr', '<div data-zatca-qr data-receipt-qr') : "";
  const totals = tax
    ? `<tr><td style="text-align:right">الإجمالي قبل الضريبة <span style="font-size:9px">Subtotal</span></td><td style="text-align:left;direction:ltr">${money(i.subtotal)}</td></tr>
       <tr><td style="text-align:right">ضريبة القيمة المضافة ${esc(i.taxRate)}% <span style="font-size:9px">VAT</span></td><td style="text-align:left;direction:ltr">${money(i.tax)}</td></tr>
       <tr style="font-weight:800;font-size:14px"><td style="text-align:right">الإجمالي شامل الضريبة <span style="font-size:9px">Total</span></td><td style="text-align:left;direction:ltr">${money(i.total)}</td></tr>`
    : `<tr style="font-weight:800;font-size:14px"><td style="text-align:right">الإجمالي التقديري <span style="font-size:9px">Est. total</span></td><td style="text-align:left;direction:ltr">${money(i.total)}</td></tr>`;
  const note = tax ? "" : `<div style="text-align:center;font-size:10px;margin-top:6px;color:#333">رقم مؤقت يُستبدل برقم الفاتورة الضريبية الرسمية بعد المزامنة.<br/>Temporary number — replaced by the official tax invoice number after sync.</div>`;
  return `<html dir="rtl"><head><meta charset="UTF-8"><title>${tax ? "فاتورة" : "تذكرة"} ${esc(i.number)}</title></head>
      <body style="font-family:'Segoe UI',Tahoma,sans-serif;width:280px;margin:0 auto;color:#111">
      ${logo}
      <h3 style="text-align:center;margin:6px 0 2px">${esc(i.seller.name)}</h3>
      ${tax ? vatNo : ""}${tax ? cr : ""}${tax ? adr : ""}
      ${title}
      <div style="text-align:center;font-size:11px">${esc(i.seller.branchName)} · رقم <span dir="ltr" data-receipt-no>#${esc(i.number)}</span></div>
      <div style="text-align:center;font-size:11px;color:#555" dir="ltr" data-receipt-time>${esc(stamp)}</div>
      <hr/>
      <table style="width:100%;font-size:12px;border-collapse:collapse">
        <tr style="border-bottom:1px solid #ccc"><td style="text-align:right">الصنف / Item</td><td style="text-align:center">كمية / Qty</td><td style="text-align:left">إجمالي / Total</td></tr>
        ${rows}
      </table>
      <hr/>
      <table style="width:100%;font-size:12px">${totals}</table>
      <hr/>
      <div style="text-align:center;font-size:11px">طريقة الدفع / Payment: ${i.paymentHtml}</div>
      ${qr ? `<div style="display:flex;justify-content:center;margin-top:6px">${qr}</div>` : ""}
      ${note}
      <div style="text-align:center;font-size:11px;margin-top:4px">شكرًا لزيارتكم / Thank you</div>
      </body></html>`;
}
