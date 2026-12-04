// =============================================================
// مقترح (غير منشور): Edge Function «report-assistant» — يحوّل سؤالًا حرًا إلى إعداد تقرير لمنشئ التقارير.
// • يتطلب مستخدمًا مسجّل الدخول (verify_jwt = true الافتراضي + تحقق صريح من الجلسة).
// • يستقبل السؤال ومخطط الحقول فقط — لا بيانات الشركة. الرد JSON صغير يُتحقق منه في الواجهة (normalizeCfg).
// • المفتاح يُخزَّن كـ secret (ANTHROPIC_API_KEY) داخل Supabase فقط؛ لا يوجد مفتاح في الواجهة ولا Service Role.
// النشر (بعد موافقتك): supabase secrets set ANTHROPIC_API_KEY=... ثم supabase functions deploy report-assistant
// =============================================================
import { createClient } from "npm:@supabase/supabase-js@2";

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Content-Type": "application/json" };
const MODEL = "claude-haiku-5-5";
const RANGES = ["month", "prev_month", "quarter", "year", "last_year"];
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: CORS });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "method" }, 405);

  const auth = req.headers.get("Authorization") ?? "";
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } } });
  const { data: u } = await sb.auth.getUser();
  if (!u?.user) return json({ error: "auth" }, 401);

  const key = Deno.env.get("ANTHROPIC_API_KEY");
  if (!key) return json({ error: "not configured" }, 503);

  let body: { question?: string; lang?: string; schema?: unknown };
  try { body = await req.json(); } catch { return json({ error: "bad json" }, 400); }
  const question = String(body.question ?? "").slice(0, 300).trim();
  const schema = JSON.stringify(body.schema ?? []).slice(0, 12000);
  if (!question) return json({ error: "empty" }, 400);

  const system = `You configure a report builder. Reply with ONE JSON object only, no prose, no markdown.
Allowed shape: {"cfg":{"srcId":string,"chart":"kpi|table|bar|column|line|area|pie|donut|scatter","dim":string,"meas":string,"agg":"SUM|COUNT|AVG|MIN|MAX","dateGroup":"day|month|year","topN":number,"sortDir":"desc|asc","title":string},"range":"${RANGES.join("|")}"|null,"explanation":string}
Rules: use ONLY srcId/field keys that appear in the schema. "dim" must be a non-measure field key (or "" for kpi); "meas" must be a measure field key or "__count" for counting rows. Use a date field with dateGroup for trends over time (line/area). Keep title short. "explanation" is one short sentence in ${body.lang === "en" ? "English" : "Arabic"}. If the question cannot be answered with the schema, still return the closest valid config.
Schema: ${schema}`;

  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: MODEL, max_tokens: 400, system, messages: [{ role: "user", content: question }] }),
  });
  if (!r.ok) return json({ error: "upstream", status: r.status }, 502);
  const out = await r.json();
  const text = (out?.content ?? []).map((c: { text?: string }) => c.text ?? "").join("");
  return json({ text });
});
