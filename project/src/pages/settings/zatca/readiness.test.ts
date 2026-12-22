import { describe, expect, it } from "vitest";
import { certDer, certLevel, certValidity, daysLeft } from "./certExpiry";
import { buildReadiness, parseZatcaAlert, summarizeZatcaAlert, zatcaAlertCount, zatcaAlertFresh, zatcaAlertSevere, zatcaAlertSub, ZATCA_ALERT_TTL_MS, type UnitWithCert } from "./readinessLogic";

// شهادة تجريبية عامة (بيئة المطوّر لهيئة الزكاة، وحدة اختبار) — لا مفتاح خاص فيها.
const REAL = "MIID3jCCA4SgAwIBAgITEQAAOAPF90Ajs/xcXwABAAA4AzAKBggqhkjOPQQDAjBiMRUwEwYKCZImiZPyLGQBGRYFbG9jYWwxEzARBgoJkiaJk/IsZAEZFgNnb3YxFzAVBgoJkiaJk/IsZAEZFgdleHRnYXp0MRswGQYDVQQDExJQUlpFSU5WT0lDRVNDQTQtQ0EwHhcNMjQwMTExMDkxOTMwWhcNMjkwMTA5MDkxOTMwWjB1MQswCQYDVQQGEwJTQTEmMCQGA1UEChMdTWF4aW11bSBTcGVlZCBUZWNoIFN1cHBseSBMVEQxFjAUBgNVBAsTDVJpeWFkaCBCcmFuY2gxJjAkBgNVBAMTHVRTVC04ODY0MzExNDUtMzk5OTk5OTk5OTAwMDAzMFYwEAYHKoZIzj0CAQYFK4EEAAoDQgAEoWCKa0Sa9FIErTOv0uAkC1VIKXxU9nPpx2vlf4yhMejy8c02XJblDq7tPydo8mq0ahOMmNo8gwni7Xt1KT9UeKOCAgcwggIDMIGtBgNVHREEgaUwgaKkgZ8wgZwxOzA5BgNVBAQMMjEtVFNUfDItVFNUfDMtZWQyMmYxZDgtZTZhMi0xMTE4LTliNTgtZDlhOGYxMWU0NDVmMR8wHQYKCZImiZPyLGQBAQwPMzk5OTk5OTk5OTAwMDAzMQ0wCwYDVQQMDAQxMTAwMREwDwYDVQQaDAhSUlJEMjkyOTEaMBgGA1UEDwwRU3VwcGx5IGFjdGl2aXRpZXMwHQYDVR0OBBYEFEX+YvmmtnYoDf9BGbKo7ocTKYK1MB8GA1UdIwQYMBaAFJvKqqLtmqwskIFzVvpP2PxT+9NnMHsGCCsGAQUFBwEBBG8wbTBrBggrBgEFBQcwAoZfaHR0cDovL2FpYTQuemF0Y2EuZ292LnNhL0NlcnRFbnJvbGwvUFJaRUludm9pY2VTQ0E0LmV4dGdhenQuZ292LmxvY2FsX1BSWkVJTlZPSUNFU0NBNC1DQSgxKS5jcnQwDgYDVR0PAQH/BAQDAgeAMDwGCSsGAQQBgjcVBwQvMC0GJSsGAQQBgjcVCIGGqB2E0PsShu2dJIfO+xnTwFVmh/qlZYXZhD4CAWQCARIwHQYDVR0lBBYwFAYIKwYBBQUHAwMGCCsGAQUFBwMCMCcGCSsGAQQBgjcVCgQaMBgwCgYIKwYBBQUHAwMwCgYIKwYBBQUHAwIwCgYIKoZIzj0EAwIDSAAwRQIhALE/ichmnWXCUKUbca3yci8oqwaLvFdHVjQrveI9uqAbAiA9hC4M8jgMBADPSzmd2uiPJA6gKR3LE03U75eqbC/rXA==";
const NOW = new Date("2026-12-22T12:00:00Z");

