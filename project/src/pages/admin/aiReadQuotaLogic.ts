// منطق صفحة رصيد قراءة الفواتير بالذكاء الاصطناعي (دوال نقية).
export type QuotaRow = { id: number; name: string; ai_read_quota: number; ai_read_used: number };
export type QuotaState = "closed" | "ok" | "warn" | "full";

export const quotaLeft = (r: Pick<QuotaRow, "ai_read_quota" | "ai_read_used">): number => Math.max(0, r.ai_read_quota - r.ai_read_used);
export const quotaPct = (r: Pick<QuotaRow, "ai_read_quota" | "ai_read_used">): number => (r.ai_read_quota <= 0 ? 0 : Math.min(100, Math.round((r.ai_read_used / r.ai_read_quota) * 100)));
export const quotaState = (r: Pick<QuotaRow, "ai_read_quota" | "ai_read_used">): QuotaState => r.ai_read_quota <= 0 ? "closed" : r.ai_read_used >= r.ai_read_quota ? "full" : r.ai_read_used / r.ai_read_quota >= 0.8 ? "warn" : "ok";

/** يحوّل نص الإدخال لرصيد صالح (عدد صحيح ≥ 0) أو null. يقبل الأرقام العربية. */
export function parseQuota(input: string): number | null {
  const s = input.trim().replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));
  if (!/^\d{1,6}$/.test(s)) return null;
  return Number(s);
}
