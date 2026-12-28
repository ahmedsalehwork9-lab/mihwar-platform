// =============================================================
// activityLogic.ts — سجل نشاط المستندات: أنواع، وصف الحدث بالعربية/الإنجليزية، ترتيب. دوال نقية.
// =============================================================
export type DocType = "sales_invoice" | "purchase_invoice" | "quotation" | "purchase_order" | "goods_receipt" | "delivery_note" | "goods_issue";
export type ActivityRow = { id: number; docType: DocType; docId: number; action: string; actor: string | null; actorName: string | null; at: string; changes: Record<string, unknown> | null; note: string | null };
export type Described = { icon: "create" | "status" | "edit" | "print" | "share" | "cancel"; title: string; detail: string };

const FIELD: Record<string, [string, string]> = {
  status: ["Status", "الحالة"], total: ["Total", "الإجمالي"], total_cost: ["Cost", "التكلفة"], date: ["Date", "التاريخ"], valid_until: ["Valid until", "صالح حتى"], party_id: ["Party", "الطرف"],
  paid_amount: ["Paid", "المدفوع"], cancel_reason: ["Cancel reason", "سبب الإلغاء"], notes: ["Notes", "الملاحظات"], items: ["Items", "الأصناف"], extra: ["Extra data", "بيانات إضافية"],
  due_date: ["Due date", "تاريخ الاستحقاق"], supplier_name: ["Supplier", "المورد"], customer_name: ["Customer", "العميل"], discount_amount: ["Discount", "الخصم"], tax_amount: ["Tax", "الضريبة"],
  subtotal: ["Subtotal", "المجموع قبل الضريبة"], payment_type: ["Payment type", "نوع الدفع"], treasury_account_id: ["Treasury", "الخزينة"], entry_id: ["Journal entry", "القيد"], expected_date: ["Expected date", "تاريخ التوريد"],
};
const STATUS: Record<string, [string, string]> = {
  draft: ["Draft", "مسودة"], sent: ["Sent", "مُرسَل"], accepted: ["Accepted", "مقبول"], rejected: ["Rejected", "مرفوض"], expired: ["Expired", "منتهٍ"], converted: ["Converted to invoice", "تحوّل إلى فاتورة"],
  posted: ["Posted", "مرحَّل"], cancelled: ["Cancelled", "ملغى"], received: ["Received", "مستلَم"], delivered: ["Delivered", "مسلَّم"], paid: ["Paid", "مدفوع"], void: ["Voided", "ملغى"],
};
const ACTION: Record<string, [string, string, Described["icon"]]> = {
  printed: ["Printed", "طُبع", "print"], shared_whatsapp: ["Sent by WhatsApp", "أُرسل بواتساب", "share"], shared_email: ["Sent by email", "أُرسل بالإيميل", "share"],
  shared_file: ["Shared as a file", "شُورك كملف", "share"], pdf_downloaded: ["PDF downloaded", "نُزّل PDF", "share"],
};
const pick = (m: [string, string], en: boolean): string => (en ? m[0] : m[1]);
const fieldName = (k: string, en: boolean): string => (FIELD[k] ? pick(FIELD[k], en) : k);
const statusName = (v: unknown, en: boolean): string => { const s = String(v ?? ""); return STATUS[s] ? pick(STATUS[s], en) : s; };
const val = (k: string, v: unknown, en: boolean): string => (v == null || v === "" ? "—" : k === "status" ? statusName(v, en) : typeof v === "number" ? (Math.round(v * 100) / 100).toLocaleString("en-US", { maximumFractionDigits: 2 }) : String(v));

export function describeActivity(a: Pick<ActivityRow, "action" | "changes" | "note">, lang: "ar" | "en"): Described {
  const en = lang === "en"; const ch = (a.changes ?? {}) as Record<string, unknown>;
  if (a.action === "created") {
    const t = ch.total != null ? ` · ${en ? "Total" : "الإجمالي"} ${val("total", Number(ch.total), en)}` : "";
    return { icon: "create", title: en ? "Created" : "أُنشئ", detail: `${ch.status ? statusName(ch.status, en) : ""}${t}`.replace(/^ · /, "") };
  }
  if (ACTION[a.action]) { const m = ACTION[a.action]; return { icon: m[2], title: pick([m[0], m[1]], en), detail: a.note ?? "" }; }
  if (a.action.startsWith("status_")) {
    const to = a.action.slice(7); const s = ch.status as { from?: unknown } | undefined;
    const others = Object.keys(ch).filter((k) => k !== "status" && k !== "fields" && ch[k] && typeof ch[k] === "object").map((k) => { const c = ch[k] as { from?: unknown; to?: unknown }; return `${fieldName(k, en)}: ${val(k, c.from, en)} ← ${val(k, c.to, en)}`; });
    return { icon: to === "cancelled" || to === "rejected" ? "cancel" : "status", title: `${en ? "Status" : "الحالة"}: ${statusName(to, en)}`, detail: [s?.from != null ? `${statusName(s.from, en)} → ${statusName(to, en)}` : "", ...others].filter(Boolean).join(" · ") };
  }
  const fields = Array.isArray(ch.fields) ? (ch.fields as string[]) : [];
  const scal = Object.keys(ch).filter((k) => k !== "fields" && ch[k] && typeof ch[k] === "object").map((k) => { const c = ch[k] as { from?: unknown; to?: unknown }; return `${fieldName(k, en)}: ${val(k, c.from, en)} ← ${val(k, c.to, en)}`; });
  const rest = fields.filter((f) => !(f in ch)).map((f) => fieldName(f, en));
  return { icon: "edit", title: en ? "Edited" : "عُدِّل", detail: [...scal, rest.length ? `${en ? "Changed" : "تغيّر"}: ${rest.join("، ")}` : ""].filter(Boolean).join(" · ") };
}

/** الأحدث أولًا. */
export const sortActivity = (rows: ActivityRow[]): ActivityRow[] => rows.slice().sort((a, b) => b.at.localeCompare(a.at) || b.id - a.id);
export function parseRow(r: Record<string, unknown>): ActivityRow {
  return { id: Number(r.id), docType: r.doc_type as DocType, docId: Number(r.doc_id), action: String(r.action ?? ""), actor: r.actor == null ? null : String(r.actor), actorName: r.actor_name == null ? null : String(r.actor_name), at: String(r.at ?? ""), changes: (r.changes as Record<string, unknown> | null) ?? null, note: r.note == null ? null : String(r.note) };
}
/** تاريخ ووقت بتوقيت الرياض مختصرًا. */
export function fmtAt(iso: string, lang: "ar" | "en"): string {
  const d = new Date(iso); if (!Number.isFinite(d.getTime())) return iso;
  return new Intl.DateTimeFormat(lang === "en" ? "en-GB" : "ar-SA-u-nu-latn", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Riyadh" }).format(d);
}
