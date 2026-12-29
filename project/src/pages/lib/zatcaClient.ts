// عميل الفوترة الإلكترونية (المرحلة 2): يطلب الإصدار من الدالة الخادمية ويجلب QR الموقّع للطباعة.
// لا يوقّع ولا يحمل أي مفتاح. الأخطاء لا تُفشل البيع أبدًا: تُرجَع كحالة ليقرر المستدعي ما يُطبع.
import { supabase } from "./supabase";
import { PENDING_TEXT, pickQr, type DocLite } from "./zatcaQrLogic";
import { isSentStatus, noteSentDoc } from "./zatcaNotice";

export type ZatcaQrState =
  | { state: "off" }                                   // الفرع غير مفعّل (أو بيئة تجريبية): يُطبع QR المرحلة الأولى كما هو
  | { state: "ok"; qr: string; status: string }        // QR موقّع جاهز للطباعة
  | { state: "failed"; error: string };                // الفرع مفعّل لكن تعذّر الإصدار: لا يُطبع QR غير صالح

type Unit = { id: number; environment: "sandbox" | "simulation" | "production" };
const unitCache = new Map<number, { at: number; unit: Unit | null }>();

/** الوحدة الفعّالة للفرع (تُخزَّن دقيقة واحدة لتخفيف الطلبات). */
export async function activeUnit(branchId: number): Promise<Unit | null> {
  const hit = unitCache.get(branchId);
  if (hit && Date.now() - hit.at < 60_000) return hit.unit;
  const { data } = await supabase.from("zatca_units").select("id, environment").eq("branch_id", branchId).eq("status", "active");
  const rank = { production: 0, simulation: 1, sandbox: 2 } as const;
  const unit = ((data ?? []) as Unit[]).sort((a, b) => rank[a.environment] - rank[b.environment])[0] ?? null;
  unitCache.set(branchId, { at: Date.now(), unit });
  return unit;
}

const withTimeout = <T,>(p: Promise<T>, ms: number): Promise<T> => Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error("timeout")), ms))]);

export type ZatcaSource = "gl_sales_invoices" | "gl_sales_returns" | "gl_sales_debit_notes";

/** يضمن وجود مستند موقّع (فاتورة، أو مرتجع = إشعار دائن، أو إشعار مدين) ويصدره إن لزم، ويعيد QR للطباعة. */
export async function ensureZatcaQr(branchId: number | null | undefined, invoiceId: number, table: ZatcaSource = "gl_sales_invoices"): Promise<ZatcaQrState> {
  if (!branchId) return { state: "off" };
  try {
    const unit = await activeUnit(Number(branchId));
    if (!unit) return { state: "off" };
    const printable = unit.environment !== "sandbox"; // رمز التجربة يخص بائعًا تجريبيًا: لا يُطبع على فاتورة حقيقية
    const { data: doc } = await supabase.from("zatca_documents").select("qr, status, xml, response").eq("source_table", table).eq("source_id", invoiceId).maybeSingle();
    if (doc) {
      if (!printable) return { state: "off" };
      const p = pickQr(doc as DocLite);
      return p.kind === "ok" ? { state: "ok", qr: p.qr, status: p.status } : { state: "failed", error: PENDING_TEXT[p.reason].ar };
    }
    const { data, error } = await withTimeout(supabase.functions.invoke("zatca-issue", { body: table === "gl_sales_invoices" ? { action: "issue", unitId: unit.id, invoiceId } : { action: "issue", unitId: unit.id, sourceTable: table, sourceId: invoiceId } }), 12_000);
    if (error) throw new Error(error.message);
    const r = data as { qr?: string; status?: string; error?: string; standard?: boolean } | null;
    if (!r?.qr) throw new Error(r?.error ?? "empty response");
    // ضريبية (B2B) لم تُعتمد بعد: لا يُطبع رمزها (الرمز المعاد هو رمز البائع، وليس رمز الهيئة)
    if (printable && r.standard && r.status !== "cleared") return { state: "failed", error: PENDING_TEXT[r.status === "rejected" ? "rejected" : "not_cleared"].ar };
    if (printable && isSentStatus(r.status)) noteSentDoc(table, invoiceId);   // إشعار «تم إرسال الفاتورة للهيئة» مرة واحدة لكل مستند
    return printable ? { state: "ok", qr: r.qr, status: r.status ?? "signed" } : { state: "off" };
  } catch (e) {
    const unit = await activeUnit(Number(branchId)).catch(() => null);
    return unit && unit.environment !== "sandbox" ? { state: "failed", error: e instanceof Error ? e.message : String(e) } : { state: "off" };
  }
}

/** ردّ المُكنِّس كما تعيده الدالة الخادمية. */
export type SweepResult = {
  retried: { reported: number; rejected: number; error: number };
  issued: { table: string; id: number; status: string }[];
  skipped: { table: string; id: number; reason: string }[];
  failed: { table: string; id: number; reason: string }[];
  remaining: number;
};
export type SweepCount = { dryRun: true; stuck: number; retryDue: number; toIssue: number };

async function sweepCall<T>(unitId: number, extra: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke("zatca-issue", { body: { action: "sweep", unitId, ...extra } });
  if (error) {
    let text = error.message;
    try { const j = await (error as unknown as { context?: Response }).context?.json(); if (j?.error) text = String(j.error); } catch { /* تجاهل */ }
    throw new Error(text);
  }
  const d = data as (T & { error?: string }) | null;
  if (!d || (d as { error?: string }).error) throw new Error((d as { error?: string } | null)?.error ?? "empty response");
  return d;
}
/** عدّ فقط (بلا إصدار ولا إرسال): كم مستندًا ينتظر. */
export const zatcaPendingCount = (unitId: number): Promise<SweepCount> => sweepCall<SweepCount>(unitId, { dryRun: true });
/** يعيد إرسال المتعثّر ويصدر ما لم يُصدَر (دفعة محدودة). */
export const zatcaSweep = (unitId: number): Promise<SweepResult> => sweepCall<SweepResult>(unitId, {});
