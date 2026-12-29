// invoice-extract — قراءة فاتورة مورد (PDF/صورة) بالذكاء الاصطناعي من جهة الخادم.
// المفتاح من Deno.env INVOICE_AI_KEY فقط (لا يصل للمتصفح). الملف لا يُخزَّن ولا يُسجَّل؛ الناتج مسودة يراجعها المستخدم.
// الجسم: { organizationId, fileBase64, mimeType }. التحقق: جلسة صالحة + المنشأة ظاهرة للمستخدم عبر RLS.
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, "content-type": "application/json" } });
const MAX_BASE64 = Math.ceil(10 * 1024 * 1024 * 4 / 3); // 10 ميجابايت للملف الأصلي
const MIMES = new Set(["application/pdf", "image/png", "image/jpeg", "image/webp", "image/gif"]);

const PROMPT = `اقرأ فاتورة المشتريات المرفقة (أول 5 صفحات فقط) وأعد كائن JSON واحدًا فقط بلا أي شرح بالشكل:
{"supplier":"","vat_number":"","invoice_no":"","date":"YYYY-MM-DD","currency":"","items":[{"code":"","description":"","qty":0,"unit_price":0,"discount":0,"taxable":0}],"subtotal":0,"vat":0,"total":0,"paid":"cash|credit|unknown","confidence":0}
supplier = اسم البائع (لا المشتري)، vat_number = الرقم الضريبي للبائع. subtotal = الإجمالي قبل الضريبة، vat = قيمة الضريبة، total = الإجمالي النهائي، taxable = صافي البند الخاضع للضريبة. code = رقم/كود الصنف المطبوع في سطر البند كما هو بلا تعديل (مثل 8-98095588-CH)، وإن لم يوجد فاتركه فارغًا. confidence من 0 إلى 1.
استخدم أرقامًا إنجليزية بلا فواصل آلاف. لا تخمّن قيمة غير ظاهرة: اترك الحقل فارغًا أو 0. إن كان المستند إيصال تحويل بنكي فأعد items فارغة.`;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "method" }, 405);
  const auth = req.headers.get("Authorization") ?? "";
  if (!auth.startsWith("Bearer ")) return json({ error: "unauthenticated" }, 401);
  const aiKey = Deno.env.get("INVOICE_AI_KEY");
  if (!aiKey) return json({ error: "ai_not_configured", message: "قراءة الفواتير بالذكاء الاصطناعي غير مفعّلة على الخادم (INVOICE_AI_KEY غير مضبوط)." }, 503);

  let body: { organizationId?: number; fileBase64?: string; mimeType?: string };
  try { body = await req.json(); } catch { return json({ error: "bad json" }, 400); }
  if (!Number.isInteger(body.organizationId)) return json({ error: "organizationId required" }, 400);
  if (!body.mimeType || !MIMES.has(body.mimeType)) return json({ error: "type" }, 415);
  if (!body.fileBase64 || typeof body.fileBase64 !== "string") return json({ error: "file required" }, 400);
  if (body.fileBase64.length > MAX_BASE64) return json({ error: "too_big" }, 413);

  // عميل بصلاحيات المستخدم: من لا يرى المنشأة (RLS) لا يستعمل القراءة.
  const asUser = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const { data: u } = await asUser.auth.getUser();
  if (!u?.user) return json({ error: "unauthenticated" }, 401);
  const { data: org } = await asUser.from("organizations").select("id").eq("id", body.organizationId!).maybeSingle();
  if (!org) return json({ error: "forbidden" }, 403);

  // رصيد المنشأة: حجز قراءة ذرّيًا قبل الاستدعاء (service_role من بيئة الخادم فقط). فشل التحقق = منع (لا قراءة بلا عدّ).
  const svc = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const { data: rs, error: re } = await svc.rpc("ai_read_reserve", { p_org: body.organizationId });
  if (re || !rs) return json({ error: "quota_check_failed" }, 500);
  const q = rs as { ok: boolean; quota: number; used: number };
  if (!q.ok) return json({ error: "quota_exceeded", quota: q.quota, used: q.used }, 402);

  const isPdf = body.mimeType === "application/pdf";
  const block = isPdf ? { type: "document", source: { type: "base64", media_type: "application/pdf", data: body.fileBase64 } } : { type: "image", source: { type: "base64", media_type: body.mimeType, data: body.fileBase64 } };
  let r: Response;
  try {
    r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": aiKey, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({ model: Deno.env.get("INVOICE_AI_MODEL") || "claude-haiku-5-5", max_tokens: 8192, messages: [{ role: "user", content: [block, { type: "text", text: PROMPT }] }] }),
    });
  } catch { await svc.rpc("ai_read_refund", { p_org: body.organizationId }); return json({ error: "network" }, 502); } // لم يصل الطلب للخدمة: يُسترجع الحجز
  if (r.status === 429) return json({ error: "rate", quota: q.quota, used: q.used }, 429);
  if (!r.ok) return json({ error: "api", status: r.status, quota: q.quota, used: q.used }, 502);
  const j = (await r.json()) as { content?: { type: string; text?: string }[] };
  return json({ text: (j.content ?? []).filter((c) => c.type === "text").map((c) => c.text ?? "").join("\n"), quota: q.quota, used: q.used });
});
