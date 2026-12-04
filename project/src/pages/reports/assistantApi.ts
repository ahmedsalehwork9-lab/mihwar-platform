// =============================================================
// assistantApi.ts — مساعد التقارير المحلي (بلا شبكة ولا تكلفة): يحوّل السؤال إلى إعداد تقرير داخل المتصفح.
// =============================================================
import { SOURCES } from "./builderSources";
import { cleanQuestion, type AssistantReply } from "./assistantLogic";
import { parseQuestion } from "./localAssistant";

export type AskResult = { ok: true; reply: AssistantReply } | { ok: false; code: "EMPTY" | "NOT_UNDERSTOOD" };

export async function askAssistant(question: string, lang: "ar" | "en"): Promise<AskResult> {
  if (!cleanQuestion(question)) return { ok: false, code: "EMPTY" };
  const reply = parseQuestion(question, SOURCES, lang);
  return reply ? { ok: true, reply } : { ok: false, code: "NOT_UNDERSTOOD" };
}
