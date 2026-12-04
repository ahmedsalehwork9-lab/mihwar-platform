// =============================================================
// assistantApi.ts — استدعاء Edge Function «report-assistant» (مقترحة، غير منشورة بعد). يُرسل السؤال ومخطط الحقول فقط.
// الجلسة تُرسَل تلقائيًا من عميل supabase؛ لا مفاتيح في الواجهة.
// =============================================================
import { supabase } from "../lib/supabase";
import { SOURCES } from "./builderSources";
import { buildSchema, cleanQuestion, parseEnvelope, sanitizeReply, type AssistantReply } from "./assistantLogic";

export type AskResult = { ok: true; reply: AssistantReply } | { ok: false; code: "EMPTY" | "NOT_DEPLOYED" | "OFFLINE" | "BAD_REPLY" | "ERROR"; message?: string };

export async function askAssistant(question: string, lang: "ar" | "en"): Promise<AskResult> {
  const q = cleanQuestion(question);
  if (!q) return { ok: false, code: "EMPTY" };
  if (typeof navigator !== "undefined" && !navigator.onLine) return { ok: false, code: "OFFLINE" };
  const { data, error } = await supabase.functions.invoke("report-assistant", { body: { question: q, lang, schema: buildSchema(SOURCES) } });
  if (error) {
    const m = String((error as { message?: string }).message ?? "");
    const status = (error as { context?: { status?: number } }).context?.status;
    if (status === 404 || /not found|404|Failed to send a request/i.test(m)) return { ok: false, code: "NOT_DEPLOYED" };
    return { ok: false, code: "ERROR", message: m };
  }
  const reply = sanitizeReply(parseEnvelope(data), SOURCES);
  return reply ? { ok: true, reply } : { ok: false, code: "BAD_REPLY" };
}
