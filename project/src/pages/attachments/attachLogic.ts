// =============================================================
// attachLogic.ts — مرفقات المستندات: أنواع المرفق، التحقق من الملف (الحجم/النوع)، بناء مسار التخزين. دوال نقية.
// =============================================================
import type { DocType } from "../activity/activityLogic";

export type AttachKind = "supplier_invoice" | "customer_po" | "delivery_proof" | "other";
export const MAX_BYTES = 15 * 1024 * 1024;
export const ALLOWED_MIME = ["application/pdf", "image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"];
export type AttachRow = { id: number; docType: DocType; docId: number; kind: AttachKind; fileName: string; filePath: string; mime: string | null; size: number | null; createdAt: string; uploadedBy: string | null };

const KIND_LABEL: Record<AttachKind, [string, string]> = { supplier_invoice: ["Supplier invoice", "فاتورة المورد"], customer_po: ["Customer PO", "أمر شراء العميل"], delivery_proof: ["Delivery proof", "إثبات التسليم"], other: ["Other", "أخرى"] };
export const kindLabel = (k: string, lang: "ar" | "en"): string => { const m = KIND_LABEL[k as AttachKind]; return m ? m[lang === "en" ? 0 : 1] : k; };
/** الأنواع المقترحة حسب نوع المستند (الأول هو الافتراضي). */
export function kindsFor(t: DocType): AttachKind[] {
  if (t === "purchase_invoice" || t === "purchase_order" || t === "goods_receipt") return ["supplier_invoice", "delivery_proof", "other"];
  if (t === "quotation" || t === "sales_invoice") return ["customer_po", "delivery_proof", "other"];
  return ["delivery_proof", "other"];
}

export type FileCheck = { ok: true } | { ok: false; reason: "empty" | "too_large" | "type" };
export function checkFile(f: { name: string; size: number; type: string }): FileCheck {
  if (!(f.size > 0)) return { ok: false, reason: "empty" };
  if (f.size > MAX_BYTES) return { ok: false, reason: "too_large" };
  const mime = (f.type || "").toLowerCase();
  const ext = (f.name.split(".").pop() || "").toLowerCase();
  const byExt = ["pdf", "jpg", "jpeg", "png", "webp", "heic", "heif"].includes(ext);
  if (mime ? !ALLOWED_MIME.includes(mime) : !byExt) return { ok: false, reason: "type" };
  return { ok: true };
}
export const sanitizeName = (s: string): string => (s || "file").replace(/[^\w.\-]+/g, "_").replace(/\.{2,}/g, ".").replace(/_+/g, "_").replace(/^\.+/, "").slice(-80) || "file";
/** المسار يبدأ بمعرّف المنشأة (تتحقق منه سياسة التخزين) ثم doc/{النوع}/{المعرّف}/ كما تشترط دالة الخادم. */
export const buildPath = (orgId: number, type: DocType, id: number, fileName: string, now = Date.now()): string => `${orgId}/doc/${type}/${id}/${now}-${sanitizeName(fileName)}`;
export function fmtSize(n: number | null | undefined): string {
  const v = Number(n) || 0; if (v < 1024) return `${v} B`; if (v < 1048576) return `${(v / 1024).toFixed(0)} KB`; return `${(v / 1048576).toFixed(1)} MB`;
}
export function parseRow(r: Record<string, unknown>): AttachRow {
  return { id: Number(r.id), docType: r.doc_type as DocType, docId: Number(r.doc_id), kind: (r.kind as AttachKind) ?? "other", fileName: String(r.file_name ?? ""), filePath: String(r.file_path ?? ""), mime: r.mime_type == null ? null : String(r.mime_type), size: r.size_bytes == null ? null : Number(r.size_bytes), createdAt: String(r.created_at ?? ""), uploadedBy: r.uploaded_by == null ? null : String(r.uploaded_by) };
}