const tlv = (tag: number, body: number[]): number[] => { const l = body.length; return [tag, ...(l < 128 ? [l] : l < 256 ? [0x81, l] : [0x82, l >> 8, l & 255]), ...body]; };
const ascii = (s: string): number[] => [...s].map((c) => c.charCodeAt(0));
const synth = (nb: number[], na: number[], withVersion = true): string => {
  const tbs = tlv(0x30, [...(withVersion ? tlv(0xa0, tlv(0x02, [2])) : []), ...tlv(0x02, [5]), ...tlv(0x30, []), ...tlv(0x30, []), ...tlv(0x30, [...nb, ...na]), ...tlv(0x30, [])]);
  return btoa(String.fromCharCode(...tlv(0x30, [...tbs, ...tlv(0x30, []), ...tlv(0x03, [0])])));
};

describe("certValidity", () => {
  it("reads the real sandbox certificate (UTCTime)", () => { expect(certValidity(REAL)).toEqual({ notBefore: "2024-01-11T09:19:30Z", notAfter: "2029-01-09T09:19:30Z" }); });
  it("tolerates double base64 and PEM wrapping", () => {
    expect(certValidity(btoa(REAL))?.notAfter).toBe("2029-01-09T09:19:30Z");
    expect(certValidity(`-----BEGIN CERTIFICATE-----\n${REAL.slice(0, 64)}\n${REAL.slice(64)}\n-----END CERTIFICATE-----`)?.notAfter).toBe("2029-01-09T09:19:30Z");
    expect(certDer(btoa("-----BEGIN CERTIFICATE-----\n" + REAL + "\n-----END CERTIFICATE-----"))?.[0]).toBe(0x30);
  });
  it("GeneralizedTime and no version field", () => {
    const g = (s: string) => tlv(0x18, ascii(s)); const u = (s: string) => tlv(0x17, ascii(s));
    expect(certValidity(synth(g("20240101000000Z"), g("20350630235959Z")))).toEqual({ notBefore: "2024-01-01T00:00:00Z", notAfter: "2035-06-30T23:59:59Z" });
    expect(certValidity(synth(u("240101000000Z"), u("490101000000Z"), false))?.notAfter).toBe("2049-01-01T00:00:00Z");
    expect(certValidity(synth(u("500101000000Z"), u("991231235959Z")))?.notBefore).toBe("1950-01-01T00:00:00Z");
  });
  it("garbage returns null and never throws", () => {
    for (const bad of [null, undefined, "", "   ", "not base64 !!", btoa("hello world"), "MIIB", REAL.slice(0, 120), synth(tlv(0x04, [1]), tlv(0x04, [1]))]) expect(certValidity(bad as string)).toBeNull();
  });
});
describe("certLevel", () => {
  const make = (iso: string) => { const d = iso.replace(/[-:]/g, "").replace("T", "").replace(/(\d{8})(\d{6})Z?/, "$1$2Z"); return synth(tlv(0x18, ascii("20240101000000Z")), tlv(0x18, ascii(d))); };
  it("ok / soon / expired boundaries", () => {
    expect(certLevel(REAL, NOW).level).toBe("ok");
    expect(certLevel(make("2027-01-21T12:00:00Z"), NOW)).toMatchObject({ level: "soon", days: 30 });
    expect(certLevel(make("2027-01-22T12:00:00Z"), NOW).level).toBe("ok");
    expect(certLevel(make("2026-12-22T11:59:59Z"), NOW).level).toBe("expired");
  });
  it("none and unreadable", () => { expect(certLevel(null, NOW).level).toBe("none"); expect(certLevel("zzz", NOW).level).toBe("unreadable"); expect(daysLeft("2026-12-23T12:00:00Z", NOW)).toBe(1); });
});

