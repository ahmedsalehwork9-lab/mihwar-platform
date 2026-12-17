// =============================================================
// GroupDataCard.tsx — بيانات المجموعة (المنشأة) المشتركة بين كل الفروع: الاسم القانوني والرقم الضريبي.
// تُحفظ في organizations (لا shops): رقم ضريبي واحد للمجموعة. التعديل لمالك المنشأة فقط (سياسة الأمان)؛ غيره يرى القيم للقراءة.
// بعد الحفظ تُبلَّغ لافتة الجاهزية لتعيد الفحص (حدث نافذة).
// =============================================================
import { useEffect, useState } from "react";
import { Building, Save } from "lucide-react";
import { supabase } from "../lib/supabase";
import { useLang } from "../../context/LanguageContext";
import { isValidVat } from "../print/issueReadiness";

export const READINESS_EVENT = "mihwar-org-readiness";
const INPUT = "w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-sm text-slate-100";

export default function GroupDataCard({ orgId, readOnly }: { orgId: number; readOnly?: boolean }) {
  const { t, isRTL } = useLang();
  const [legal, setLegal] = useState(""); const [vat, setVat] = useState(""); const [country, setCountry] = useState<string | null>(null);
  const [saved, setSaved] = useState({ legal: "", vat: "" });
  const [loaded, setLoaded] = useState(false); const [busy, setBusy] = useState(false); const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    let on = true; setLoaded(false); setMsg(null);
    void supabase.from("organizations").select("legal_name, tax_number, country").eq("id", orgId).maybeSingle().then(({ data }) => {
      if (!on) return; const d = data as { legal_name?: string | null; tax_number?: string | null; country?: string | null } | null;
      const l = d?.legal_name ?? "", v = d?.tax_number ?? ""; setLegal(l); setVat(v); setSaved({ legal: l, vat: v }); setCountry(d?.country ?? null); setLoaded(true);
    });
    return () => { on = false; };
  }, [orgId]);

  const isSA = (country ?? "").toUpperCase() === "SA";
  const vatBad = isSA && vat.trim() !== "" && !isValidVat(vat);
  const dirty = legal.trim() !== saved.legal.trim() || vat.trim() !== saved.vat.trim();

  const save = async (): Promise<void> => {
    if (vatBad) { setMsg({ ok: false, text: t("VAT number must be 15 digits starting and ending with 3.", "الرقم الضريبي يجب أن يكون 15 رقمًا يبدأ وينتهي بـ3.") }); return; }
    setBusy(true); setMsg(null);
    const { data, error } = await supabase.from("organizations").update({ legal_name: legal.trim() || null, tax_number: vat.trim() || null }).eq("id", orgId).select("id");
    setBusy(false);
    if (error || !data || data.length === 0) { setMsg({ ok: false, text: error?.message || t("Only the group owner can change these data.", "بيانات المجموعة يغيّرها مالك المنشأة فقط.") }); return; }
    setSaved({ legal: legal.trim(), vat: vat.trim() }); setMsg({ ok: true, text: t("Group data saved — applies to all branches.", "تم حفظ بيانات المجموعة — تسري على كل الفروع.") });
    try { window.dispatchEvent(new Event(READINESS_EVENT)); } catch { /* ignore */ }
  };

  return (
    <section dir={isRTL ? "rtl" : "ltr"} data-testid="group-data-card" className="mb-4 rounded-2xl border border-emerald-700/40 bg-emerald-500/5 p-4">
      <h3 className="mb-1 flex items-center gap-2 font-bold"><Building size={16} aria-hidden="true" />{t("Group data (shared by all branches)", "بيانات المجموعة (مشتركة لكل الفروع)")}</h3>
      <p className="mb-3 text-xs text-slate-400">{t("One VAT number and legal name for the whole group — used on every invoice, receipt and credit/debit note.", "رقم ضريبي واحد واسم قانوني للمجموعة كلها — يظهر في كل فاتورة وإيصال وإشعار.")}</p>
      <div className="grid gap-3 md:grid-cols-2">
        <label className="block text-xs text-slate-400">{t("Legal name (Arabic, as in the commercial registration)", "الاسم القانوني (بالعربية كما في السجل التجاري)")}
          <input className={INPUT + " mt-1"} data-testid="group-legal" value={legal} onChange={(e) => setLegal(e.target.value)} disabled={!loaded || readOnly} maxLength={200} />
        </label>
        <label className="block text-xs text-slate-400">{t("VAT number", "الرقم الضريبي")}
          <input className={INPUT + " mt-1 font-mono"} data-testid="group-vat" dir="ltr" inputMode="numeric" value={vat} onChange={(e) => setVat(e.target.value.replace(/\s+/g, ""))} disabled={!loaded || readOnly} maxLength={15} placeholder="3XXXXXXXXXXXXX3" aria-invalid={vatBad} />
          {vatBad && <span role="alert" className="mt-1 block text-red-300">{t("15 digits starting and ending with 3", "15 رقمًا يبدأ وينتهي بـ3")}</span>}
        </label>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => void save()} disabled={!dirty || busy || !loaded || !!readOnly} data-testid="group-save" className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-40"><Save size={14} aria-hidden="true" />{t("Save group data", "حفظ بيانات المجموعة")}</button>
        {country && <span className="text-xs text-slate-400">{t("Country", "الدولة")}: {country}{!isSA && " — " + t("ZATCA rules not applied", "قواعد الزكاة غير مطبّقة")}</span>}
        {msg && <span role="status" className={`text-xs ${msg.ok ? "text-emerald-300" : "text-red-300"}`}>{msg.text}</span>}
      </div>
    </section>
  );
}
