import { normalizePrefs, type PrayerPrefs } from "./prayerLogic";
const KEY = "mihwar.prayer.v1";
const browserTz = (): string => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Riyadh"; } catch { return "Asia/Riyadh"; } };
export function loadPrefs(): PrayerPrefs {
  let raw: unknown = null; try { raw = JSON.parse(localStorage.getItem(KEY) || "null"); } catch { raw = null; }
  return normalizePrefs(raw, browserTz());
}
export function savePrefs(p: PrayerPrefs): void { try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* التخزين غير متاح */ } }
const FIRED = "mihwar.prayer.fired";
export function wasFired(key: string): boolean { try { return localStorage.getItem(FIRED) === key; } catch { return false; } }
export function markFired(key: string): void { try { localStorage.setItem(FIRED, key); } catch { /* noop */ } }
