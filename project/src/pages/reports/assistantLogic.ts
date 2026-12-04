// =============================================================
// assistantLogic.ts — أدوات مشتركة لمساعد منشئ التقارير (محلي بالكامل، بلا خدمة خارجية).
// كل رد يمر عبر normalizeCfg: أي حقل أو نوع غير معروف يُصلَح أو يُرفض.
// =============================================================
import { normalizeCfg, type Cfg, type Field } from "./builderLogic";

export type SrcLite = { id: string; en: string; ar: string; fields: Field[] };
export const ASSISTANT_RANGES = ["month", "prev_month", "quarter", "year", "last_year"] as const;
export type AssistantRange = (typeof ASSISTANT_RANGES)[number];
export type AssistantReply = { cfg: Cfg; range: AssistantRange | null; explanation: string };
export const MAX_QUESTION = 300;

export function cleanQuestion(q: string): string { return q.replace(/\s+/g, " ").trim().slice(0, MAX_QUESTION); }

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
