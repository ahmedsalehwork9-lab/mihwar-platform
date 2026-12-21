// zatca-issue — توقيع الفاتورة وإبلاغ هيئة الزكاة من جهة الخادم. المفتاح الخاص يُقرأ من Vault فقط ولا يخرج من هنا.
// محتوى المستند يُبنى هنا من صف قاعدة البيانات (map-invoice.ts)، ولا يُقبل أي محتوى من جسم الطلب.
// الإجراءات: issue (إصدار مستند) · retry (إعادة إبلاغ مستند محفوظ) · sweep (إعادة إرسال المتعثّر + إصدار ما لم يُصدَر).
import { createClient } from "npm:@supabase/supabase-js@2";
import { nobleSigner } from "../_shared/zatca/noble-signer.ts";
import { mapDebit, mapInvoice, mapReturn, type DebitRow, type InvoiceRow, type NoteOriginal, type PartyRow, type ReturnRow, type ShopRow } from "../_shared/zatca/map-invoice.ts";
import { BASE_URL, issue, retryReport, type DocRow, type IssueDeps, type IssueResult, type UnitRow } from "../_shared/zatca/issue-core.ts";
import { idFromXml } from "../_shared/zatca/doc-number.ts";
import { SOURCE_ORDER, clampLimit, dueForRetry, isSkippable, pickMissing, type Candidate, type SourceTable } from "../_shared/zatca/sweep-core.ts";

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, "content-type": "application/json" } });

