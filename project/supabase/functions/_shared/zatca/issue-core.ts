// منطق الإصدار الصرف (بلا اتصال مباشر بشيء): كل الاعتماديات تُحقن، فيُختبر بلا قاعدة بيانات ولا شبكة.
import { b64ToBytes, bytesToB64, parseEcPrivateKey } from "./der.ts";
import type { ZatcaInvoiceInput } from "./build.ts";
import { apiRequestBody, signInvoice, type EcdsaSigner, type SignedInvoice } from "./sign.ts";

export type UnitRow = {
  id: number; organization_id: number; branch_id: number; environment: "sandbox" | "simulation" | "production";
  status: string; cert_b64: string | null; key_secret_id: string | null; api_secret_id: string | null; icv_last: number; pih_last: string; activated_at?: string | null;
};
export type DocRow = { id: number; icv: number; uuid: string; invoice_hash: string; qr: string; xml: string; status: string; response?: unknown };
export type ReportOutcome = { http: number; body: unknown };

export type IssueDeps = {
  getUnit(id: number): Promise<UnitRow | null>;
  findDocBySource(table: string, id: number): Promise<DocRow | null>;
  getSecret(id: string): Promise<string>;
  makeSigner(privateKey: Uint8Array): EcdsaSigner;
  commit(unitId: number, expectedIcv: number, doc: Record<string, unknown>): Promise<number>;
  markResult(docId: number, status: ReportStatus, response: unknown, retryMinutes?: number): Promise<void>;
  report(env: UnitRow["environment"], authBasic: string, body: string, clearance: boolean): Promise<ReportOutcome>;
  now(): Date;
};

export type IssueRequest = {
  unitId: number; docType: "invoice" | "credit" | "debit"; sourceTable: string; sourceId: number;
  /** الفاتورة بلا icv/pih/uuid/issueDate/issueTime، تُملأ هنا */
  input: Omit<ZatcaInvoiceInput, "icv" | "pih" | "uuid" | "issueDate" | "issueTime">;
};
/** `standard`: فاتورة ضريبية (B2B). لا يُطبع رمزها إلا بعد الاعتماد (status = cleared)، والرمز المعاد حينئذٍ هو رمز الهيئة. */
export type IssueResult = { docId: number; icv: number; uuid: string; qr: string; invoiceHash: string; status: string; reused: boolean; http?: number; standard: boolean };

export const BASE_URL: Record<UnitRow["environment"], string> = {
  sandbox: "https://gw-fatoora.zatca.gov.sa/e-invoicing/developer-portal",
  simulation: "https://gw-fatoora.zatca.gov.sa/e-invoicing/simulation",
  production: "https://gw-fatoora.zatca.gov.sa/e-invoicing/core",
};

/** Basic = base64( base64(cert) + ":" + secret ) كما تتوقع بوابة فاتورة. */
export function basicAuth(certB64: string, secret: string): string {
  const token = btoa(certB64);
  return btoa(token + ":" + secret);
}

/** تاريخ ووقت الرياض (UTC+3) لحقول الفاتورة. */
export function riyadhParts(d: Date): { date: string; time: string } {
  const s = new Date(d.getTime() + 3 * 3600_000).toISOString();
  return { date: s.slice(0, 10), time: s.slice(11, 19) };
}

export type ReportStatus = "reported" | "cleared" | "rejected" | "error";

/** النوع الظاهر في XML: name="01…" = ضريبية (B2B)، name="02…" = مبسّطة. */
export const isStandardXml = (xml: string): boolean => /<cbc:InvoiceTypeCode name="01/.test(xml);

/** يفكّ base64 إلى نص UTF-8. */
function b64Text(b64: string): string { return new TextDecoder().decode(b64ToBytes(b64)); }

/** رمز QR الذي أضافته الهيئة عند الاعتماد (من clearedInvoice في الرد المحفوظ)، أو null إن لم يوجد. */
export function clearedQr(response: unknown): string | null {
  const ci = (response as { clearedInvoice?: unknown } | null)?.clearedInvoice;
  if (typeof ci !== "string" || !ci) return null;
  try {
    const m = /<cbc:ID>QR<\/cbc:ID>\s*<cac:Attachment>\s*<cbc:EmbeddedDocumentBinaryObject[^>]*>\s*([^<\s]+)\s*</.exec(b64Text(ci));
    return m ? m[1] : null;
  } catch { return null; }
}

/** الرمز الواجب طباعته: للمعتمَد رمز الهيئة، وإلا رمز البائع المحفوظ. */
export function effectiveQr(doc: Pick<DocRow, "qr" | "status" | "response">): string {
  return (doc.status === "cleared" ? clearedQr(doc.response) : null) ?? doc.qr;
}

