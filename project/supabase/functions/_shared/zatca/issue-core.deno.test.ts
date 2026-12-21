// deno test --allow-read --allow-env --allow-net  (من نسخة نظيفة خارج مجلد فيه node_modules)
import { ok, strictEqual, rejects } from "node:assert";
import { b64ToBytes } from "./der.ts";
import { nobleSigner } from "./noble-signer.ts";
import { classify, clearedQr, effectiveQr, isStandardXml, issue, retryReport, type DocRow, type IssueDeps, type UnitRow } from "./issue-core.ts";

const CLEARED_XML = `<Invoice><cac:AdditionalDocumentReference><cbc:ID>QR</cbc:ID><cac:Attachment><cbc:EmbeddedDocumentBinaryObject mimeCode="text/plain">ZATCA-STAMPED-QR</cbc:EmbeddedDocumentBinaryObject></cac:Attachment></cac:AdditionalDocumentReference></Invoice>`;
const fx = (n: string) => Deno.readTextFileSync(new URL(`./fixtures/${n}`, import.meta.url)).trim();
const PIH0 = "NWZlY2ViNjZmZmM4NmYzOGQ5NTI3ODZjNmQ2OTZjNzljMmRiYzIzOWRkNGU5MWI0NjcyOWQ3M2EyN2ZiNTdlOQ==";

function fake(opts: { http?: number; conflictsFirst?: number; reportThrows?: boolean; cleared?: boolean } = {}) {
  const unit: UnitRow = { id: 1, organization_id: 1, branch_id: 73, environment: "sandbox", status: "active", cert_b64: fx("sandbox-cert.b64.txt"), key_secret_id: "k", api_secret_id: "a", icv_last: 0, pih_last: PIH0 };
  const docs: (DocRow & { source: string; marks: string[] })[] = [];
  let conflicts = opts.conflictsFirst ?? 0; let reports = 0; let lastAuth = ""; const clearanceFlags: boolean[] = []; const marks: { status: string; response: unknown }[] = [];
  const deps: IssueDeps = {
    getUnit: async () => ({ ...unit }),
    findDocBySource: async (t, i) => docs.find((d) => d.source === `${t}:${i}`) ?? null,
    getSecret: async (id) => (id === "k" ? fx("sandbox-key-sec1.b64.txt") : "SECRET"),
    makeSigner: nobleSigner,
    commit: async (_u, expected, doc) => {
      if (conflicts-- > 0) { unit.icv_last += 1; throw new Error("ZATCA_ICV_CONFLICT"); }
      if (expected !== unit.icv_last || doc.pih !== unit.pih_last) throw new Error("ZATCA_ICV_CONFLICT");
      const id = docs.length + 1;
      docs.push({ id, icv: expected + 1, uuid: String(doc.uuid), invoice_hash: String(doc.invoice_hash), qr: String(doc.qr), xml: String(doc.xml), status: "signed", source: `${doc.source_table}:${doc.source_id}`, marks: [] });
      unit.icv_last = expected + 1; unit.pih_last = String(doc.invoice_hash);
      return id;
    },
    markResult: async (id, s, resp) => { docs[id - 1].status = s; docs[id - 1].marks.push(s); (docs[id - 1] as DocRow).response = resp; marks.push({ status: s, response: resp }); },
    report: async (_e, auth, _b, clearance) => { reports++; lastAuth = auth; clearanceFlags.push(clearance); if (opts.reportThrows) throw new Error("network down"); return { http: opts.http ?? 200, body: opts.cleared === false ? { validationResults: { status: "PASS" } } : clearance ? { validationResults: { status: "PASS" }, clearanceStatus: "CLEARED", clearedInvoice: btoa(CLEARED_XML) } : { validationResults: { status: "PASS" } } }; },
    now: () => new Date("2026-12-20T14:30:00Z"),
  };
  return { deps, docs, unit, marks, clearanceFlags, get reports() { return reports; }, get auth() { return lastAuth; } };
}
const req = (id: number) => ({
  unitId: 1, docType: "invoice" as const, sourceTable: "gl_sales_invoices", sourceId: id,
  input: { number: "INV-" + id, kind: "simplified" as const, seller: { name: "شركة السرعة القصوى", vat: "399999999900003", crn: "1010010000", street: "Prince Sultan", building: "2322", district: "Al-Murabba", city: "Riyadh", postal: "23333" }, lines: [{ name: "كتاب", qty: 2, unitPrice: 2 }], paymentMeansCode: "10" },
});

Deno.test("issue: signs, commits ICV 1, reports, chains PIH to second invoice", async () => {
  const f = fake();
  const a = await issue(f.deps, req(1));
  strictEqual(a.icv, 1); strictEqual(a.status, "reported"); strictEqual(a.reused, false);
  const b = await issue(f.deps, req(2));
  strictEqual(b.icv, 2);
  ok(f.docs[1].xml.includes(a.invoiceHash), "second invoice PIH must be the first invoice hash");
  strictEqual(f.reports, 2);
  ok(atob(f.auth).endsWith(":SECRET"));
  ok(a.qr.length > 100);
});
Deno.test("issue: same source twice returns the same document (idempotent)", async () => {
  const f = fake();
  const a = await issue(f.deps, req(7)); const b = await issue(f.deps, req(7));
  strictEqual(b.reused, true); strictEqual(b.docId, a.docId); strictEqual(f.docs.length, 1); strictEqual(f.reports, 1);
});
Deno.test("issue: ICV conflict is retried with fresh counter", async () => {
  const f = fake({ conflictsFirst: 2 });
  const a = await issue(f.deps, req(3));
  strictEqual(a.icv, 3); strictEqual(f.docs.length, 1);
});
Deno.test("issue: ZATCA 400 -> rejected, 503 -> error with retry, throw -> error; document is still kept", async () => {
  const r = await issue(fake({ http: 400 }).deps, req(4)); strictEqual(r.status, "rejected");
  const e = await issue(fake({ http: 503 }).deps, req(5)); strictEqual(e.status, "error");
  const t = fake({ reportThrows: true }); const x = await issue(t.deps, req(6)); strictEqual(x.status, "error"); strictEqual(t.docs.length, 1);
});
Deno.test("issue: inactive unit refused", async () => {
  const f = fake();
  f.unit.status = "draft";
  await rejects(() => issue(f.deps, req(9)), /ZATCA_UNIT_NOT_ACTIVE/);
  strictEqual(f.docs.length, 0);
});

