// =============================================================
// src/pages/accounting/pos/shiftZHtml.ts
// تقرير إغلاق الوردية (Z) بنفس محتوى إيصال الإغلاق لكن على ورق A4.
// نقي (بلا DOM) لسهولة الاختبار؛ ثنائي اللغة ويتبع الاتجاه.
// =============================================================
export type ZSummary = { count: number; salesTotal: number; cashCollected: number; cardCollected: number; creditTotal: number; expenses: number; expected: number };
export type ZInvoice = { invoice_no: number; invoice_year: number; customer_name: string | null; payment_type: string; total: number };
export type ZOpts = {
  t: (en: string, ar: string) => string; dir: "rtl" | "ltr"; loc: string;
  shopName: string; branchName: string; cashier: string | null;
  openedAt: string; closedAt: string | null; status: string;
  openingCash: number; summary: ZSummary | null; expectedCash: number | null; actualCash: number | null;
  invoices?: ZInvoice[]; preparedBy?: string | null; shiftNo?: number; jv?: string;
};
const r2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;
export const zFmt = (n: number) => (Number(n) || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const esc = (s: string) => s.replace(/[&<>]/g, (c) => (c === "&" ? "&amp;" : c === "<" ? "&lt;" : "&gt;"));

export function shiftZHtml(o: ZOpts): string {
  const { t } = o;
  const when = (s: string | null) => { if (!s) return "—"; try { return new Date(s).toLocaleString(o.loc); } catch { return s; } };
  const sm = o.summary;
  const expected = o.expectedCash ?? sm?.expected ?? 0;
  const diff = o.actualCash == null ? null : r2(o.actualCash - expected);
  const align = o.dir === "rtl" ? "right" : "left", opp = o.dir === "rtl" ? "left" : "right";
  const line = (k: string, v: string, b = false) => `<tr><td style="text-align:${align};${b ? "font-weight:800" : ""}">${k}</td><td style="text-align:${opp};direction:ltr;${b ? "font-weight:800" : ""}">${v}</td></tr>`;
  const pay = (p: string) => (p === "cash" ? t("Cash", "نقدي") : p === "card" ? t("Card", "شبكة") : p === "credit" ? t("Credit", "آجل") : t("Split", "تقسيم"));
  const diffLabel = diff == null ? "—" : diff === 0 ? t("Matches", "مطابق") : diff > 0 ? t("Over", "زيادة") : t("Short", "عجز");
  const inv = (o.invoices ?? []).map((i) => `<tr><td style="text-align:center;direction:ltr">#${i.invoice_no}/${i.invoice_year}</td><td>${esc(i.customer_name || t("Cash", "نقدي"))}</td><td style="text-align:center">${pay(i.payment_type)}</td><td style="text-align:${opp};direction:ltr">${zFmt(i.total)}</td></tr>`).join("");
  return `<html dir="${o.dir}"><head><meta charset="UTF-8"><title>${t("Shift Z report", "تقرير وردية")}${o.shiftNo ? " #" + o.shiftNo : ""}</title>
<style>@page{size:A4;margin:15mm}body{font-family:'Segoe UI',Tahoma,Arial,sans-serif;color:#111;max-width:180mm;margin:0 auto;font-size:14px}
h2{text-align:center;margin:4px 0}.c{text-align:center}.sub{text-align:center;font-size:13px;color:#444;margin:2px 0}
table{width:100%;border-collapse:collapse;margin:10px 0}td,th{border:1px solid #bbb;padding:6px 10px}th{background:#eee}
hr{border:0;border-top:1px solid #999;margin:12px 0}h4{margin:14px 0 4px}</style></head><body>
<h2>${esc(o.shopName)}</h2>
<div class="c" style="font-size:16px;font-weight:700">${t("Shift closing report (Z)", "تقرير إغلاق وردية (Z)")}${o.status === "open" ? " — " + t("shift still open", "الوردية ما زالت مفتوحة") : ""}</div>
<div class="sub">${esc(o.branchName)} · ${t("Cashier", "الكاشير")}: ${esc(o.cashier || "—")}${o.shiftNo ? ` · ${t("Shift", "وردية")} #${o.shiftNo}` : ""}${o.jv ? ` · ${esc(o.jv)}` : ""}</div>
<div class="sub">${t("Opened", "فتح")}: ${when(o.openedAt)} &nbsp;|&nbsp; ${t("Closed", "إغلاق")}: ${o.status === "open" ? "—" : when(o.closedAt)}</div>
<hr/>
<table>${sm ? line(t("Invoices count", "عدد الفواتير"), String(sm.count)) + line(t("Total sales", "إجمالي المبيعات"), zFmt(sm.salesTotal)) + line(t("Cash", "نقدي"), zFmt(sm.cashCollected)) + line(t("Card", "شبكة"), zFmt(sm.cardCollected)) + line(t("Credit", "آجل"), zFmt(sm.creditTotal)) : ""}</table>
<table>${line(t("Opening cash", "رصيد افتتاحي"), zFmt(o.openingCash))}${sm ? line(t("+ Cash sales", "+ مبيعات نقدية"), zFmt(sm.cashCollected)) + line(t("− Cash expenses", "− مصروفات نقدية"), zFmt(sm.expenses)) : ""}
${line(t("Expected cash", "النقد المتوقّع"), zFmt(expected), true)}${line(t("Actual cash (counted)", "النقد الفعلي (الجرد)"), o.actualCash == null ? "—" : zFmt(o.actualCash), true)}${line(diffLabel, diff == null ? "—" : zFmt(Math.abs(diff)), true)}</table>
${inv ? `<h4>${t("Shift invoices", "فواتير الوردية")}</h4><table><tr><th>#</th><th>${t("Customer", "العميل")}</th><th>${t("Payment", "الدفع")}</th><th>${t("Total", "الإجمالي")}</th></tr>${inv}</table>` : ""}
${o.preparedBy ? `<hr/><div class="sub">${t("Prepared by", "إعداد")}: ${esc(o.preparedBy)}</div>` : ""}
</body></html>`;
}
