// =============================================================
// src/pages/lib/partyImport/PartyImportPage.tsx — استيراد العملاء والموردين من Excel/CSV مع فحص قبل الحفظ.
// يضيف أطرافًا جديدة فقط عبر نفس دالة الإنشاء المعتمدة (create_party_idem)، تحت حساب الأب المحاسبي نفسه كالإنشاء اليدوي.
// لا يعدّل طرفًا قائمًا ولا ينشئ قيودًا. عربي/إنجليزي، بحث ذكي، وضوح في الوضعين.
// =============================================================
import { useEffect, useMemo, useRef, useState } from "react";
import { Download, Upload } from "lucide-react";
import { confirmAsync } from "../../../components/ConfirmDialog";
import { notify } from "../../../components/Toaster";
import { useAuth } from "../../../context/AuthContext";
import { useLang } from "../../../context/LanguageContext";
import * as DB from "../accountingDb";
import type { GLAccount, GLParty } from "../accountingDb";
import { smartMatch } from "../smartSearch";
import { createPartyRpc, newOpId } from "../offlineEntities";
import { PARTY_ISSUE_TXT, PARTY_TEMPLATE_HEADERS, checkParties, findParentAccount, parsePartyRows, type PartyIssue, type PartyKind, type PartyRow } from "./partyImportLogic";

const CARD = "rounded-2xl border border-slate-800 bg-slate-900/60";
const INPUT = "rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100";
const BTN = "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold bg-slate-800 text-slate-100 hover:bg-slate-700 disabled:opacity-40";
const BTN_BLUE = "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold bg-blue-600 text-white hover:bg-blue-500 disabled:opacity-40";

