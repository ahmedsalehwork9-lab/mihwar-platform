// =============================================================
// assistantLogic.ts — منطق نقي لمساعد منشئ التقارير: وصف المخطط للنموذج (بلا بيانات) + تحقق صارم من ردّه.
// الرد يمر دائمًا عبر normalizeCfg: أي حقل أو نوع غير معروف يُصلَح أو يُرفض، فلا يستطيع النموذج كسر الصفحة.
// =============================================================
import { normalizeCfg, type Cfg, type Field } from "./builderLogic";

export type SrcLite = { id: string; en: string; ar: string; fields: Field[] };
export const ASSISTANT_RANGES = ["month", "prev_month", "quarter", "year", "last_year"] as const;
export type AssistantRange = (typeof ASSISTANT_RANGES)[number];
export type AssistantReply = { cfg: Cfg; range: AssistantRange | null; explanation: string };
export const MAX_QUESTION = 300;

/** مخطط مختصر يُرسل للنموذج: أسماء المصادر والحقول وأنواعها فقط — لا صفوف بيانات. */
export function buildSchema(srcs: SrcLite[]): { id: string; label: string; fields: { key: string; label: string; type: string; measure: boolean }[] }[] {
  return srcs.map((s) => ({ id: s.id, label: `${s.en} / ${s.ar}`, fields: s.fields.map((f) => ({ key: f.key, label: `${f.en} / ${f.ar}`, type: f.type, measure: !!f.measure })) }));
}

export function cleanQuestion(q: string): string { return q.replace(/\s+/g, " ").trim().slice(0, MAX_QUESTION); }

/** يستخرج أول كائن JSON من نص النموذج (يتحمل أسوار ```json). */
export function extractJson(text: string): unknown {
  const t = text.trim(); const start = t.indexOf("{"); const end = t.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try { return JSON.parse(t.slice(start, end + 1)); } catch { return null; }
}

export function sanitizeReply(raw: unknown, srcs: SrcLite[]): AssistantReply | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const body = (r.cfg && typeof r.cfg === "object" ? r.cfg : r) as Record<string, unknown>;
  const cfg = normalizeCfg(body, srcs);
  if (!cfg) return null;
  const range = ASSISTANT_RANGES.includes(r.range as AssistantRange) ? (r.range as AssistantRange) : null;
  const explanation = typeof r.explanation === "string" ? r.explanation.slice(0, 300) : "";
  return { cfg, range, explanation };
}

/** رد الدالة: إما نص JSON، أو {text}، أو الكائن نفسه. */
export function parseEnvelope(data: unknown): unknown {
  if (typeof data === "string") return extractJson(data);
  if (data && typeof data === "object" && typeof (data as { text?: unknown }).text === "string") return extractJson((data as { text: string }).text);
  return data;
}
