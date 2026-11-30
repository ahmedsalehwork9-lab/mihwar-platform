// أجهزتي — يرى المستخدم أجهزته المسجلة ويستطيع حذف جهاز (يُنهى تسجيل خروجه فورًا). التحقق في الخادم (remove_my_device).
import { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2, MonitorSmartphone, Search, Trash2 } from "lucide-react";
import { useLang } from "../../context/LanguageContext";
import { useAuth } from "../../context/AuthContext";
import { myDevices, removeMyDevice, type MyDevice } from "../lib/deviceApi";
import { getDeviceId, isRpcMissing } from "../lib/deviceModel";
import { smartMatch } from "../lib/smartSearch";

import { confirmAsync } from '../../components/ConfirmDialog';
export default function MyDevicesPanel() {
  const { t, lang } = useLang();
  const { signOut } = useAuth();
  const [rows, setRows] = useState<MyDevice[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const me = useMemo(() => { try { return getDeviceId(); } catch { return ""; } }, []);
  const fmt = (d: string) => new Date(d).toLocaleString(lang === "en" ? "en-GB" : "ar-SA", { dateStyle: "medium", timeStyle: "short" });

  const load = useCallback(async () => {
    setLoading(true); setErr("");
    try { setRows(await myDevices()); } catch (e) {
      const x = e as { code?: string; message?: string };
      setErr(isRpcMissing(x) ? t("Device tracking is not enabled yet.", "تتبع الأجهزة غير مفعّل بعد.") : (x.message ?? String(e)));
    } finally { setLoading(false); }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void load(); }, [load]);

  const remove = async (d: MyDevice) => {
    const current = d.device_id === me;
    if (!await confirmAsync(current ? t("Remove THIS device? You will be signed out now.", "حذف هذا الجهاز؟ سيتم تسجيل خروجك الآن.") : t("Remove this device and sign it out?", "حذف هذا الجهاز وتسجيل خروجه؟"))) return;
    setBusy(d.id);
    try { await removeMyDevice(d.id); if (current) { await signOut(); return; } await load(); }
    catch (e) { setErr((e as { message?: string }).message ?? String(e)); } finally { setBusy(null); }
  };

  const shown = rows.filter((r) => smartMatch(q.trim(), r.browser, r.os, r.ip));
  const active = rows.filter((r) => r.status === "active").length;

  return (
    <div className="space-y-3" data-testid="bs-panel-devices">
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
        <h3 className="font-bold text-white flex items-center gap-2"><MonitorSmartphone size={16} className="text-blue-400" />{t("My devices", "أجهزتي")} <span className="text-xs text-slate-400 font-medium">({active} {t("active", "نشط")})</span></h3>
        <p className="text-[11px] text-slate-400">{t("Devices that signed in to your account. Remove any device you don't recognise or no longer use — it will be signed out immediately and frees a slot.", "الأجهزة التي سجّلت الدخول بحسابك. احذف أي جهاز لا تعرفه أو لم تعد تستخدمه — يُسجَّل خروجه فورًا ويُفرّغ مكانًا.")}</p>
        <div className="relative"><Search size={15} className="absolute top-1/2 -translate-y-1/2 start-3 text-slate-500" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Search browser, system or IP…", "ابحث بالمتصفح أو النظام أو IP…")} className="w-full bg-slate-800 border border-slate-700 rounded-lg ps-9 pe-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-blue-500" /></div>
        {err && <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200" role="alert">{err}</div>}
        {loading ? <div className="flex justify-center py-8 text-slate-400"><Loader2 className="animate-spin" /></div>
          : shown.length === 0 ? <div className="text-center text-slate-500 text-sm py-6">{t("No devices", "لا أجهزة")}</div>
          : <ul className="space-y-2">{shown.map((d) => (
            <li key={d.id} className="rounded-xl border border-slate-800 bg-slate-800/40 p-3 flex flex-wrap items-center justify-between gap-2" data-testid="md-row">
              <div className="min-w-0">
                <div className="text-sm font-bold text-white flex flex-wrap items-center gap-2">{d.browser ?? "—"} · {d.os ?? "—"}
                  {d.device_id === me && <span className="rounded-full bg-blue-500/15 border border-blue-500/30 text-blue-300 text-[11px] px-2 py-0.5">{t("This device", "هذا الجهاز")}</span>}
                  {d.status === "revoked" && <span className="rounded-full bg-red-500/15 border border-red-500/30 text-red-300 text-[11px] px-2 py-0.5">{t("Revoked", "ملغى")}</span>}</div>
                <div className="text-xs text-slate-400 mt-1"><span dir="ltr">{d.ip ?? "—"}</span> · {t("First seen", "أول ظهور")}: {fmt(d.first_seen_at)} · {t("Last login", "آخر دخول")}: {fmt(d.last_seen_at)}</div>
              </div>
              <button type="button" disabled={busy === d.id} onClick={() => void remove(d)} data-testid="md-remove" className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-red-500/10 border border-red-500/30 text-red-300 hover:bg-red-500/20 text-xs font-bold disabled:opacity-40"><Trash2 size={13} />{t("Remove", "حذف")}</button>
            </li>))}</ul>}
      </div>
    </div>
  );
}