/** الاعتماد (B2B): 200/202 = معتمَد؛ 303 = الاعتماد غير مفعّل للمكلّف (لا فائدة من الإعادة). */
export function classify(o: ReportOutcome, clearance = false): { status: ReportStatus; retry?: number } {
  if (o.http === 200 || o.http === 202) return { status: clearance ? "cleared" : "reported" };
  if (clearance && o.http === 303) return { status: "rejected" };
  if (o.http >= 400 && o.http < 500 && o.http !== 408 && o.http !== 429) return { status: "rejected" };
  return { status: "error", retry: 15 };
}

const isConflict = (e: unknown) => /ZATCA_ICV_CONFLICT|40001/.test(String((e as { message?: string; code?: string })?.message ?? "") + String((e as { code?: string })?.code ?? ""));

export async function issue(deps: IssueDeps, req: IssueRequest): Promise<IssueResult> {
  const standard = req.input.kind === "standard";
  const reuse = (d: DocRow): IssueResult => ({ docId: d.id, icv: d.icv, uuid: d.uuid, qr: effectiveQr(d), invoiceHash: d.invoice_hash, status: d.status, reused: true, standard: isStandardXml(d.xml) });
  const existing = await deps.findDocBySource(req.sourceTable, req.sourceId);
  if (existing) return reuse(existing);

  let lastErr: unknown;
  for (let attempt = 0; attempt < 5; attempt++) {
    const unit = await deps.getUnit(req.unitId);
    if (!unit) throw new Error("ZATCA_UNIT_NOT_FOUND");
    if (unit.status !== "active" || !unit.cert_b64 || !unit.key_secret_id || !unit.api_secret_id) throw new Error("ZATCA_UNIT_NOT_ACTIVE");
    const keyB64 = await deps.getSecret(unit.key_secret_id);
    const sign = deps.makeSigner(parseEcPrivateKey(b64ToBytes(keyB64)));
    const now = deps.now();
    const { date, time } = riyadhParts(now);
    const uuid = crypto.randomUUID();
    const signed: SignedInvoice = await signInvoice(
      { ...req.input, uuid, issueDate: date, issueTime: time, icv: unit.icv_last + 1, pih: unit.pih_last } as ZatcaInvoiceInput,
      { certBase64: unit.cert_b64, sign }, `${date}T${time}`,
    );
    let docId: number;
    try {
      docId = await deps.commit(unit.id, unit.icv_last, {
        doc_type: req.docType, source_table: req.sourceTable, source_id: req.sourceId, uuid, pih: unit.pih_last,
        invoice_hash: signed.invoiceHash, xml: signed.xml, qr: signed.qr,
      });
    } catch (e) {
      if (isConflict(e)) { lastErr = e; continue; }
      // سباق على نفس المصدر: وحدة أخرى أصدرته للتو
      const again = await deps.findDocBySource(req.sourceTable, req.sourceId);
      if (again) return reuse(again);
      throw e;
    }
    // الإبلاغ: فشله لا يُفشل الإصدار؛ المستند محفوظ وسيُعاد إرساله لاحقًا.
    let status: string = "signed"; let http: number | undefined; let qr = signed.qr;
    try {
      const secret = await deps.getSecret(unit.api_secret_id);
      const out = await deps.report(unit.environment, basicAuth(unit.cert_b64, secret), apiRequestBody(signed), standard);
      http = out.http;
      const c = classify(out, standard);
      await deps.markResult(docId, c.status, out.body, c.retry);
      status = c.status;
      if (c.status === "cleared") qr = clearedQr(out.body) ?? qr;
    } catch (e) {
      await deps.markResult(docId, "error", { error: String((e as Error)?.message ?? e) }, 15).catch(() => {});
      status = "error";
    }
    return { docId, icv: unit.icv_last + 1, uuid, qr, invoiceHash: signed.invoiceHash, status, reused: false, http, standard };
  }
  throw new Error("ZATCA_ICV_CONFLICT: gave up after 5 attempts: " + String((lastErr as Error)?.message ?? lastErr));
}

/** إعادة إرسال مستند محفوظ (signed/error) دون إعادة توقيعه. */
export async function retryReport(deps: IssueDeps, unit: UnitRow, doc: DocRow): Promise<ReportStatus> {
  if (!unit.cert_b64 || !unit.api_secret_id) throw new Error("ZATCA_UNIT_NOT_ACTIVE");
  const secret = await deps.getSecret(unit.api_secret_id);
  const body = JSON.stringify({ invoiceHash: doc.invoice_hash, uuid: doc.uuid, invoice: bytesToB64(new TextEncoder().encode(doc.xml)) });
  const standard = isStandardXml(doc.xml);
  const out = await deps.report(unit.environment, basicAuth(unit.cert_b64, secret), body, standard);
  const c = classify(out, standard);
  await deps.markResult(doc.id, c.status, out.body, c.retry);
  return c.status;
}
