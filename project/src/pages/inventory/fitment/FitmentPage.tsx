// =============================================================
// FitmentPage.tsx — توافق الأصناف مع المركبات (ماركة + طراز + مدى سنوات الصنع): إدخال يدوي + استيراد/تصدير Excel + بحث بالمركبة.
// الكتابة عبر RPC فقط وتتطلب صلاحية تعديل المخزون. عربي/إنجليزي، RTL/LTR، بحث ذكي، وضوح في الوضعين.
// =============================================================
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Car, Download, FileUp, Loader2, Plus, RefreshCw, Save, Trash2 } from "lucide-react";
import { useAuth } from "../../../context/AuthContext";
import { useLang } from "../../../context/LanguageContext";
import { smartMatch } from "../../lib/smartSearch";
import { fetchQualityItems } from "../quality/qualityApi";
import { resolveOrgBranches } from "../quality/orgScope";
import { groupByCode, type CodeGroup } from "../alternates/altLogic";
import { exportFitment, downloadFitTemplate, readFitTable } from "./fitmentExcel";
import { fetchFitment, importFitment, setFitment } from "./fitmentApi";
import { IMPORT_ERR_TXT, ROW_ERR_TXT, codesForQuery, fitCount, forCode, makesOf, modelsOf, parseImport, parseYears, validateRow, yearsLabel, type FitRow, type ImportParse } from "./fitmentLogic";

const CARD = "rounded-2xl border border-slate-800 bg-slate-900/60";
const INPUT = "rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100 w-full";
const BTN = "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold bg-slate-800 text-slate-100 hover:bg-slate-700 disabled:opacity-40";
const BTN_P = "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold bg-[#0a58ca] text-[#fff] hover:bg-[#084298] disabled:opacity-40";
type Draft = { make: string; model: string; years: string; notes: string };
const key = (c: string): string => c.trim().toLowerCase();

