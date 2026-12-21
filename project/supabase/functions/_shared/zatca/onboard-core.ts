// تفعيل وحدة إصدار: مفتاح + CSR → شهادة الامتثال → فحص فاتورة تجريبية → شهادة الإنتاج. اعتماديات محقونة فتُختبر بلا شبكة.
import { buildCsrPem, csrRequestBody, sec1PrivateKeyB64, templateFor } from "./csr.ts";
import { b64ToBytes, parseEcPrivateKey } from "./der.ts";
import { apiRequestBody, signInvoice, type EcdsaSigner } from "./sign.ts";
import { SANDBOX_SELLER } from "./map-invoice.ts";
import { SANDBOX_SAMPLE_KEY_SEC1_B64 } from "./sandbox-material.ts";
import { BASE_URL, basicAuth, type UnitRow } from "./issue-core.ts";
import type { ZatcaInvoiceInput } from "./build.ts";
import { normPrefix } from "./doc-number.ts";

type Env = UnitRow["environment"];
export type OnboardInput = {
  organizationId: number; branchId: number; environment: Env; otp: string;
  seller: { name: string; vat: string; crn: string; street: string; building: string; district: string; city: string; postal: string };
  orgName: string; branchName: string; category?: string;
  /** بادئة ترقيم الفرع (إعدادات الفرع). إلزامية في المحاكاة والإنتاج ليتطابق رقم الفاتورة المطبوع مع رقمها في XML. */
  invPrefix?: string;
};
export type GatewayReply = { http: number; body: unknown };
export type OnboardDeps = {
  genKey(): { privateKey: Uint8Array; publicKey: Uint8Array };
  makeSigner(priv: Uint8Array): EcdsaSigner;
  vaultPut(name: string, secret: string): Promise<string>;
  insertUnit(row: Record<string, unknown>): Promise<number>;
  updateUnit(id: number, patch: Record<string, unknown>): Promise<void>;
  revokeStale(branchId: number, env: Env): Promise<void>;
  post(url: string, headers: Record<string, string>, body: string): Promise<GatewayReply>;
  now(): Date;
  uuid(): string;
};
export type OnboardResult = { unitId: number; status: "active"; requestId: string };

const fail = (code: string, r: GatewayReply): never => { throw new Error(`${code}: HTTP ${r.http} ${JSON.stringify(r.body).slice(0, 600)}`); };
const hdr = (extra: Record<string, string> = {}) => ({ "content-type": "application/json", "Accept-Version": "V2", "Accept-Language": "en", ...extra });
type Cred = { binarySecurityToken?: string; secret?: string; requestID?: string | number };

const ZERO_PIH = "NWZlY2ViNjZmZmM4NmYzOGQ5NTI3ODZjNmQ2OTZjNzljMmRiYzIzOWRkNGU5MWI0NjcyOWQ3M2EyN2ZiNTdlOQ==";
/** الأنواع الستة التي تطلب الهيئة فحصها لشهادة تعلن الفوترة الضريبية والمبسّطة (1100). */
export const COMPLIANCE_DOCS = [
  { kind: "standard", doc: "invoice" }, { kind: "standard", doc: "credit" }, { kind: "standard", doc: "debit" },
  { kind: "simplified", doc: "invoice" }, { kind: "simplified", doc: "credit" }, { kind: "simplified", doc: "debit" },
] as const;
/** مشترٍ تجريبي لوثائق الفحص فقط (بيانات عيّنة الـSDK). */
const COMPLIANCE_BUYER = { name: "شركة نماذج فاتورة", vat: "399999999800003", street: "Salah Al-Din", building: "1111", district: "Al-Murooj", city: "Riyadh", postal: "12222" };

export function validateOnboard(i: OnboardInput): string[] {
  const e: string[] = [];
  if (!/^\d{6}$/.test(i.otp)) e.push("OTP must be 6 digits");
  if (i.environment !== "sandbox") {
    if (!normPrefix(i.invPrefix)) e.push("branch invoice-number prefix is required (Branch settings ▸ print ▸ numbering prefix) so the printed number matches the e-invoice number");
    if (!/^3\d{13}3$/.test(i.seller.vat)) e.push("seller VAT is invalid");
    if (!/[\u0600-\u06FF]/.test(i.seller.name)) e.push("seller Arabic name is required");
    if (!i.seller.crn) e.push("commercial registration is required");
    if (!/^\d{4}$/.test(i.seller.building)) e.push("building number (4 digits) is required");
    if (!/^\d{5}$/.test(i.seller.postal)) e.push("postal code (5 digits) is required");
    for (const [k, v] of [["street", i.seller.street], ["district", i.seller.district], ["city", i.seller.city]] as const) if (!v?.trim()) e.push(`${k} is required`);
  }
  return e;
}

