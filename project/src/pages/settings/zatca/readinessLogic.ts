// =============================================================
// src/pages/settings/zatca/readinessLogic.ts
// جاهزية الفروع للفوترة الإلكترونية (منطق نقي): صف لكل فرع، وملخص التنبيه للوحة التحكم (إنتاج/محاكاة فقط — التجريبي معلومة لا تنبيه).
// =============================================================
import { certLevel, type CertLevel } from "./certExpiry";
import { branchState, type BranchState, type Env, type UnitView } from "./zatcaLogic";

export type UnitWithCert = UnitView & { cert_b64?: string | null };
export type DocRow = { branch_id: number; status: string; created_at?: string | null };
export type ReadinessRow = {
  id: number; name: string; state: BranchState; env: Env | null; icv: number | null;
  cert: { level: CertLevel; notAfter: string | null; days: number | null };
  docs: { total: number; ok: number; rejected: number; error: number; pending: number }; lastDocAt: string | null;
};

export function buildReadiness(branches: { id: number; name: string }[], units: UnitWithCert[], docs: DocRow[], now: Date): ReadinessRow[] {
  const uBy = new Map<number, UnitWithCert[]>(); for (const u of units) { const a = uBy.get(u.branch_id) || []; a.push(u); uBy.set(u.branch_id, a); }
  const dBy = new Map<number, DocRow[]>(); for (const d of docs) { const a = dBy.get(d.branch_id) || []; a.push(d); dBy.set(d.branch_id, a); }
  return branches.map((b) => {
    const us = uBy.get(b.id) || []; const st = branchState(us); const unit = st.unit as UnitWithCert | null;
    const ds = dBy.get(b.id) || []; let ok = 0, rejected = 0, error = 0, pending = 0, last: string | null = null;
    for (const d of ds) {
      if (d.status === "reported" || d.status === "cleared") ok++; else if (d.status === "rejected") rejected++; else if (d.status === "error") error++; else pending++;
      if (d.created_at && (!last || d.created_at > last)) last = d.created_at;
    }
    return { id: b.id, name: b.name, state: st.state, env: unit ? unit.environment : null, icv: unit ? unit.icv_last : null,
      cert: unit && unit.status === "active" ? certLevel(unit.cert_b64, now) : { level: "none", notAfter: null, days: null },
      docs: { total: ds.length, ok, rejected, error, pending }, lastDocAt: last };
  });
}

export type ZatcaAlert = { at: number; rejected: number; errors: number; certSoon: number; certExpired: number };
export const ZATCA_ALERT_TTL_MS = 60 * 60 * 1000;
export const zatcaAlertKey = (orgId: number): string => `zatca-alert:v1:${orgId}`;
const live = (r: ReadinessRow): boolean => r.state === "active"; // إنتاج/محاكاة فعّال فقط
export function summarizeZatcaAlert(rows: ReadinessRow[], now: number): ZatcaAlert {
  let rejected = 0, errors = 0, certSoon = 0, certExpired = 0;
  for (const r of rows) { if (!live(r)) continue; rejected += r.docs.rejected; errors += r.docs.error; if (r.cert.level === "soon") certSoon++; else if (r.cert.level === "expired") certExpired++; }
  return { at: now, rejected, errors, certSoon, certExpired };
}
export const zatcaAlertCount = (a: ZatcaAlert | null): number => (a ? a.rejected + a.errors + a.certSoon + a.certExpired : 0);
export const zatcaAlertSevere = (a: ZatcaAlert | null): boolean => !!a && (a.certExpired > 0 || a.rejected > 0);
export function zatcaAlertSub(a: ZatcaAlert | null, ar: boolean): string {
  if (!a) return "";
  const p: string[] = [];
  if (a.certExpired) p.push(ar ? `${a.certExpired} شهادة منتهية` : `${a.certExpired} expired certificate(s)`);
  if (a.certSoon) p.push(ar ? `${a.certSoon} شهادة تنتهي قريبًا` : `${a.certSoon} certificate(s) expiring soon`);
  if (a.rejected) p.push(ar ? `${a.rejected} مستند مرفوض` : `${a.rejected} rejected document(s)`);
  if (a.errors) p.push(ar ? `${a.errors} مستند بخطأ` : `${a.errors} document(s) in error`);
  return p.join(ar ? " · " : " · ");
}
export function parseZatcaAlert(raw: string | null): ZatcaAlert | null {
  if (!raw) return null;
  try { const v = JSON.parse(raw) as Partial<ZatcaAlert>; const n = (x: unknown) => typeof x === "number" && Number.isFinite(x);
    return n(v.at) && n(v.rejected) && n(v.errors) && n(v.certSoon) && n(v.certExpired) ? (v as ZatcaAlert) : null; } catch { return null; }
}
export const zatcaAlertFresh = (a: ZatcaAlert | null, now: number): boolean => !!a && now - a.at >= 0 && now - a.at < ZATCA_ALERT_TTL_MS;