/** رفض بحالة HTTP محددة (يُحوَّل إلى رد JSON في الأعلى). */
class Reject extends Error { constructor(public status: number, msg: string) { super(msg); } }

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "method" }, 405);
  const url = Deno.env.get("SUPABASE_URL")!;
  const auth = req.headers.get("Authorization") ?? "";
  if (!auth.startsWith("Bearer ")) return json({ error: "unauthenticated" }, 401);

  // عميل بصلاحيات المستخدم: يقرأ الوحدة عبر RLS، فمن لا يرى الوحدة لا يصدر منها.
  const asUser = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

  let body: { action?: string; unitId?: number; invoiceId?: number; sourceTable?: string; sourceId?: number; docId?: number; limit?: number; dryRun?: boolean };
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
      const { data } = await admin.from("zatca_documents").select("id,icv,uuid,invoice_hash,qr,xml,status,response").eq("source_table", t).eq("source_id", i).maybeSingle();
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
      const r = await fetch(`${BASE_URL[env]}/invoices/${clearance ? "clearance" : "reporting"}/single`, {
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

  const shopOf = async (branch: number | null): Promise<ShopRow | null> => {
    const { data } = await admin.from("shops").select("street_name,building_number,district,postal_code,city,commercial_registration,print_prefs").eq("id", branch).maybeSingle();
    if (!data) return null;
    const { print_prefs, ...rest } = data as ShopRow & { print_prefs?: { invPrefix?: string } | null };
    return { ...rest, invPrefix: print_prefs?.invPrefix ?? null };
  };

  /** صف العميل الحي لإكمال عنوان المشتري الناقص في اللقطة (لا يُستعمل إلا لمن له رقم ضريبي). */
  const partyOf = async (orgId: number, snap: InvoiceRow["issue_snapshot"]): Promise<PartyRow | null> => {
    const id = Number(snap?.buyer?.party_id);
    if (!Number.isInteger(id) || id <= 0) return null;
    const { data } = await admin.from("gl_parties").select("name,tax_number,street_name,building_number,district,city,postal_code").eq("id", id).eq("organization_id", orgId).maybeSingle();
    return data as PartyRow | null;
  };

  /** يبني مستندًا واحدًا من صفه ويصدره. يفترض أن الوحدة فعّالة وأن الاستدعاء تحقق من الصلاحية. */
  async function issueSource(table: SourceTable, sourceId: number, unit: UnitRow): Promise<IssueResult> {
    const same = (r: { organization_id: number; branch_id: number | null }) => r.organization_id === unit.organization_id && Number(r.branch_id) === Number(unit.branch_id);
    if (table === "gl_sales_invoices") {
      const { data: inv } = await admin.from(table).select("id,organization_id,branch_id,invoice_no,invoice_year,status,tax_rate,tax_inclusive,total,payment_type,payment_method,items,issue_snapshot").eq("id", sourceId).maybeSingle();
      if (!inv || !same(inv)) throw new Reject(409, "document does not belong to this unit");
      const { input } = mapInvoice(inv as InvoiceRow, await shopOf(inv.branch_id), unit.environment, await partyOf(unit.organization_id, (inv as InvoiceRow).issue_snapshot));
      return await issue(deps, { unitId: unit.id, docType: "invoice", sourceTable: table, sourceId: inv.id, input });
    }
    const isReturn = table === "gl_sales_returns";
    const cols = isReturn
      ? "id,return_no,return_year,organization_id,branch_id,status,total,items,refund_mode,notes,issue_snapshot,original_invoice_id"
      : "id,debit_no,debit_year,organization_id,branch_id,status,total,items,reason,mode,issue_snapshot,original_invoice_id";
    const { data: note } = await admin.from(table).select(cols).eq("id", sourceId).maybeSingle();
    // deno-lint-ignore no-explicit-any
    const n = note as any;
    if (!n || !same(n)) throw new Reject(409, "document does not belong to this unit");
    const { data: orig } = await admin.from("gl_sales_invoices").select("branch_id,invoice_no,invoice_year,tax_rate,tax_inclusive,organization_id").eq("id", n.original_invoice_id).maybeSingle();
    if (!orig || orig.organization_id !== unit.organization_id) throw new Reject(409, "original invoice not found");
    const shop = await shopOf(n.branch_id);
    // رقم الفاتورة الأصلية كما كُتب في XML عند إصدارها (إن كانت مُصدَرة)، وإلا يُحسب بنفس القاعدة
    const { data: origDoc } = await admin.from("zatca_documents").select("xml").eq("source_table", "gl_sales_invoices").eq("source_id", n.original_invoice_id).maybeSingle();
    (orig as NoteOriginal).issuedNumber = origDoc?.xml ? idFromXml(origDoc.xml) : null;
    const party = await partyOf(unit.organization_id, n.issue_snapshot);
    const { input } = isReturn ? mapReturn(n as ReturnRow, orig as NoteOriginal, shop, unit.environment, party) : mapDebit(n as DebitRow, orig as NoteOriginal, shop, unit.environment, party);
    return await issue(deps, { unitId: unit.id, docType: isReturn ? "credit" : "debit", sourceTable: table, sourceId: n.id, input });
  }

  try {
    if (body.action === "retry") {
      const { data: doc } = await admin.from("zatca_documents").select("id,icv,uuid,invoice_hash,qr,xml,status,unit_id").eq("id", body.docId ?? -1).eq("unit_id", body.unitId!).maybeSingle();
      if (!doc || !["signed", "error"].includes(doc.status)) return json({ error: "nothing to retry" }, 409);
      const unit = await deps.getUnit(body.unitId!);
      return json({ status: await retryReport(deps, unit!, doc as DocRow) });
    }

    if (body.action === "issue") {
      // التوافق مع الواجهة القديمة: invoiceId يعني فاتورة. وإلا sourceTable + sourceId.
      const table = (body.sourceTable ?? "gl_sales_invoices") as SourceTable;
      const sourceId = body.sourceId ?? body.invoiceId;
      if (!(SOURCE_ORDER as readonly string[]).includes(table)) return json({ error: "unsupported sourceTable" }, 400);
      if (!Number.isInteger(sourceId)) return json({ error: "sourceId required" }, 400);
      // يجب أن يرى المستخدم المستند (RLS) وأن يتبع نفس منشأة وفرع الوحدة.
      const { data: seen } = await asUser.from(table).select("id").eq("id", sourceId!).maybeSingle();
      if (!seen) return json({ error: "forbidden" }, 403);
      const unit = await deps.getUnit(body.unitId!);
      if (!unit) return json({ error: "unit not found" }, 404);
      return json(await issueSource(table, sourceId!, unit));
    }

    if (body.action === "sweep") {
      const unit = await deps.getUnit(body.unitId!);
      if (!unit) return json({ error: "unit not found" }, 404);
      if (unit.status !== "active") return json({ error: "ZATCA_UNIT_NOT_ACTIVE" }, 409);
      const limit = clampLimit(body.limit);
      const now = new Date();

      // 1) المتعثّر: موقّع ومحفوظ ولم يُبلَّغ (انقطاع/خطأ مؤقت). يُعاد إرساله كما هو دون إعادة توقيع.
      const { data: stuckRows } = await admin.from("zatca_documents").select("id,icv,uuid,invoice_hash,qr,xml,status,next_attempt_at").eq("unit_id", unit.id).in("status", ["signed", "error"]).order("icv").limit(200);
      const stuck = (stuckRows ?? []) as (DocRow & { next_attempt_at: string | null })[];
      const due = dueForRetry(stuck, now, limit);

      // 2) ما لم يُصدَر: مستندات مرحّلة بعد تفعيل الوحدة بلا سجل زكاة (بيع غير متصل/آجل لم يُطبع). لا تُلمس التجريبية ولا ما قبل التفعيل.
      const candidates: Candidate[] = [];
      const issued: Candidate[] = [];
      if (unit.environment !== "sandbox" && unit.activated_at) {
        for (const table of SOURCE_ORDER) {
          const { data: rows } = await admin.from(table).select("id").eq("organization_id", unit.organization_id).eq("branch_id", unit.branch_id).eq("status", "posted").gte("created_at", unit.activated_at).order("id").limit(200);
          const ids = (rows ?? []).map((r: { id: number }) => r.id);
          candidates.push(...ids.map((id: number) => ({ table, id })));
          if (ids.length) {
            const { data: have } = await admin.from("zatca_documents").select("source_id").eq("source_table", table).in("source_id", ids);
            issued.push(...(have ?? []).map((r: { source_id: number }) => ({ table, id: Number(r.source_id) })));
          }
        }
      }
      const missingAll = pickMissing(candidates, issued, 100000);
      const missing = missingAll.slice(0, limit);

      if (body.dryRun) return json({ dryRun: true, stuck: stuck.length, retryDue: due.length, toIssue: missingAll.length });

      const retried = { reported: 0, rejected: 0, error: 0 };
      for (const d of due) {
        try {
          const st = await retryReport(deps, unit, d);
          if (st === "reported" || st === "cleared") retried.reported++; else if (st === "rejected") retried.rejected++; else retried.error++;
        } catch { retried.error++; }
      }

      const issuedNow: { table: string; id: number; status: string }[] = [];
      const skipped: { table: string; id: number; reason: string }[] = [];
      const failed: { table: string; id: number; reason: string }[] = [];
      for (const c of missing) {
        try {
          const r = await issueSource(c.table, c.id, unit);
          issuedNow.push({ table: c.table, id: c.id, status: r.status });
        } catch (e) {
          const m = String((e as Error)?.message ?? e);
          (isSkippable(m) ? skipped : failed).push({ table: c.table, id: c.id, reason: m.slice(0, 200) });
        }
      }
      return json({ retried, issued: issuedNow, skipped, failed, remaining: Math.max(0, missingAll.length - missing.length) + Math.max(0, stuck.length - due.length) });
    }

    return json({ error: "unknown action" }, 400);
  } catch (e) {
    if (e instanceof Reject) return json({ error: e.message }, e.status);
    const m = String((e as Error)?.message ?? e);
    return json({ error: m }, /ZATCA_UNSUPPORTED|INVALID_INPUT|ZATCA_RECONCILE/.test(m) ? 422 : /NOT_ACTIVE|NOT_FOUND/.test(m) ? 409 : 500);
  }
});
