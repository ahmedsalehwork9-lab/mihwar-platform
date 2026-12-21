import { ok, strictEqual, rejects } from "node:assert";
import { generateKeyPair, nobleSigner } from "./noble-signer.ts";
import { onboard, type GatewayReply, type OnboardDeps, type OnboardInput } from "./onboard-core.ts";
import { SANDBOX_SAMPLE_CERT_B64 } from "./sandbox-material.ts";

const seller = { name: "مؤسسة سما السابعة التجارية", vat: "302173816500003", crn: "7007095305", street: "عمر بن الخطاب", building: "8372", district: "صناعية دلة", city: "الدمام", postal: "32444" };
const input = (o: Partial<OnboardInput> = {}): OnboardInput => ({ organizationId: 1, branchId: 73, environment: "sandbox", otp: "123456", seller, orgName: "سماء", branchName: "دلة", ...o });

function fake(script: Record<string, GatewayReply>) {
  const vault = new Map<string, string>(); const units = new Map<number, Record<string, unknown>>(); const calls: { url: string; headers: Record<string, string>; body: string }[] = []; let n = 0; let revoked = 0;
  const deps: OnboardDeps = {
    genKey: generateKeyPair, makeSigner: nobleSigner,
    vaultPut: async (name, secret) => { const id = `v${vault.size + 1}`; vault.set(id, `${name}=${secret}`); return id; },
    insertUnit: async (row) => { units.set(++n, { id: n, ...row }); return n; },
    updateUnit: async (id, patch) => { units.set(id, { ...units.get(id)!, ...patch }); },
    revokeStale: async () => { revoked++; },
    post: async (url, headers, body) => { calls.push({ url, headers, body }); const k = Object.keys(script).find((s) => url.endsWith(s)); if (!k) throw new Error("no script for " + url); return script[k]; },
    now: () => new Date("2026-12-20T15:00:00Z"), uuid: () => crypto.randomUUID(),
  };
  return { deps, vault, units, calls, get revoked() { return revoked; } };
}
const tok = btoa(SANDBOX_SAMPLE_CERT_B64);
const happy = (): Record<string, GatewayReply> => ({
  "/compliance": { http: 200, body: { requestID: 1234567890123, binarySecurityToken: tok, secret: "COMPSECRET" } },
  "/compliance/invoices": { http: 200, body: { validationResults: { status: "PASS" } } },
  "/production/csids": { http: 200, body: { requestID: 30368, binarySecurityToken: tok, secret: "PRODSECRET" } },
});

Deno.test("onboard sandbox: compliance -> check -> production, unit becomes active, secrets only in vault", async () => {
  const f = fake(happy());
  const r = await onboard(f.deps, input());
  strictEqual(r.status, "active"); strictEqual(r.requestId, "30368");
  const u = f.units.get(r.unitId)!;
  strictEqual(u.status, "active"); strictEqual(u.environment, "sandbox"); ok(u.activated_at);
  const json = JSON.stringify(u); ok(!json.includes("PRODSECRET") && !json.includes("COMPSECRET"), "no secret in unit row");
  ok([...f.vault.values()].some((v) => v.includes("PRODSECRET")));
  ok([...f.vault.values()].some((v) => v.startsWith("zatca-key-sandbox-sample")));
  strictEqual(f.calls.length, 3); strictEqual(f.calls[0].headers.OTP, "123456"); ok(f.calls[1].headers.Authorization.startsWith("Basic "));
  ok(JSON.parse(f.calls[2].body).compliance_request_id === "1234567890123");
  strictEqual(f.revoked, 1);
});
Deno.test("onboard: bad OTP / missing address (production) rejected before any network call", async () => {
  const f = fake(happy());
  await rejects(() => onboard(f.deps, input({ otp: "12" })), /OTP/);
  await rejects(() => onboard(f.deps, input({ environment: "production", seller: { ...seller, building: "", postal: "" } })), /building number/);
  strictEqual(f.calls.length, 0); strictEqual(f.units.size, 0);
});
Deno.test("onboard: gateway rejects OTP -> error, no unit created", async () => {
  const f = fake({ ...happy(), "/compliance": { http: 400, body: { code: "Invalid-OTP" } } });
  await rejects(() => onboard(f.deps, input()), /ZATCA_ONBOARD_COMPLIANCE_FAILED/);
  strictEqual(f.units.size, 0);
});
Deno.test("onboard: compliance check ERROR -> stays 'compliance', never active, no production call", async () => {
  const f = fake({ ...happy(), "/compliance/invoices": { http: 200, body: { validationResults: { status: "ERROR" } } } });
  await rejects(() => onboard(f.deps, input()), /ZATCA_ONBOARD_CHECK_FAILED/);
  strictEqual([...f.units.values()][0].status, "compliance"); strictEqual(f.calls.length, 2);
});
Deno.test("onboard: production CSR flags the simplified-only type (0100) and real seller", async () => {
  const f = fake(happy());
  await onboard(f.deps, input({ environment: "simulation" }));
  const csr = atob(JSON.parse(f.calls[0].body).csr);
  const o = new Deno.Command("openssl", { args: ["req", "-noout", "-text"], stdin: "piped", stdout: "piped" }).spawn();
  const w = o.stdin.getWriter(); await w.write(new TextEncoder().encode(csr)); await w.close();
  const txt = new TextDecoder().decode((await o.output()).stdout);
  ok(txt.includes("title=0100") && txt.includes("PREZATCA-Code-Signing") && txt.includes("302173816500003"), txt);
});

import { secp256k1 } from "npm:@noble/curves@1.9.7/secp256k1";
import { b64ToBytes, parseCert, parseEcPrivateKey } from "./der.ts";
import { SANDBOX_SAMPLE_KEY_SEC1_B64 } from "./sandbox-material.ts";
Deno.test("sandbox sample key matches the sample certificate public key (the cert the sandbox gateway returns)", () => {
  const spki = parseCert(b64ToBytes(SANDBOX_SAMPLE_CERT_B64)).spki;
  const pub = secp256k1.getPublicKey(parseEcPrivateKey(b64ToBytes(SANDBOX_SAMPLE_KEY_SEC1_B64)), false);
  strictEqual(Array.from(spki.slice(-65)).join(","), Array.from(pub).join(","));
});