const U = (o: Partial<UnitWithCert> & { id: number; branch_id: number }): UnitWithCert => ({ environment: "production", status: "active", icv_last: 5, activated_at: "2026-12-01T00:00:00Z", cert_b64: REAL, ...o });
const branches = [{ id: 72, name: "الثقبة" }, { id: 73, name: "دلة" }, { id: 80, name: "الخضرية" }];
describe("buildReadiness", () => {
  const docs = [{ branch_id: 73, status: "reported", created_at: "2026-12-20T10:00:00Z" }, { branch_id: 73, status: "cleared", created_at: "2026-12-21T08:00:00Z" }, { branch_id: 73, status: "rejected", created_at: "2026-12-19T08:00:00Z" }, { branch_id: 73, status: "error" }, { branch_id: 73, status: "signed" }];
  it("one row per branch with state, cert and counts", () => {
    const rows = buildReadiness(branches, [U({ id: 1, branch_id: 73, environment: "sandbox" })], docs, NOW);
    expect(rows.map((r) => r.state)).toEqual(["none", "sandbox", "none"]);
    const d = rows[1]; expect(d.docs).toEqual({ total: 5, ok: 2, rejected: 1, error: 1, pending: 1 }); expect(d.lastDocAt).toBe("2026-12-21T08:00:00Z"); expect(d.env).toBe("sandbox"); expect(d.cert.level).toBe("ok");
    expect(rows[0].env).toBeNull(); expect(rows[0].cert.level).toBe("none");
  });
  it("revoked or draft units do not count as live", () => {
    const rows = buildReadiness(branches, [U({ id: 2, branch_id: 72, status: "revoked" }), U({ id: 3, branch_id: 80, status: "compliance" })], [], NOW);
    expect(rows[0].state).toBe("none"); expect(rows[2].state).toBe("in_progress"); expect(rows[2].cert.level).toBe("none");
  });
});
describe("alert summary (production/simulation only)", () => {
  const docs = [{ branch_id: 73, status: "rejected" }, { branch_id: 73, status: "rejected" }, { branch_id: 73, status: "error" }, { branch_id: 72, status: "rejected" }];
  it("sandbox problems are information, not an alert", () => {
    const rows = buildReadiness(branches, [U({ id: 1, branch_id: 73, environment: "sandbox" })], docs, NOW);
    const a = summarizeZatcaAlert(rows, 1); expect(zatcaAlertCount(a)).toBe(0);
  });
  it("counts rejected/error and certificate problems for live units", () => {
    const rows = buildReadiness(branches, [U({ id: 1, branch_id: 73 }), U({ id: 2, branch_id: 72, cert_b64: synth(tlv(0x18, ascii("20240101000000Z")), tlv(0x18, ascii("20260101000000Z"))) })], docs, NOW);
    const a = summarizeZatcaAlert(rows, 9); expect(a).toMatchObject({ rejected: 3, errors: 1, certExpired: 1, certSoon: 0 }); expect(zatcaAlertCount(a)).toBe(5); expect(zatcaAlertSevere(a)).toBe(true);
    expect(zatcaAlertSub(a, false)).toBe("1 expired certificate(s) · 3 rejected document(s) · 1 document(s) in error"); expect(zatcaAlertSub(a, true)).toContain("شهادة منتهية");
  });
  it("errors alone are not severe; null is silent", () => { expect(zatcaAlertSevere({ at: 1, rejected: 0, errors: 2, certSoon: 1, certExpired: 0 })).toBe(false); expect(zatcaAlertCount(null)).toBe(0); expect(zatcaAlertSub(null, true)).toBe(""); });
  it("cache parse and freshness", () => {
    const a = { at: 100, rejected: 1, errors: 0, certSoon: 0, certExpired: 0 }; expect(parseZatcaAlert(JSON.stringify(a))).toEqual(a);
    for (const bad of [null, "", "{", "[]", JSON.stringify({ at: 1 })]) expect(parseZatcaAlert(bad)).toBeNull();
    expect(zatcaAlertFresh(a, 100 + ZATCA_ALERT_TTL_MS - 1)).toBe(true); expect(zatcaAlertFresh(a, 100 + ZATCA_ALERT_TTL_MS)).toBe(false); expect(zatcaAlertFresh(a, 99)).toBe(false);
  });
});
