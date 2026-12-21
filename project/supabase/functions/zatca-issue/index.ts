// zatca-issue — توقيع الفاتورة وإبلاغ هيئة الزكاة من جهة الخادم. المفتاح الخاص يُقرأ من Vault فقط ولا يخرج من هنا.
// محتوى الفاتورة يُبنى هنا من صف gl_sales_invoices (map-invoice.ts)، ولا يُقبل أي محتوى من جسم الطلب.
import { createClient } from "npm:@supabase/supabase-js@2";
import { nobleSigner } from "../_shared/zatca/noble-signer.ts";
import { mapDebit, mapInvoice, mapReturn, type DebitRow, type InvoiceRow, type NoteOriginal, type ReturnRow, type ShopRow } from "../_shared/zatca/map-invoice.ts";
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

  let body: { action?: string; unitId?: number; invoiceId?: number; sourceTable?: string; sourceId?: number; docId?: number };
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
      // التوافق مع الواجهة القديمة: invoiceId يعني فاتورة. وإلا sourceTable + sourceId.
      const table = body.sourceTable ?? "gl_sales_invoices";
      const sourceId = body.sourceId ?? body.invoiceId;
      if (!["gl_sales_invoices", "gl_sales_returns", "gl_sales_debit_notes"].includes(table)) return json({ error: "unsupported sourceTable" }, 400);
      if (!Number.isInteger(sourceId)) return json({ error: "sourceId required" }, 400);
      // يجب أن يرى المستخدم المستند (RLS) وأن يتبع نفس منشأة وفرع الوحدة.
      const { data: seen } = await asUser.from(table).select("id").eq("id", sourceId!).maybeSingle();
      if (!seen) return json({ error: "forbidden" }, 403);
      const unit = await deps.getUnit(body.unitId!);
      if (!unit) return json({ error: "unit not found" }, 404);
      const same = (r: { organization_id: number; branch_id: number | null }) => r.organization_id === unit.organization_id && Number(r.branch_id) === Number(unit.branch_id);
      const shopOf = async (branch: number | null) => (await admin.from("shops").select("street_name,building_number,district,postal_code,city,commercial_registration").eq("id", branch).maybeSingle()).data as ShopRow | null;

      if (table === "gl_sales_invoices") {
        const { data: inv } = await admin.from(table).select("id,organization_id,branch_id,invoice_no,invoice_year,status,tax_rate,tax_inclusive,total,payment_type,payment_method,items,issue_snapshot").eq("id", sourceId!).maybeSingle();
        if (!inv || !same(inv)) return json({ error: "document does not belong to this unit" }, 409);
        const { input } = mapInvoice(inv as InvoiceRow, await shopOf(inv.branch_id), unit.environment);
        return json(await issue(deps, { unitId: unit.id, docType: "invoice", sourceTable: table, sourceId: inv.id, input }));
      }
      const isReturn = table === "gl_sales_returns";
      const cols = isReturn
        ? "id,return_no,return_year,organization_id,branch_id,status,total,items,refund_mode,notes,issue_snapshot,original_invoice_id"
        : "id,debit_no,debit_year,organization_id,branch_id,status,total,items,reason,mode,issue_snapshot,original_invoice_id";
      const { data: note } = await admin.from(table).select(cols).eq("id", sourceId!).maybeSingle();
      // deno-lint-ignore no-explicit-any
      const n = note as any;
      if (!n || !same(n)) return json({ error: "document does not belong to this unit" }, 409);
      const { data: orig } = await admin.from("gl_sales_invoices").select("branch_id,invoice_no,invoice_year,tax_rate,tax_inclusive,organization_id").eq("id", n.original_invoice_id).maybeSingle();
      if (!orig || orig.organization_id !== unit.organization_id) return json({ error: "original invoice not found" }, 409);
      const shop = await shopOf(n.branch_id);
      const { input } = isReturn ? mapReturn(n as ReturnRow, orig as NoteOriginal, shop, unit.environment) : mapDebit(n as DebitRow, orig as NoteOriginal, shop, unit.environment);
      return json(await issue(deps, { unitId: unit.id, docType: isReturn ? "credit" : "debit", sourceTable: table, sourceId: n.id, input }));
    }
    return json({ error: "unknown action" }, 400);
  } catch (e) {
    const m = String((e as Error)?.message ?? e);
    return json({ error: m }, /ZATCA_UNSUPPORTED|INVALID_INPUT|ZATCA_RECONCILE/.test(m) ? 422 : /NOT_ACTIVE|NOT_FOUND/.test(m) ? 409 : 500);
  }
});
