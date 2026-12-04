// =============================================================
// src/pages/inventory/stocktake/scanGate.ts — بوّابة قبول المسح بالكاميرا (منطق نقي).
// الكاميرا تلتقط نفس الباركود عشرات المرات في الثانية؛ نقبل النفس الكود مرة واحدة كل gapMs،
// ونقبل كودًا مختلفًا فورًا. لا نقبل نصًّا فارغًا أو غريبًا.
// =============================================================
export type GateState = { code: string; at: number };
export const INITIAL_GATE: GateState = { code: "", at: 0 };
export const SAME_CODE_GAP_MS = 1800;

/** يُنظّف الكود الملتقَط: مسافات/أحرف تحكم، ويرفض الطويل جدًا (>64) أو الفارغ. */
export function cleanCode(raw: string): string | null {
  const c = String(raw ?? "").replace(/[\u0000-\u001f\u007f]/g, "").trim();
  return c && c.length <= 64 ? c : null;
}
export function accept(prev: GateState, raw: string, now: number, gapMs = SAME_CODE_GAP_MS): { ok: boolean; code: string | null; next: GateState } {
  const code = cleanCode(raw); if (!code) return { ok: false, code: null, next: prev };
  if (code.toLowerCase() === prev.code.toLowerCase() && now - prev.at < gapMs) return { ok: false, code, next: prev };
  return { ok: true, code, next: { code, at: now } };
}
