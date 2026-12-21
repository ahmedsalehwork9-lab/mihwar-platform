// منطق نقي للمُكنِّس: ما يُعاد إرساله وما لم يُصدَر بعد. بلا شبكة ولا قاعدة بيانات، فيُختبر مباشرة.
export const SOURCE_ORDER = ["gl_sales_invoices", "gl_sales_returns", "gl_sales_debit_notes"] as const;
export type SourceTable = (typeof SOURCE_ORDER)[number];
export type Candidate = { table: SourceTable; id: number };
export type StuckDoc = { id: number; icv: number; status: string; next_attempt_at: string | null };

/** المستندات المحفوظة (signed/error) التي حان موعد إعادة إرسالها، بترتيب ICV. المرفوضة لا تُعاد تلقائيًا. */
export function dueForRetry<T extends StuckDoc>(docs: T[], now: Date, limit: number): T[] {
  return docs
    .filter((d) => (d.status === "signed" || d.status === "error") && (!d.next_attempt_at || new Date(d.next_attempt_at).getTime() <= now.getTime()))
    .sort((a, b) => a.icv - b.icv)
    .slice(0, Math.max(0, limit));
}

/** مستندات مرحّلة لم يُنشأ لها سجل زكاة: الفواتير أولًا (الإشعار يشير لفاتورته الأصلية) ثم الأقدم فالأحدث. */
export function pickMissing(candidates: Candidate[], issued: Candidate[], limit: number): Candidate[] {
  const done = new Set(issued.map((c) => `${c.table}:${c.id}`));
  const rank = (t: SourceTable) => SOURCE_ORDER.indexOf(t);
  return candidates
    .filter((c) => !done.has(`${c.table}:${c.id}`))
    .sort((a, b) => rank(a.table) - rank(b.table) || a.id - b.id)
    .slice(0, Math.max(0, limit));
}

/** أخطاء تعني أن المستند لا يُدعم بعد (لا خلل مؤقت): يُتخطى مع ذكر السبب ولا يوقف الباقي. */
export const isSkippable = (msg: string): boolean => /ZATCA_UNSUPPORTED|ZATCA_INVALID_INPUT|ZATCA_RECONCILE/.test(msg);

export const clampLimit = (n: unknown, def = 15, max = 30): number => {
  const v = Number(n);
  return Number.isFinite(v) && v >= 1 ? Math.min(Math.floor(v), max) : def;
};