const stdReq = (id: number, docType: "invoice" | "credit" | "debit" = "invoice") => {
  const r = req(id);
  return { ...r, docType, input: { ...r.input, kind: "standard" as const, buyer: { name: "شركة العميل", vat: "399999999800003", street: "Salah Al-Din", building: "1111", district: "Al-Murooj", city: "Riyadh", postal: "12222" } } };
};
Deno.test("issue: standard (B2B) goes to clearance, ends 'cleared', and returns the ZATCA-stamped QR (not the seller's)", async () => {
  const f = fake();
  const r = await issue(f.deps, stdReq(20));
  strictEqual(r.status, "cleared"); strictEqual(r.standard, true); strictEqual(r.qr, "ZATCA-STAMPED-QR");
  strictEqual(f.clearanceFlags.join(), "true");
  ok(/InvoiceTypeCode name="0100000">388/.test(f.docs[0].xml));
  ok(f.docs[0].qr !== "ZATCA-STAMPED-QR" && f.docs[0].qr.length > 100, "stored seller QR is kept as signed");
  const again = await issue(f.deps, stdReq(20));
  strictEqual(again.reused, true); strictEqual(again.qr, "ZATCA-STAMPED-QR", "re-open prints the cleared QR");
});
Deno.test("issue: simplified still reports (not clearance) and keeps the seller QR", async () => {
  const f = fake();
  const r = await issue(f.deps, req(21));
  strictEqual(f.clearanceFlags.join(), "false"); strictEqual(r.standard, false); strictEqual(r.status, "reported");
});
Deno.test("issue: standard rejected / outage -> never cleared, QR stays the seller's (client must not print it)", async () => {
  const rj = await issue(fake({ http: 400 }).deps, stdReq(22)); strictEqual(rj.status, "rejected"); strictEqual(rj.standard, true);
  const er = await issue(fake({ http: 503 }).deps, stdReq(23)); strictEqual(er.status, "error"); strictEqual(er.standard, true);
});
Deno.test("issue: standard notes (381/383) are cleared too", async () => {
  const f = fake();
  const base = stdReq(24, "credit");
  const c = await issue(f.deps, { ...base, input: { ...base.input, docKind: "credit", billingRef: "73-2026-1", reason: "refund" } });
  strictEqual(c.status, "cleared");
  ok(/InvoiceTypeCode name="0100000">381/.test(f.docs[0].xml));
});
Deno.test("issue: standard without buyer address is refused before anything is signed or committed", async () => {
  const f = fake();
  const r = stdReq(25); (r.input.buyer as { street?: string }).street = "";
  await rejects(() => issue(f.deps, r), /ZATCA_INVALID_INPUT.*buyer\.street/);
  strictEqual(f.docs.length, 0);
});
Deno.test("retry: a stuck standard doc is re-sent to clearance and becomes cleared", async () => {
  const f = fake({ http: 503 });
  const r = await issue(f.deps, stdReq(26)); strictEqual(r.status, "error");
  const f2 = fake(); f2.docs.push({ ...f.docs[0], marks: [] });
  const st = await retryReport(f2.deps, { ...f.unit }, { ...f.docs[0] });
  strictEqual(st, "cleared"); strictEqual(f2.clearanceFlags.join(), "true");
});
Deno.test("helpers: classify / isStandardXml / clearedQr / effectiveQr", () => {
  strictEqual(classify({ http: 200, body: {} }, true).status, "cleared");
  strictEqual(classify({ http: 202, body: {} }, true).status, "cleared");
  strictEqual(classify({ http: 200, body: {} }).status, "reported");
  strictEqual(classify({ http: 303, body: {} }, true).status, "rejected");
  strictEqual(classify({ http: 503, body: {} }, true).status, "error");
  ok(isStandardXml('<cbc:InvoiceTypeCode name="0100000">388')); ok(!isStandardXml('<cbc:InvoiceTypeCode name="0200000">388'));
  strictEqual(clearedQr({ clearedInvoice: btoa(CLEARED_XML) }), "ZATCA-STAMPED-QR");
  strictEqual(clearedQr({ clearedInvoice: "!!notbase64" }), null); strictEqual(clearedQr(null), null);
  strictEqual(effectiveQr({ qr: "S", status: "cleared", response: { clearedInvoice: btoa(CLEARED_XML) } }), "ZATCA-STAMPED-QR");
  strictEqual(effectiveQr({ qr: "S", status: "reported", response: { clearedInvoice: btoa(CLEARED_XML) } }), "S");
  strictEqual(effectiveQr({ qr: "S", status: "cleared", response: {} }), "S");
});