export default function FitmentPage() {
  const { t, lang } = useLang(); const ar = lang !== "en"; const l2: "ar" | "en" = ar ? "ar" : "en";
  const auth = useAuth() as unknown as { ownedShopId: number | null; can: (p: string, a: "edit") => boolean; readOnly?: boolean };
  const canEdit = !auth.readOnly && auth.can("inventory", "edit");
  const [orgId, setOrgId] = useState(0); const [groups, setGroups] = useState<Map<string, CodeGroup>>(new Map()); const [rows, setRows] = useState<FitRow[]>([]);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(""); const [missing, setMissing] = useState(false); const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [q, setQ] = useState(""); const [vq, setVq] = useState(""); const [onlyFit, setOnlyFit] = useState(false); const [sel, setSel] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft[]>([]); const [saving, setSaving] = useState(false);
  const [imp, setImp] = useState<ImportParse | null>(null); const [impName, setImpName] = useState(""); const [impBusy, setImpBusy] = useState<string | null>(null); const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    setBusy(true); setErr(""); setMissing(false);
    const sc = await resolveOrgBranches(auth.ownedShopId); setOrgId(sc.orgId);
    if (sc.error) { setGroups(new Map()); setRows([]); setErr(t("Pick an active branch of your company first.", "اختر أولًا فرعًا نشطًا من منشأتك.")); setBusy(false); return; }
    const [it, fit] = await Promise.all([fetchQualityItems(sc.branches.map((b) => b.id)), fetchFitment(sc.orgId)]);
    if (it.error) setErr(it.error);
    if (fit.error === "MISSING") setMissing(true); else if (fit.error) setErr(fit.error);
    setGroups(groupByCode(it.items.map((i) => ({ id: i.id, branchId: i.branchId, code: i.code, name: i.name, qty: i.qty })))); setRows(fit.rows); setBusy(false);
  }, [auth.ownedShopId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void load(); }, [load]);

  const counts = useMemo(() => fitCount(rows), [rows]);
  const vehicleCodes = useMemo(() => (vq.trim() ? codesForQuery(rows, vq) : null), [rows, vq]);
  const list = useMemo(() => {
    let all = [...groups.values()];
    if (onlyFit) all = all.filter((g) => counts.has(key(g.code)));
    if (vehicleCodes) all = all.filter((g) => vehicleCodes.has(key(g.code)));
    if (q.trim()) all = all.filter((g) => smartMatch(q, g.code, g.name));
    return all.sort((a, b) => (counts.get(key(b.code)) ?? 0) - (counts.get(key(a.code)) ?? 0) || a.code.localeCompare(b.code)).slice(0, 100);
  }, [groups, q, onlyFit, counts, vehicleCodes]);
  const cur = sel ? groups.get(sel) ?? null : null;
  const names = useMemo(() => { const m = new Map<string, string>(); for (const g of groups.values()) m.set(key(g.code), g.name); return m; }, [groups]);
  const makes = useMemo(() => makesOf(rows), [rows]);

  const pick = (g: CodeGroup) => { setSel(g.key); setMsg(null); setDraft(forCode(rows, g.code).map((r) => ({ make: r.make, model: r.model, years: r.yearFrom == null ? "" : yearsLabel(r, "en").replace("–", "-"), notes: r.notes }))); };
  const dirty = useMemo(() => {
    if (!cur) return false; const base = forCode(rows, cur.code).map((r) => `${r.make}|${r.model}|${r.yearFrom == null ? "" : yearsLabel(r, "en").replace("–", "-")}|${r.notes}`);
    return JSON.stringify(base) !== JSON.stringify(draft.map((d) => `${d.make}|${d.model}|${d.years.trim()}|${d.notes}`));
  }, [cur, rows, draft]);
  const parsed = useMemo(() => draft.map((d) => { const y = parseYears(d.years); const r = { make: d.make, model: d.model, yearFrom: y.ok ? y.from : null, yearTo: y.ok ? y.to : null, notes: d.notes }; return { r, err: y.ok ? validateRow(r) : ("YEARS" as const) }; }), [draft]);
  const bad = parsed.some((p) => p.err);
  const upd = (i: number, k: keyof Draft, v: string) => setDraft((d) => d.map((x, j) => (j === i ? { ...x, [k]: v } : x)));

  const save = async () => {
    if (!cur || !orgId || bad) return; setSaving(true); setMsg(null);
    const r = await setFitment(orgId, cur.code, parsed.map((p) => ({ code: cur.code, ...p.r }))); setSaving(false);
    if (!r.ok) { setMsg({ ok: false, text: r.kind === "MISSING" ? t("Vehicle fitment is not enabled on the server yet.", "توافق المركبات غير مفعّل على الخادم بعد.") : r.kind === "NOT_ALLOWED" ? t("You don't have permission to edit fitment.", "لا تملك صلاحية تعديل التوافق.") : r.error || "" }); return; }
    setMsg({ ok: true, text: t("Fitment saved.", "تم حفظ التوافق.") }); const f = await fetchFitment(orgId); if (!f.error) { setRows(f.rows); }
  };

  const onFile = async (f: File | null) => {
    if (!f) return; setMsg(null); setImpName(f.name);
    try { setImp(parseImport(await readFitTable(f))); } catch { setImp(null); setMsg({ ok: false, text: t("Could not read the file.", "تعذّرت قراءة الملف.") }); }
    if (fileRef.current) fileRef.current.value = "";
  };
  const known = useMemo(() => (imp ? imp.rows.filter((r) => groups.has(key(r.code)) || [...groups.values()].some((g) => key(g.code) === key(r.code))) : []), [imp, groups]);
  const unknownRows = imp ? imp.rows.length - known.length : 0;
  const runImport = async () => {
    if (!imp || !orgId || !known.length) return; setImpBusy("0%"); setMsg(null);
    const r = await importFitment(orgId, known, (d, tot) => setImpBusy(`${Math.round((d / tot) * 100)}%`)); setImpBusy(null);
    if (r.error) { setMsg({ ok: false, text: r.error === "MISSING" ? t("Vehicle fitment is not enabled on the server yet.", "توافق المركبات غير مفعّل على الخادم بعد.") : r.error === "NOT_ALLOWED" ? t("You don't have permission to edit fitment.", "لا تملك صلاحية تعديل التوافق.") : r.error }); return; }
    setMsg({ ok: true, text: t(`Imported ${r.inserted} · duplicates ${r.duplicates} · unknown codes ${r.unknown} · invalid ${r.invalid}`, `أُضيف ${r.inserted} · مكرر ${r.duplicates} · كود غير معروف ${r.unknown} · غير صالح ${r.invalid}`) });
    setImp(null); const f = await fetchFitment(orgId); if (!f.error) { setRows(f.rows); if (cur) setDraft(forCode(f.rows, cur.code).map((x) => ({ make: x.make, model: x.model, years: x.yearFrom == null ? "" : yearsLabel(x, "en").replace("–", "-"), notes: x.notes }))); }
  };

  return (
    <div className="space-y-4 p-4" dir={ar ? "rtl" : "ltr"} data-testid="fitment-page">
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div><h1 className="flex items-center gap-2 text-lg font-extrabold text-white"><Car size={18} />{t("Vehicle fitment", "توافق الأصناف مع المركبات")}</h1>
          <p className="text-xs text-slate-400">{t("Link each item to the vehicles it fits (make + model + years). Fitment is per item code across all branches.", "اربط كل صنف بالمركبات التي يناسبها (ماركة + طراز + سنوات الصنع). التوافق على مستوى كود الصنف لكل الفروع.")}</p></div>
        <div className="flex gap-2 flex-wrap">
          <button type="button" className={BTN} onClick={() => void downloadFitTemplate(l2)} data-testid="fit-template"><Download size={14} />{t("Template", "قالب Excel")}</button>
          <button type="button" className={BTN} disabled={!rows.length} onClick={() => void exportFitment(rows, names, l2)} data-testid="fit-export"><Download size={14} />{t("Export", "تصدير")}</button>
          {canEdit && <button type="button" className={BTN} disabled={missing} onClick={() => fileRef.current?.click()} data-testid="fit-import"><FileUp size={14} />{t("Import Excel", "استيراد Excel")}</button>}
          <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={(e) => void onFile(e.target.files?.[0] ?? null)} />
          <button type="button" className={BTN} onClick={() => void load()} disabled={busy}><RefreshCw size={14} className={busy ? "animate-spin" : ""} />{t("Refresh", "تحديث")}</button>
        </div>
      </div>

      {missing && <div className="text-xs text-amber-200 bg-amber-500/10 border border-amber-500/30 rounded-xl px-3 py-2" data-testid="fit-missing">{t("Vehicle fitment is not enabled on the server yet.", "توافق المركبات غير مفعّل على الخادم بعد.")}</div>}
      {err && <div className="text-xs text-red-300 bg-red-500/10 border border-red-500/30 rounded-xl px-3 py-2">{err}</div>}
      {msg && <div className={`text-xs rounded-xl px-3 py-2 border ${msg.ok ? "text-emerald-200 bg-emerald-500/10 border-emerald-500/30" : "text-red-300 bg-red-500/10 border-red-500/30"}`} data-testid="fit-msg">{msg.text}</div>}

      {imp && (
        <div className={`${CARD} p-3 space-y-2`} data-testid="fit-import-preview">
          <div className="text-sm font-bold text-white">{t("Import preview", "معاينة الاستيراد")} — <span dir="ltr">{impName}</span></div>
          {imp.errors.some((e) => e.reason === "NO_HEADER") ? <div className="text-xs text-red-300">{IMPORT_ERR_TXT.NO_HEADER[l2]}</div> : (
            <div className="text-xs text-slate-200 space-y-1">
              <div>{t(`Rows read: ${imp.total} · valid: ${imp.rows.length} · will be added: ${known.length} · unknown codes: ${unknownRows} · rejected: ${imp.errors.length}`, `الصفوف المقروءة: ${imp.total} · صالحة: ${imp.rows.length} · ستُضاف: ${known.length} · أكواد غير موجودة: ${unknownRows} · مرفوضة: ${imp.errors.length}`)}</div>
              <div className="text-slate-400">{t("Import only adds; existing fitment is never removed or changed.", "الاستيراد إضافة فقط؛ لا يُحذف أي توافق موجود ولا يُعدَّل.")}</div>
              {imp.errors.length > 0 && <ul className="max-h-28 overflow-auto text-red-300 list-disc ps-5">{imp.errors.slice(0, 30).map((e, i) => <li key={i}>{t("Line", "السطر")} {e.line}: {IMPORT_ERR_TXT[e.reason][l2]}</li>)}</ul>}
            </div>)}
          <div className="flex gap-2">
            <button type="button" className={BTN_P} disabled={!known.length || impBusy !== null} onClick={() => void runImport()} data-testid="fit-import-run">{impBusy ? <><Loader2 size={14} className="animate-spin" />{impBusy}</> : <><FileUp size={14} />{t("Import", "استيراد")} ({known.length})</>}</button>
            <button type="button" className={BTN} disabled={impBusy !== null} onClick={() => setImp(null)}>{t("Cancel", "إلغاء")}</button>
          </div>
        </div>)}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div className={`${CARD} p-3 space-y-2`}>
          <input className={INPUT} value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Search item code or name…", "ابحث بكود الصنف أو اسمه…")} data-testid="fit-q" />
          <input className={INPUT} value={vq} onChange={(e) => setVq(e.target.value)} placeholder={t("Find items by vehicle: e.g. Isuzu D-Max 2015", "ابحث بالمركبة: مثال إيسوزو ديماكس 2015")} data-testid="fit-vq" />
          <label className="flex items-center gap-2 text-xs text-slate-300"><input type="checkbox" checked={onlyFit} onChange={(e) => setOnlyFit(e.target.checked)} />{t("Only items with fitment", "الأصناف التي لها توافق فقط")}</label>
          <div className="text-[11px] text-slate-400">{t(`${rows.length} fitment rows · ${counts.size} items`, `${rows.length} سطر توافق · ${counts.size} صنف`)}</div>
          <ul className="max-h-[28rem] overflow-auto divide-y divide-slate-800" data-testid="fit-list">
            {list.map((g) => (
              <li key={g.key}><button type="button" onClick={() => pick(g)} className={`w-full text-start px-2 py-2 text-sm hover:bg-slate-800/70 rounded-lg ${sel === g.key ? "bg-slate-800" : ""}`}>
                <div className="flex justify-between gap-2"><span dir="ltr" className="font-bold text-white">{g.code}</span>{(counts.get(key(g.code)) ?? 0) > 0 && <span className="text-[11px] rounded-full bg-emerald-500/20 text-emerald-300 px-2 tabular-nums" dir="ltr">{counts.get(key(g.code))}</span>}</div>
                <div className="text-xs text-slate-400 truncate">{g.name}</div></button></li>))}
            {!list.length && !busy && <li className="p-4 text-center text-xs text-slate-400">{t("No matching items.", "لا توجد أصناف مطابقة.")}</li>}
          </ul>
        </div>

        <div className={`${CARD} p-3 space-y-3`} data-testid="fit-editor">
          {!cur ? <div className="p-8 text-center text-sm text-slate-400">{t("Pick an item to view or edit its vehicles.", "اختر صنفًا لعرض مركباته أو تعديلها.")}</div> : (<>
            <div><div className="text-sm font-extrabold text-white" dir="ltr">{cur.code}</div><div className="text-xs text-slate-400">{cur.name}</div></div>
            <datalist id="fit-makes">{makes.map((m) => <option key={m} value={m} />)}</datalist>
            <div className="space-y-2">
              {draft.map((d, i) => { const p = parsed[i]; return (
                <div key={i} className="grid gap-2 grid-cols-2 md:grid-cols-[1fr_1fr_8rem_1fr_auto] items-start" data-testid="fit-row">
                  <input className={INPUT} list="fit-makes" value={d.make} disabled={!canEdit} onChange={(e) => upd(i, "make", e.target.value)} placeholder={t("Make", "الماركة")} />
                  <input className={INPUT} list={`fit-models-${i}`} value={d.model} disabled={!canEdit} onChange={(e) => upd(i, "model", e.target.value)} placeholder={t("Model", "الطراز")} />
                  <datalist id={`fit-models-${i}`}>{modelsOf(rows, d.make).map((m) => <option key={m} value={m} />)}</datalist>
                  <input className={INPUT} dir="ltr" value={d.years} disabled={!canEdit} onChange={(e) => upd(i, "years", e.target.value)} placeholder="2012-2019" />
                  <input className={INPUT} value={d.notes} disabled={!canEdit} onChange={(e) => upd(i, "notes", e.target.value)} placeholder={t("Note", "ملاحظة")} />
                  {canEdit && <button type="button" className={BTN} onClick={() => setDraft((x) => x.filter((_, j) => j !== i))} aria-label={t("Remove", "حذف")}><Trash2 size={14} /></button>}
                  {p.err && <div className="col-span-full text-[11px] text-red-300">{ROW_ERR_TXT[p.err][l2]}</div>}
                </div>); })}
              {!draft.length && <div className="text-xs text-slate-400">{t("No vehicles linked to this item yet.", "لا توجد مركبات مرتبطة بهذا الصنف بعد.")}</div>}
            </div>
            {canEdit ? <div className="flex gap-2 flex-wrap">
              <button type="button" className={BTN} disabled={draft.length >= 100} onClick={() => setDraft((x) => [...x, { make: "", model: "", years: "", notes: "" }])} data-testid="fit-add"><Plus size={14} />{t("Add vehicle", "إضافة مركبة")}</button>
              <button type="button" className={BTN_P} disabled={saving || !dirty || bad || missing} onClick={() => void save()} data-testid="fit-save">{saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}{t("Save", "حفظ")}</button>
            </div> : <div className="text-xs text-slate-400">{t("View only — you need inventory edit permission.", "عرض فقط — تحتاج صلاحية تعديل المخزون.")}</div>}
            <div className="text-[11px] text-slate-400">{t("Years: «2012-2019» or one year; empty means all years.", "السنوات: «2012-2019» أو سنة واحدة؛ الفارغ يعني كل السنوات.")}</div>
          </>)}
        </div>
      </div>
    </div>
  );
}
