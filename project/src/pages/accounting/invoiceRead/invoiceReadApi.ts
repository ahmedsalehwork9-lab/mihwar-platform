// =============================================================
// invoiceReadApi.ts — قراءة الفاتورة بالذكاء الاصطناعي عبر دالة الخادم invoice-extract.
// المفتاح على الخادم فقط (INVOICE_AI_KEY)؛ لا مفتاح في المتصفح. الناتج مسودة يراجعها المستخدم.
// =============================================================
import { supabase } from "../../lib/supabase";

export const MAX_BYTES = 7 * 1024 * 1024; // ≈10MB بعد ترميز base64
const consentKey = (orgId: number): string => `mihwar_ai_consent_org_${orgId}`;
/** موافقة المنشأة على إرسال صور الفواتير لمزوّد خارجي: مرة واحدة لكل منشأة (على هذا المتصفح). */
export const hasConsent = (orgId: number): boolean => { try { return localStorage.getItem(consentKey(orgId)) === "1"; } catch { return false; } };
export const giveConsent = (orgId: number): void => { try { localStorage.setItem(consentKey(orgId), "1"); } catch { /* التخزين غير متاح */ } };

const toBase64 = (f: File): Promise<string> => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(",")[1] ?? ""); r.onerror = () => rej(new Error("READ")); r.readAsDataURL(f); });

export type CallError = "NO_SERVER_KEY" | "TOO_BIG" | "TYPE" | "AUTH" | "RATE" | "NETWORK" | "API";

/** يحوّل حالة رد الدالة إلى رمز خطأ (نقية للاختبار). */
export function errorOfStatus(status: number | undefined, code?: string): CallError {
  if (status === 503 || code === "ai_not_configured") return "NO_SERVER_KEY";
  if (status === 413) return "TOO_BIG";
  if (status === 415) return "TYPE";
  if (status === 401 || status === 403) return "AUTH";
  if (status === 429) return "RATE";
  return status === undefined ? "NETWORK" : "API";
}

export async function readInvoiceFile(file: File, organizationId: number): Promise<{ text: string; error: null } | { text: ""; error: CallError }> {
  if (file.size > MAX_BYTES) return { text: "", error: "TOO_BIG" };
  const isPdf = file.type === "application/pdf"; const isImg = /^image\/(png|jpe?g|webp|gif)$/.test(file.type);
  if (!isPdf && !isImg) return { text: "", error: "TYPE" };
  try {
    const fileBase64 = await toBase64(file);
    const { data, error } = await supabase.functions.invoke("invoice-extract", { body: { organizationId, fileBase64, mimeType: file.type } });
    if (error) {
      const resp = (error as { context?: Response }).context;
      let code: string | undefined; try { code = (await resp?.clone().json() as { error?: string } | undefined)?.error; } catch { /* بلا جسم */ }
      return { text: "", error: errorOfStatus(resp?.status, code) };
    }
    const text = (data as { text?: string } | null)?.text;
    return typeof text === "string" ? { text, error: null } : { text: "", error: "API" };
  } catch { return { text: "", error: "NETWORK" }; }
}
