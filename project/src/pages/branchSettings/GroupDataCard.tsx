// =============================================================
// GroupDataCard.tsx — بيانات المجموعة (المنشأة) المشتركة بين كل الفروع: الاسم القانوني والرقم الضريبي.
// تُحفظ في organizations (لا shops): رقم ضريبي واحد للمجموعة. التعديل لمالك المنشأة فقط (سياسة الأمان)؛ غيره يرى القيم للقراءة.
// بعد الحفظ تُبلَّغ لافتة الجاهزية لتعيد الفحص (حدث نافذة).
// =============================================================
import { useEffect, useState } from "react";
import { Building, FileUp, Save } from "lucide-react";
import { supabase } from "../lib/supabase";
import { useLang } from "../../context/LanguageContext";
import { isValidVat } from "../print/issueReadiness";
import { extractText } from "../accounting/invoiceRead/freeRead";
import { mergeOrgDocs, parseOrgDoc, type OrgDocFacts, type OrgDocMerged } from "../print/orgDocParse";

export const READINESS_EVENT = "mihwar-org-readiness";
const INPUT = "w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-sm text-slate-100";

export interface BranchPatch { commercial_registration?: string; address?: string; city?: string }

export default function GroupDataCard({ orgId, readOnly, onApplyBranch }: { orgId: number; readOnly?: boolean; onApplyBranch?: (p: BranchPatch) => void }) {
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

  const [reading, setReading] = useState(false); const [status, setStatus] = useState(""); const [files, setFiles] = useState<{ name: string; kind: string; ok: boolean; why?: string }[]>([]); const [found, setFound] = useState<OrgDocMerged | null>(null);
  const KIND_AR: Record<string, string> = { vat: t("VAT certificate", "شهادة ضريبة القيمة المضافة"), cr: t("Commercial registration", "السجل التجاري"), address: t("National address proof", "إثبات العنوان الوطني"), unknown: t("Unrecognized", "غير معروف") };

  const readFiles = async (list: FileList | null): Promise<void> => {
    if (!list || list.length === 0) return; setReading(true); setMsg(null); setFound(null);
    const facts: OrgDocFacts[] = []; const rows: { name: string; kind: string; ok: boolean; why?: string }[] = [];
    for (const file of Array.from(list).slice(0, 6)) {
      setStatus(file.name); const on = (s: string): void => setStatus(`${file.name} — ${s}`);
      let r = await extractText(file, on); let f = r.error ? null : parseOrgDoc(r.text, file.name);
      // نص الـPDF الرقمي قد يكون ناقصًا/غير مفيد: نعيد المحاولة بالتعرّف الضوئي على صورة الصفحة
      if ((!f || f.kind === "unknown") && file.type === "application/pdf" && r.error !== "TOO_BIG" && r.error !== "TYPE") { r = await extractText(file, on, { forceOcr: true }); f = r.error ? null : parseOrgDoc(r.text, file.name); }
      if (!f || f.kind === "unknown") { rows.push({ name: file.name, kind: f ? "unknown" : (r.error ?? "OCR"), ok: false, why: !f ? (r.error === "LOAD" ? t("needs internet to load the reader", "يلزم اتصال بالإنترنت لتحميل القارئ") : r.error === "TOO_BIG" ? t("file too large (12MB max)", "الملف كبير (الحد 12MB)") : t("read failed", "فشلت القراءة")) : t("document type not recognized", "لم يُعرف نوع المستند") }); continue; }
      rows.push({ name: file.name, kind: f.kind, ok: true }); facts.push(f);
    }
    setFiles(rows); setStatus(""); setReading(false);
    if (facts.length === 0) { setMsg({ ok: false, text: t("Could not read these files. Use the official PDF/photo of the VAT certificate, commercial registration or national address.", "تعذّرت قراءة الملفات. استخدم ملف PDF أو صورة رسمية لشهادة الضريبة أو السجل التجاري أو العنوان الوطني.") }); return; }
    setFound(mergeOrgDocs(facts));
  };
  const applyFound = (): void => {
    if (!found) return;
    if (found.legalName) setLegal(found.legalName); if (found.vatNumber) setVat(found.vatNumber);
    onApplyBranch?.({ ...(found.crNumber ? { commercial_registration: found.crNumber } : {}), ...(found.address ? { address: found.address } : {}), ...(found.city ? { city: found.city } : {}) });
    setMsg({ ok: true, text: t("Filled from the documents — review, then save group data and the branch.", "تمت التعبئة من المستندات — راجعها ثم احفظ بيانات المجموعة والفرع.") }); setFound(null);
  };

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
      {!readOnly && <div className="mb-3 rounded-xl border border-sky-700/40 bg-sky-500/5 p-3" data-testid="group-docs">
        <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-current px-3 py-2 text-xs font-bold text-sky-200 hover:bg-sky-500/10"><FileUp size={14} aria-hidden="true" />{t("Upload official documents (auto-read)", "رفع المستندات الرسمية (قراءة تلقائية)")}
          <input type="file" multiple accept="application/pdf,image/*" className="sr-only" data-testid="group-docs-input" disabled={reading || !loaded} onChange={(e) => { void readFiles(e.target.files); e.target.value = ""; }} />
        </label>
        <p className="mt-2 text-[11px] text-slate-400">{t("VAT certificate, commercial registration, national address proof. Read on your device — files are not uploaded or stored. You review the values before anything is saved.", "شهادة الضريبة، السجل التجاري، إثبات العنوان الوطني. تُقرأ على جهازك — لا تُرفع الملفات ولا تُخزَّن. تراجع القيم قبل أي حفظ.")}</p>
        {reading && <p role="status" className="mt-2 text-xs text-sky-200">{t("Reading…", "جارٍ القراءة…")} {status}</p>}
        {files.length > 0 && <ul className="mt-2 flex flex-wrap gap-2 text-[11px]">{files.map((f, i) => <li key={i} className={`rounded-full border border-current px-2 py-0.5 ${f.ok ? "text-emerald-200" : "text-red-100"}`}>{f.ok ? KIND_AR[f.kind] : `${t("Unreadable", "تعذّرت القراءة")}: ${f.name.slice(0, 28)} — ${f.why ?? ""}`}</li>)}</ul>}
        {found && <div className="mt-3 rounded-lg border border-slate-700 p-3 text-xs" data-testid="group-docs-found">
          <p className="mb-2 font-bold">{t("Found — please review", "المستخرج — راجعه")}</p>
          <dl className="grid gap-1 md:grid-cols-2">
            {found.legalName && <div><dt className="text-slate-400">{t("Legal name", "الاسم القانوني")}</dt><dd>{found.legalName}</dd></div>}
            {found.vatNumber && <div><dt className="text-slate-400">{t("VAT number", "الرقم الضريبي")}</dt><dd dir="ltr" className="font-mono text-end">{found.vatNumber}</dd></div>}
            {found.crNumber && <div><dt className="text-slate-400">{t("Commercial registration (to the selected branch)", "السجل التجاري (للفرع المحدد)")}</dt><dd dir="ltr" className="font-mono text-end">{found.crNumber}</dd></div>}
            {found.address && <div><dt className="text-slate-400">{t("Address (to the selected branch)", "العنوان (للفرع المحدد)")}</dt><dd>{found.address}{found.city ? ` — ${found.city}` : ""}</dd></div>}
          </dl>
          {found.notes.includes("name_mismatch") && <p role="alert" className="mt-2 text-red-100">{t("The name differs between documents — verify before saving.", "الاسم يختلف بين المستندات — تحقق قبل الحفظ.")}</p>}
          {found.notes.includes("cr_from_vat") && <p className="mt-2 text-sky-200">{t("The registration number came from the VAT certificate; upload the commercial registration to use the unified national number.", "رقم السجل مأخوذ من شهادة الضريبة؛ ارفع شهادة السجل التجاري لاعتماد الرقم الوطني الموحد.")}</p>}
          {found.notes.includes("cr_differs") && <p role="alert" className="mt-2 text-red-100">{t("Registration number differs between the VAT certificate and the commercial registration — the unified number was used.", "رقم السجل يختلف بين شهادة الضريبة والسجل التجاري — اعتُمد الرقم الوطني الموحد.")}</p>}
          {(found.kinds.includes("cr") || found.kinds.includes("address")) && <p className="mt-2 text-sky-200">{t("Scanned documents are read by OCR: double-check numbers and the address (building, postal code).", "المستندات الممسوحة تُقرأ بالتعرّف الضوئي: دقّق الأرقام والعنوان (رقم المبنى والرمز البريدي).")}</p>}
          <button type="button" onClick={applyFound} data-testid="group-docs-apply" className="mt-2 rounded-lg bg-sky-600 px-3 py-1.5 font-bold text-white hover:bg-sky-500">{t("Fill the fields", "تعبئة الحقول")}</button>
        </div>}
      </div>}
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
