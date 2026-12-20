// zatca-issue — توقيع الفاتورة وإبلاغ هيئة الزكاة من جهة الخادم. المفتاح الخاص يُقرأ من Vault فقط ولا يخرج من هنا.
// لا يُنشر قبل الحزمة 6: هناك يُبنى محتوى الفاتورة من صف الفاتورة في القاعدة، لا من جسم الطلب.
import { createClient } from "npm:@supabase/supabase-js@2";
import { nobleSigner } from "../_shared/zatca/noble-signer.ts";
import { BASE_URL, issue, retryReport, type DocRow, type IssueDeps, type UnitRow } from "../_shared/zatca/issue-core.ts";

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, "content-type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "method" }, 405);
  const url = Deno.env.get("SUPABASE_URL")!;
  const auth = req.headers.get("Authorization") ?? "";
  if (!auth.startsWith("Bearer ")) return json({ error: "unauthenticated" }, 401);

  // عميل بصلاحيات المستخدم: يقرأ الوحدة عبر RLS، فمن لا يرى الوحدة لا يصدر منها.
  const asUser = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

  let body: { action?: string; unitId?: number; docType?: "invoice" | "credit" | "debit"; sourceTable?: string; sourceId?: number; input?: never; docId?: number };
  try { body = await req.json(); } catch { return json({ error: "bad json" }, 400); }
  if (!Number.isInteger(body.unitId)) return json({ error: "unitId required" }, 400);

  const { data: visible } = await asUser.from("zatca_units").select("id").eq("id", body.unitId!).maybeSingle();
  if (!visible) return json({ error: "forbidden" }, 403);

  const deps: IssueDeps = {
    getUnit: async (id) => {
      const { data, error } = await admin.from("zatca_units").select("*").eq("id", id).maybeSingle();
      if (error) throw new Error(error.message);
      return data as UnitRow | null;
    },
    findDocBySource: async (t, i) => {
      const { data } = await admin.from("zatca_documents").select("id,icv,uuid,invoice_hash,qr,xml,status").eq("source_table", t).eq("source_id", i).maybeSingle();
      return data as DocRow | null;
    },
    getSecret: async (id) => {
      const { data, error } = await admin.rpc("zatca_vault_get", { p_id: id });
      if (error || typeof data !== "string") throw new Error("vault: " + (error?.message ?? "empty"));
      return data;
    },
    makeSigner: nobleSigner,
    commit: async (unitId, expected, doc) => {
      const { data, error } = await admin.rpc("zatca_commit", { p_unit: unitId, p_expected_icv: expected, p_doc: doc });
      if (error) throw Object.assign(new Error(error.message), { code: error.code });
      return data as number;
    },
    markResult: async (docId, status, response, retry) => {
      const { error } = await admin.rpc("zatca_mark_result", { p_doc: docId, p_status: status, p_response: response ?? null, p_retry_minutes: retry ?? null });
      if (error) throw new Error(error.message);
    },
    report: async (env, authBasic, payload, clearance) => {
      const r = await fetch(`${BASE_URL[env]}/invoices/reporting/single`, {
        method: "POST",
        headers: { "content-type": "application/json", "Accept-Version": "V2", "Accept-Language": "en", "Clearance-Status": clearance ? "1" : "0", Authorization: "Basic " + authBasic },
        body: payload,
      });
      const text = await r.text();
      let b: unknown = text; try { b = JSON.parse(text); } catch { /* نص عادي */ }
      return { http: r.status, body: b };
    },
    now: () => new Date(),
  };

  try {
    if (body.action === "retry") {
      const { data: doc } = await admin.from("zatca_documents").select("id,icv,uuid,invoice_hash,qr,xml,status,unit_id").eq("id", body.docId ?? -1).eq("unit_id", body.unitId!).maybeSingle();
      if (!doc || !["signed", "error"].includes(doc.status)) return json({ error: "nothing to retry" }, 409);
      const unit = await deps.getUnit(body.unitId!);
      return json({ status: await retryReport(deps, unit!, doc as DocRow) });
    }
    if (body.action === "issue") {
      if (!body.docType || !body.sourceTable || !Number.isInteger(body.sourceId) || !body.input) return json({ error: "bad request" }, 400);
      return json(await issue(deps, { unitId: body.unitId!, docType: body.docType, sourceTable: body.sourceTable, sourceId: body.sourceId!, input: body.input }));
    }
    return json({ error: "unknown action" }, 400);
  } catch (e) {
    const m = String((e as Error)?.message ?? e);
    return json({ error: m }, /ZATCA_UNSUPPORTED|INVALID_INPUT/.test(m) ? 422 : /NOT_ACTIVE|NOT_FOUND/.test(m) ? 409 : 500);
  }
});