export default function PartyImportPage() {
  const { t, lang } = useLang(); const l2 = lang === "en" ? "en" : "ar";
  const auth = useAuth() as unknown as { ownedShopId: number | null; branches?: { id: number; name: string }[] };
  const branchId = auth.ownedShopId ?? auth.branches?.[0]?.id ?? null;
  const [org, setOrg] = useState<{ id: number; name: string } | null>(null);
  const [accounts, setAccounts] = useState<GLAccount[]>([]); const [parties, setParties] = useState<GLParty[]>([]);
  const [kind, setKind] = useState<PartyKind>("customer");
  const [valid, setValid] = useState<PartyRow[]>([]); const [issues, setIssues] = useState<PartyIssue[]>([]); const [fileName, setFileName] = useState("");
  const [q, setQ] = useState(""); const [busy, setBusy] = useState(false); const [msg, setMsg] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  useEffect(() => { setMsg(null); }, [lang]);
  const keys = useRef(new Map<number, string>()); const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => { let alive = true; (async () => {
    const o = await DB.getOrgForBranch(branchId); if (!alive || !o) return; setOrg(o);
    const [a, p] = await Promise.all([DB.fetchAccounts(o.id), DB.fetchParties(o.id)]); if (alive) { setAccounts(a); setParties(p); }
  })(); return () => { alive = false; }; }, [branchId]);

  const parent = useMemo(() => findParentAccount(accounts, kind), [accounts, kind]);
  const reset = () => { setValid([]); setIssues([]); setFileName(""); setMsg(null); setProgress(null); keys.current = new Map(); if (fileRef.current) fileRef.current.value = ""; };

  const template = async () => {
    const XLSX = await import("xlsx");
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([[...PARTY_TEMPLATE_HEADERS]]), "Parties");
    const ar = l2 === "ar";
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
      [ar ? "العمود" : "Column", ar ? "الوصف" : "Description", ar ? "مطلوب" : "Required"],
      ["name", ar ? "اسم العميل/المورد" : "Customer/supplier name", ar ? "نعم" : "Yes"],
      ["phone", ar ? "الجوال" : "Phone", ar ? "لا" : "No"], ["address", ar ? "العنوان" : "Address", ar ? "لا" : "No"],
      ["tax_number", ar ? "الرقم الضريبي (9–15 رقمًا)" : "Tax number (9–15 digits)", ar ? "لا" : "No"],
      ["credit_days", ar ? "مدة السداد بالأيام (رقم صحيح)" : "Credit days (integer)", ar ? "لا" : "No"], ["notes", ar ? "ملاحظات" : "Notes", ar ? "لا" : "No"],
    ]), ar ? "تعليمات" : "Help");
    XLSX.writeFile(wb, "parties-import-template.xlsx");
  };

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]; if (!f) return; reset(); setFileName(f.name);
    try {
      const XLSX = await import("xlsx");
      const wb = /\.(xlsx|xls)$/i.test(f.name) ? XLSX.read(await f.arrayBuffer(), { type: "array" }) : XLSX.read(await f.text(), { type: "string" });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const raw = ws ? (XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: "", blankrows: false }) as unknown[][]) : [];
      const all = raw.map((r) => r.map((c) => String(c ?? "").trim()));
      const p = parsePartyRows(all);
      if (!p.headerOk) { setMsg(t("The file needs a header row with a «name» column. Use the template.", "الملف يحتاج صف رؤوس فيه عمود «الاسم/name». استخدم القالب.")); return; }
      const c = checkParties(p.rows, parties.filter((x) => x.type === kind || (kind === "supplier" && x.type.startsWith("supplier"))).map((x) => x.name));
      setValid(c.valid); setIssues([...p.issues, ...c.issues].sort((a, b) => a.line - b.line));
      c.valid.forEach((r) => keys.current.set(r.line, newOpId()));
    } catch { setMsg(t("Could not read the file. Use the template.", "تعذّر قراءة الملف. استخدم القالب.")); }
  };

  const run = async () => {
    if (!org || !parent || !valid.length) return;
    if (!navigator.onLine) { setMsg(t("An internet connection is required for import.", "الاستيراد يحتاج اتصالًا بالإنترنت.")); return; }
    const what = kind === "customer" ? t("customers", "عميل") : t("suppliers", "مورد");
    if (!(await confirmAsync({ message: t(`Import ${valid.length} new ${what}? Existing parties are not changed.`, `استيراد ${valid.length} ${what} جديد؟ لا يتغير أي طرف موجود.`) }))) return;
    setBusy(true); let ok = 0, dup = 0; const failed: string[] = []; setProgress({ done: 0, total: valid.length });
    for (let i = 0; i < valid.length; i++) {
      const r = valid[i];
      const res = await createPartyRpc(org.id, { idempotency_key: keys.current.get(r.line) ?? newOpId(), branch_id: branchId, type: kind, name: r.name, account_id: parent.id, credit_days: r.creditDays, phone: r.phone || null, address: r.address || null, tax_number: r.taxNumber || null, notes: r.notes || null });
      if (res.ok) { if (res.duplicate) dup++; else ok++; } else { failed.push(`${r.line}: ${res.missing ? t("creation function not installed", "دالة الإنشاء غير مُركَّبة") : res.error}`); if (res.missing) break; }
      setProgress({ done: i + 1, total: valid.length });
    }
    setBusy(false);
    setMsg(t(`Imported ${ok}${dup ? `, ${dup} already imported` : ""}${failed.length ? `, failed ${failed.length}: ${failed.slice(0, 3).join(" | ")}` : ""}`, `تم استيراد ${ok}${dup ? `، ${dup} مستورد سابقًا` : ""}${failed.length ? `، فشل ${failed.length}: ${failed.slice(0, 3).join(" | ")}` : ""}`));
    if (ok) notify.success(t(`Imported ${ok}`, `تم استيراد ${ok} ✓`));
    if (org) setParties(await DB.fetchParties(org.id));
    if (!failed.length) { setValid([]); setIssues([]); keys.current = new Map(); }
  };

  const shown = useMemo(() => valid.filter((r) => smartMatch(q, r.name, r.phone, r.taxNumber)), [valid, q]);
  const skipped = issues.filter((i) => i.skipped).length;

  return (
    <div className="p-4 md:p-6 space-y-4 text-slate-100" dir={l2 === "ar" ? "rtl" : "ltr"} data-testid="pi-page">
      <div>
        <h1 className="text-xl font-extrabold">{t("Import Customers & Suppliers", "استيراد العملاء والموردين")}</h1>
        <p className="text-xs text-slate-300 mt-1">{t("Adds new parties only, under the standard receivable/payable parent account. Duplicates are skipped; nothing existing is changed.", "يضيف أطرافًا جديدة فقط تحت حساب الأب المحاسبي المعتاد. المكرر يُتخطى ولا يتغير أي طرف موجود.")}</p>
      </div>
      <div className={`${CARD} p-3 flex flex-wrap items-center gap-2`}>
        <select className={INPUT} value={kind} onChange={(e) => { setKind(e.target.value as PartyKind); reset(); }} data-testid="pi-kind"><option value="customer">{t("Customers", "عملاء")}</option><option value="supplier">{t("Suppliers", "موردون")}</option></select>
        <button className={BTN} onClick={() => void template()} data-testid="pi-template"><Download size={13} />{t("Download template", "تنزيل القالب")}</button>
        <button className={BTN_BLUE} onClick={() => fileRef.current?.click()} disabled={busy || !parent} data-testid="pi-upload"><Upload size={13} />{t("Choose file", "اختر ملفًا")}</button>
        <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={(e) => void onFile(e)} />
        {fileName && <span className="text-xs text-slate-300">{fileName}</span>}
        {org && !parent && <span className="text-xs text-amber-300">{t("The parent account (1103 customers / 2101 suppliers) was not found in the chart of accounts.", "لم يُعثر على حساب الأب (1103 العملاء / 2101 الموردون) في دليل الحسابات.")}</span>}
      </div>
      {msg && <div className="rounded-lg border border-slate-700 bg-slate-900 p-3 text-xs text-slate-100">{msg}</div>}
      {progress && busy && <div className="text-xs text-slate-300 tabular-nums">{progress.done} / {progress.total}</div>}

      {(valid.length > 0 || issues.length > 0) && (
        <>
          <div className="grid gap-2 grid-cols-2">
            <div className={`${CARD} p-3`}><div className="text-[11px] text-slate-300">{t("Ready to import", "جاهز للاستيراد")}</div><div className="text-lg font-extrabold tabular-nums text-emerald-300">{valid.length}</div></div>
            <div className={`${CARD} p-3`}><div className="text-[11px] text-slate-300">{t("Skipped", "تم تخطيه")}</div><div className="text-lg font-extrabold tabular-nums text-amber-300">{skipped}</div></div>
          </div>
          {issues.length > 0 && (
            <div className={`${CARD} p-3 max-h-48 overflow-y-auto text-xs space-y-1`}>
              {issues.map((i, k) => <div key={k} className={i.skipped ? "text-amber-200" : "text-slate-300"}>{t("Line", "سطر")} {i.line}{i.name ? ` — ${i.name}` : ""}: {PARTY_ISSUE_TXT[i.kind][l2]}</div>)}
            </div>
          )}
          <div className={`${CARD} p-3 space-y-2`}>
            <div className="flex flex-wrap items-center gap-2">
              <input className={`${INPUT} w-full max-w-xs`} placeholder={t("Search…", "بحث…")} value={q} onChange={(e) => setQ(e.target.value)} data-testid="pi-search" />
              <button className={BTN_BLUE} disabled={busy || !valid.length || !parent} onClick={() => void run()} data-testid="pi-run">{busy ? "…" : t(`Import ${valid.length}`, `استيراد ${valid.length}`)}</button>
              <button className={BTN} onClick={reset} disabled={busy}>{t("Clear", "مسح")}</button>
            </div>
            <div className="overflow-x-auto max-h-[45vh] overflow-y-auto"><table className="w-full text-sm">
              <thead className="sticky top-0 bg-slate-900"><tr className="text-xs text-slate-300 border-b border-slate-800">{[t("Line", "سطر"), t("Name", "الاسم"), t("Phone", "الجوال"), t("Tax number", "الرقم الضريبي"), t("Credit days", "أيام السداد")].map((h) => <th key={h} className="p-2 text-start font-semibold">{h}</th>)}</tr></thead>
              <tbody>{shown.map((r) => <tr key={r.line} className="border-b border-slate-800/60"><td className="p-2 tabular-nums">{r.line}</td><td className="p-2 font-semibold">{r.name}</td><td className="p-2" dir="ltr">{r.phone}</td><td className="p-2" dir="ltr">{r.taxNumber}</td><td className="p-2 tabular-nums">{r.creditDays}</td></tr>)}
                {!shown.length && <tr><td colSpan={5} className="p-4 text-center text-slate-300">{t("Nothing to show.", "لا شيء للعرض.")}</td></tr>}</tbody>
            </table></div>
          </div>
        </>
      )}
    </div>
  );
}