export async function onboard(d: OnboardDeps, input: OnboardInput): Promise<OnboardResult> {
  const errs = validateOnboard(input);
  if (errs.length) throw new Error("ZATCA_INVALID_INPUT: " + errs.join("; "));
  const env = input.environment; const base = BASE_URL[env];
  const seller = env === "sandbox" ? SANDBOX_SELLER : input.seller;
  await d.revokeStale(input.branchId, env);

  const { privateKey, publicKey } = d.genKey();
  const egsUuid = d.uuid();
  const serial = `1-Mihwar|2-MihwarERP|3-${egsUuid}`;
  const cn = `MIHWAR-${input.branchId}-${seller.vat}`;
  const addr = [seller.building, seller.street, seller.district, seller.city].filter(Boolean).join(" ").slice(0, 100) || "-";
  const csr = await buildCsrPem({
    commonName: cn, serial, vat: seller.vat, branchName: input.branchName, orgName: env === "sandbox" ? "Mihwar Sandbox Test" : input.orgName,
    invoiceType: "1100", address: addr, category: input.category ?? "Retail", template: templateFor(env),
  }, publicKey, d.makeSigner(privateKey));

  // 1) شهادة الامتثال
  const c1 = await d.post(`${base}/compliance`, hdr({ OTP: input.otp }), csrRequestBody(csr));
  const comp = c1.body as Cred;
  if (c1.http !== 200 || !comp?.binarySecurityToken || !comp?.secret || comp.requestID == null) fail("ZATCA_ONBOARD_COMPLIANCE_FAILED", c1);
  const reqId = String(comp.requestID);
  const compCert = atob(comp.binarySecurityToken!);
  const keyB64 = sec1PrivateKeyB64(privateKey, publicKey);
  const unitId = await d.insertUnit({
    organization_id: input.organizationId, branch_id: input.branchId, environment: env, status: "compliance", egs_serial: serial, common_name: cn,
    compliance_request_id: reqId, cert_b64: compCert,
    key_secret_id: await d.vaultPut(`zatca-key-${input.branchId}-${env}-${reqId}`, keyB64),
    api_secret_id: await d.vaultPut(`zatca-api-compliance-${input.branchId}-${env}-${reqId}`, comp.secret!),
  });

  // 2) فحص الامتثال: وثيقة تجريبية موقّعة لكل نوع نعلنه في الـCSR (ضريبية ومبسّطة × فاتورة وإشعار دائن ومدين)، بتسلسل ICV/PIH
  const signer = d.makeSigner(parseEcPrivateKey(b64ToBytes(keyB64)));
  const auth1 = basicAuth(compCert, comp.secret!);
  const t = new Date(d.now().getTime() + 3 * 3600_000).toISOString();
  let pih = ZERO_PIH;
  for (const [i, c] of COMPLIANCE_DOCS.entries()) {
    const sample = {
      number: `COMPLIANCE-${i + 1}`, uuid: d.uuid(), issueDate: t.slice(0, 10), issueTime: t.slice(11, 19), kind: c.kind, docKind: c.doc, icv: i + 1, pih,
      seller, buyer: c.kind === "standard" ? COMPLIANCE_BUYER : null, lines: [{ name: "فحص الامتثال", qty: 1, unitPrice: 100 }], paymentMeansCode: "10",
      ...(c.doc === "invoice" ? {} : { billingRef: "COMPLIANCE-ORIGINAL", reason: "Compliance check | فحص الامتثال" }),
    } as ZatcaInvoiceInput;
    const signed = await signInvoice(sample, { certBase64: compCert, sign: signer }, `${sample.issueDate}T${sample.issueTime}`);
    const c2 = await d.post(`${base}/compliance/invoices`, hdr({ Authorization: "Basic " + auth1 }), apiRequestBody(signed));
    const status2 = ((c2.body as { validationResults?: { status?: string } })?.validationResults?.status ?? "").toUpperCase();
    if (c2.http !== 200 || status2 === "ERROR" || !status2) fail(`ZATCA_ONBOARD_CHECK_FAILED[${c.kind}/${c.doc}]`, c2);
    pih = signed.invoiceHash;
  }

  // 3) شهادة الإنتاج
  const c3 = await d.post(`${base}/production/csids`, hdr({ Authorization: "Basic " + auth1 }), JSON.stringify({ compliance_request_id: reqId }));
  const prod = c3.body as Cred;
  if (c3.http !== 200 || !prod?.binarySecurityToken || !prod?.secret) fail("ZATCA_ONBOARD_PRODUCTION_FAILED", c3);
  const patch: Record<string, unknown> = {
    status: "active", activated_at: d.now().toISOString(), cert_b64: atob(prod.binarySecurityToken!),
    api_secret_id: await d.vaultPut(`zatca-api-${input.branchId}-${env}-${prod.requestID ?? reqId}`, prod.secret!),
  };
  // بوابة التجربة تعيد شهادة عيّنة عامة لا تطابق مفتاحنا: نوقّع في التجربة بمفتاحها المقابل
  if (env === "sandbox") patch.key_secret_id = await d.vaultPut(`zatca-key-sandbox-sample-${input.branchId}-${reqId}`, SANDBOX_SAMPLE_KEY_SEC1_B64);
  await d.updateUnit(unitId, patch);
  return { unitId, status: "active", requestId: String(prod.requestID ?? reqId) };
}
