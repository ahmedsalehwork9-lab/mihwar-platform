// =============================================================
// invoiceReadApi.ts — قراءة الفاتورة عبر Claude بمفتاح المستخدم نفسه (التكلفة على حسابه لا على المنصة).
// المفتاح يُحفظ على جهاز المستخدم فقط (localStorage) ويُرسل مباشرة إلى api.anthropic.com؛ لا يمر بخوادمنا ولا يُخزَّن في القاعدة.
// =============================================================
const KEY = "mihwar_claude_key";
const MODEL = "claude-sonnet-5-5";
export const MAX_BYTES = 8 * 1024 * 1024;

export const getKey = (): string => { try { return localStorage.getItem(KEY) ?? ""; } catch { return ""; } };
export const setKey = (v: string): void => { try { if (v.trim()) localStorage.setItem(KEY, v.trim()); else localStorage.removeItem(KEY); } catch { /* التخزين غير متاح */ } };

const toBase64 = (f: File): Promise<string> => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(",")[1] ?? ""); r.onerror = () => rej(new Error("READ")); r.readAsDataURL(f); });

const PROMPT = `اقرأ فاتورة المشتريات المرفقة وأعد كائن JSON واحدًا فقط بدون أي شرح بالشكل:
{"supplier":"اسم المورد","invoice_no":"رقم فاتورة المورد","date":"YYYY-MM-DD","description":"وصف مختصر للمشتريات","subtotal":0,"vat":0,"total":0,"paid":"cash|credit|unknown"}
subtotal = الإجمالي قبل الضريبة، vat = قيمة الضريبة، total = الإجمالي النهائي. استخدم أرقامًا إنجليزية وبدون فواصل آلاف. اترك الحقل فارغًا أو 0 إن لم يظهر. لا تخمّن.`;

export type CallError = "NO_KEY" | "TOO_BIG" | "TYPE" | "AUTH" | "RATE" | "NETWORK" | "API";

export async function readInvoiceFile(file: File, apiKey: string): Promise<{ text: string; error: null } | { text: ""; error: CallError }> {
  if (!apiKey.trim()) return { text: "", error: "NO_KEY" };
  if (file.size > MAX_BYTES) return { text: "", error: "TOO_BIG" };
  const isPdf = file.type === "application/pdf"; const isImg = /^image\/(png|jpe?g|webp|gif)$/.test(file.type);
  if (!isPdf && !isImg) return { text: "", error: "TYPE" };
  try {
    const data = await toBase64(file);
    const block = isPdf ? { type: "document", source: { type: "base64", media_type: "application/pdf", data } } : { type: "image", source: { type: "base64", media_type: file.type, data } };
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": apiKey.trim(), "anthropic-version": "2023-06-01", "anthropic-dangerous-direct-browser-access": "true" },
      body: JSON.stringify({ model: MODEL, max_tokens: 800, messages: [{ role: "user", content: [block, { type: "text", text: PROMPT }] }] }),
    });
    if (r.status === 401 || r.status === 403) return { text: "", error: "AUTH" };
    if (r.status === 429) return { text: "", error: "RATE" };
    if (!r.ok) return { text: "", error: "API" };
    const j = (await r.json()) as { content?: { type: string; text?: string }[] };
    return { text: (j.content ?? []).filter((c) => c.type === "text").map((c) => c.text ?? "").join("\n"), error: null };
  } catch { return { text: "", error: "NETWORK" }; }
}
