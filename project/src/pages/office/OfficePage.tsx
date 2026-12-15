// =============================================================
// OfficePage.tsx — مركز المكتب (المرحلة 1): دفتر المعلومات المهمة.
// بنوك (للمدير)، جهات اتصال، مستندات بتنبيه انتهاء، ملاحظات. نسخ ومشاركة كنص جاهز.
// عربي/إنجليزي + RTL، بحث ذكي، منتقي التاريخ المشترك، واضح في الوضعين. لا كلمات مرور.
// =============================================================
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Building2, Paperclip, Upload, X, Copy, Eye, EyeOff, FileText, MessageCircle, Pencil, Phone, Pin, PinOff, Plus, Search, Share2, StickyNote, Trash2, Briefcase } from "lucide-react";
import { notify } from "../../components/Toaster";
import { confirmAsync } from "../../components/ConfirmDialog";
import DatePicker from "../../components/ui/DatePicker";
import DocScanQueue from "../../components/docScan/DocScanQueue";
import SearchSelect from "../../components/ui/SearchSelect";
import { useAuth } from "../../context/AuthContext";
import { useLang } from "../../context/LanguageContext";
import * as DB from "../lib/accountingDb";
import { smartMatch } from "../lib/smartSearch";
import * as API from "./officeApi";
import TasksPanel from "./TasksPanel";
import AccessLogPanel from "./AccessLogPanel";
import { KINDS, checkFile, fmtSize, bankShareText, cleanIban, contactShareText, daysUntil, expiryAlerts, expiryStatus, groupIban, maskIban, searchText, sortItems, validateItem, whatsappNumber, type FormErr, type OfficeData, type OfficeFile, type OfficeItem, type OfficeKind } from "./officeLogic";

const CARD = "rounded-2xl border border-slate-800 bg-slate-900/60";
const INPUT = "w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100";
const LBL = "block text-[11px] font-bold text-slate-400 mb-1";
const BTN = "inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2 py-1 text-xs text-slate-200 hover:bg-slate-700";

type Party = { id: number; name: string };
type Form = { id: number | null; kind: OfficeKind; title: string; data: OfficeData; party_id: number | null; expires_on: string; pinned: boolean };
const emptyForm = (kind: OfficeKind): Form => ({ id: null, kind, title: "", data: {}, party_id: null, expires_on: "", pinned: false });

export default function OfficePage(): JSX.Element {
  const { t, lang } = useLang();
  const auth = useAuth() as unknown as { ownedShopId: number | null; branches?: { id: number }[]; isAdmin: boolean; permissions: string[] | null };
  const isAdmin = !!auth.isAdmin;
  // البنوك: للمدير أو لمن مُنح «office-bank» صراحةً (والتحقق الفعلي في القاعدة)
  const canBank = isAdmin || (Array.isArray(auth.permissions) && auth.permissions.includes("office-bank"));
  const L = (lang === "ar" ? "ar" : "en") as "ar" | "en";
  const [org, setOrg] = useState<{ id: number; name: string } | null>(null);
  const [items, setItems] = useState<OfficeItem[]>([]);
  const [available, setAvailable] = useState(true);
  const [loading, setLoading] = useState(true);
  const [parties, setParties] = useState<Party[]>([]);
  const [tab, setTab] = useState<"all" | OfficeKind>("all");
  const [q, setQ] = useState("");
  const [revealed, setRevealed] = useState<Set<number>>(new Set());
  const [form, setForm] = useState<Form | null>(null);
  const [err, setErr] = useState<FormErr | null>(null);
  const [busy, setBusy] = useState(false);
  const [section, setSection] = useState<"info" | "tasks" | "log">("info");
  const [scan, setScan] = useState<File[] | null>(null);
  const [fileBusy, setFileBusy] = useState(false);
  const newPaths = useRef<string[]>([]); const removedPaths = useRef<string[]>([]);
  useEffect(() => { if (form === null) { newPaths.current = []; removedPaths.current = []; } }, [form]);

  const kinds = useMemo(() => KINDS.filter((k) => k !== "bank" || canBank), [canBank]);
  const KIND_LBL: Record<OfficeKind, string> = { bank: t("Bank details", "بيانات البنوك"), contact: t("Contacts", "جهات الاتصال"), document: t("Documents", "المستندات"), note: t("Notes", "ملاحظات") };
  const KIND_ONE: Record<OfficeKind, string> = { bank: t("bank account", "حساب بنكي"), contact: t("contact", "جهة اتصال"), document: t("document", "مستند"), note: t("note", "ملاحظة") };
  const ERR: Record<FormErr, string> = { title: t("Title is required.", "العنوان مطلوب."), iban: t("IBAN is not valid.", "رقم الآيبان غير صحيح."), date: t("Invalid date.", "تاريخ غير صحيح."), phone: t("Phone number looks wrong.", "رقم الجوال غير صحيح.") };

  useEffect(() => { let on = true; void (async () => { const o = await DB.getOrgForBranch(auth.ownedShopId ?? auth.branches?.[0]?.id ?? null); if (on && o) setOrg(o); })(); return () => { on = false; }; }, [auth.ownedShopId, auth.branches]);

  const load = useCallback(async () => {
    if (!org) return;
    setLoading(true);
    const [r, ps] = await Promise.all([API.fetchItems(org.id), DB.fetchParties(org.id).catch(() => [])]);
    setItems(r.items); setAvailable(r.available);
    setParties((ps as { id: number; name: string; is_active?: boolean }[]).filter((p) => p.is_active !== false).map((p) => ({ id: p.id, name: p.name })));
    setLoading(false);
  }, [org]);
  useEffect(() => { void load(); }, [load]);

  const partyName = useMemo(() => new Map(parties.map((p) => [p.id, p.name])), [parties]);
  const alerts = useMemo(() => expiryAlerts(items), [items]);
  const shown = useMemo(() => sortItems(items.filter((x) => (tab === "all" || x.kind === tab) && (!q.trim() || smartMatch(searchText(x, x.party_id != null ? partyName.get(x.party_id) : undefined), q)))), [items, tab, q, partyName]);

  const copy = async (it: OfficeItem, text: string, action: "copy" | "share"): Promise<void> => {
    try { await navigator.clipboard.writeText(text); notify(t("Copied.", "تم النسخ.")); } catch { notify(t("Could not copy.", "تعذّر النسخ.")); return; }
    if (it.kind === "bank") void API.logAccess(it.id, action);
  };
  const toggleReveal = (it: OfficeItem): void => {
    setRevealed((s) => { const n = new Set(s); if (n.has(it.id)) n.delete(it.id); else { n.add(it.id); void API.logAccess(it.id, "reveal"); } return n; });
  };
  const FILE_ERR = { size: t("File is larger than 10 MB.", "الملف أكبر من 10 ميجابايت."), type: t("Only PDF, images, Word or Excel files.", "الأنواع المسموحة: PDF وصور وWord وExcel."), count: t("Maximum 8 files per document.", "الحد الأقصى 8 ملفات للمستند."), empty: t("The file is empty.", "الملف فارغ.") };
  const uploadFiles = async (list: File[]): Promise<void> => {
    if (!org || list.length === 0) return;
    setFileBusy(true);
    let count = form?.data.files?.length ?? 0;
    for (const f of list) {
      const bad = checkFile(f, count); if (bad) { notify(`${f.name}: ${FILE_ERR[bad]}`); continue; }
      const r = await API.uploadOfficeFile(org.id, f);
      if (!r.ok) { notify(t("Upload failed: ", "تعذّر الرفع: ") + r.error); continue; }
      count++; newPaths.current.push(r.file.path);
      setForm((cur) => (cur ? { ...cur, data: { ...cur.data, files: [...(cur.data.files ?? []), r.file] } } : cur));
    }
    setFileBusy(false);
  };
  const pickFiles = (list: FileList | null): void => {
    const arr = list ? Array.from(list) : []; if (!arr.length) return;
    const imgs = arr.filter((f) => /^image\/(png|jpe?g|webp)$/i.test(f.type)); const rest = arr.filter((f) => !imgs.includes(f));
    if (rest.length) void uploadFiles(rest);
    if (imgs.length) setScan(imgs);
  };
  const dropFile = (f: OfficeFile): void => {
    if (newPaths.current.includes(f.path)) { newPaths.current = newPaths.current.filter((x) => x !== f.path); if (org) void API.removeOfficeFiles(org.id, [f.path]); } else removedPaths.current.push(f.path);
    setForm((cur) => (cur ? { ...cur, data: { ...cur.data, files: (cur.data.files ?? []).filter((x) => x.path !== f.path) } } : cur));
  };
  const cancelForm = (): void => { if (org && newPaths.current.length) void API.removeOfficeFiles(org.id, newPaths.current); setForm(null); };
  const openFile = async (f: OfficeFile): Promise<void> => { const u = await API.officeFileUrl(f.path); if (u) window.open(u, "_blank", "noopener"); else notify(t("Could not open the file.", "تعذّر فتح الملف.")); };
  const save = async (): Promise<void> => {
    if (!org || !form) return;
    const e = validateItem(form.kind, form.title, form.data, form.expires_on);
    if (e) { setErr(e); return; }
    setErr(null); setBusy(true);
    const data: OfficeData = { ...form.data, ...(form.data.iban ? { iban: cleanIban(form.data.iban) } : {}) };
    const r = await API.saveItem(org.id, form.id, { kind: form.kind, title: form.title, data, party_id: form.party_id, expires_on: form.expires_on || null, pinned: form.pinned });
    setBusy(false);
    if (!r.ok) { notify(t("Could not save: ", "تعذّر الحفظ: ") + (r.error ?? "")); return; }
    if (removedPaths.current.length) void API.removeOfficeFiles(org.id, removedPaths.current);
    newPaths.current = []; removedPaths.current = [];
    notify(t("Saved.", "تم الحفظ.")); setForm(null); void load();
  };
  const remove = async (it: OfficeItem): Promise<void> => {
    if (!org || !(await confirmAsync(t(`Delete "${it.title}"?`, `حذف «${it.title}»؟`)))) return;
    const r = await API.deleteItem(org.id, it.id);
    if (!r.ok) { notify(t("Could not delete: ", "تعذّر الحذف: ") + (r.error ?? "")); return; }
    if (it.data.files?.length) void API.removeOfficeFiles(org.id, it.data.files.map((f) => f.path));
    void load();
  };
  const pin = async (it: OfficeItem): Promise<void> => { if (org && (await API.togglePin(org.id, it.id, !it.pinned))) void load(); };
  const setData = (patch: Partial<OfficeData>): void => setForm((f) => (f ? { ...f, data: { ...f.data, ...patch } } : f));

  const row = (label: string, value: string | undefined, extra?: JSX.Element): JSX.Element | null => value ? (
    <div className="flex items-start gap-2 text-sm"><span className="text-[11px] text-slate-400 w-24 shrink-0 pt-0.5">{label}</span><span className="text-slate-100 break-all flex-1" dir="auto">{value}</span>{extra}</div>
  ) : null;

  const renderItem = (it: OfficeItem): JSX.Element => {
    const d = it.data; const st = expiryStatus(it.expires_on); const n = daysUntil(it.expires_on);
    const pn = it.party_id != null ? partyName.get(it.party_id) : undefined;
    const Icon = it.kind === "bank" ? Building2 : it.kind === "contact" ? Phone : it.kind === "document" ? FileText : StickyNote;
    const wa = it.kind === "contact" ? whatsappNumber(d.whatsapp || d.phone) : "";
    return (
      <div key={it.id} className={`${CARD} p-3 space-y-2`} data-testid={`office-item-${it.id}`}>
        <div className="flex items-center gap-2">
          <Icon size={16} className="text-blue-400 shrink-0" />
          <div className="font-bold text-slate-100 flex-1 min-w-0 truncate" dir="auto">{it.title}</div>
          {st === "expired" && <span className="text-[10px] font-bold text-red-300 border border-red-500/40 rounded px-1.5 py-0.5" data-testid="office-expired">{t("Expired", "منتهي")}</span>}
          {st === "soon" && <span className="text-[10px] font-bold text-amber-300 border border-amber-500/40 rounded px-1.5 py-0.5" data-testid="office-soon">{t(`${n} days left`, `باقي ${n} يوم`)}</span>}
          <button className={BTN} onClick={() => void pin(it)} aria-label={t("Pin", "تثبيت")}>{it.pinned ? <PinOff size={13} /> : <Pin size={13} />}</button>
        </div>
        {pn && <div className="text-xs text-slate-300">{t("Linked to", "مرتبط بـ")}: <span className="font-bold">{pn}</span></div>}
        {it.kind === "bank" && (<>
          {row(t("Bank", "البنك"), d.bank)}{row(t("Beneficiary", "المستفيد"), d.holder)}
          {d.iban && row("IBAN", revealed.has(it.id) ? groupIban(d.iban) : maskIban(d.iban),
            <span className="flex gap-1 shrink-0"><button className={BTN} onClick={() => toggleReveal(it)} data-testid="office-reveal">{revealed.has(it.id) ? <EyeOff size={13} /> : <Eye size={13} />}</button><button className={BTN} onClick={() => void copy(it, cleanIban(d.iban ?? ""), "copy")} data-testid="office-copy-iban"><Copy size={13} /></button></span>)}
          {row(t("Account no.", "رقم الحساب"), d.account)}{row("SWIFT", d.swift)}
        </>)}
        {it.kind === "contact" && (<>
          {row(t("Contact", "المسؤول"), d.person ? `${d.person}${d.role ? ` — ${d.role}` : ""}` : undefined)}
          {row(t("Phone", "الجوال"), d.phone, d.phone ? <a className={BTN} href={`tel:${d.phone.replace(/\s/g, "")}`}><Phone size={13} /></a> : undefined)}
          {row(t("Email", "البريد"), d.email)}
        </>)}
        {it.kind === "document" && (<>{row(t("Number", "الرقم"), d.number)}{row(t("Issuer", "الجهة"), d.issuer)}{row(t("Expires", "ينتهي"), it.expires_on ?? undefined)}{(d.files ?? []).length > 0 && <div className="flex flex-wrap gap-1.5" data-testid="office-files">{(d.files ?? []).map((f) => <button key={f.path} className={BTN} onClick={() => void openFile(f)} title={fmtSize(f.size)}><Paperclip size={12} /><span className="max-w-[160px] truncate" dir="auto">{f.name}</span></button>)}</div>}</>)}
        {it.kind === "note" && row(t("Note", "الملاحظة"), d.body)}
        {it.kind !== "note" && row(t("Notes", "ملاحظات"), d.note)}
        <div className="flex flex-wrap gap-1.5 pt-1">
          {it.kind === "bank" && <button className={BTN} onClick={() => void copy(it, bankShareText(it, L), "share")} data-testid="office-share"><Share2 size={13} />{t("Copy as message", "نسخ كرسالة جاهزة")}</button>}
          {it.kind === "contact" && <button className={BTN} onClick={() => void copy(it, contactShareText(it, L), "share")}><Share2 size={13} />{t("Copy as text", "نسخ كنص")}</button>}
          {wa && <a className={BTN} href={`https://wa.me/${wa}`} target="_blank" rel="noopener noreferrer" data-testid="office-wa"><MessageCircle size={13} />WhatsApp</a>}
          <button className={BTN} onClick={() => { setErr(null); setForm({ id: it.id, kind: it.kind, title: it.title, data: { ...it.data }, party_id: it.party_id, expires_on: it.expires_on ?? "", pinned: it.pinned }); }}><Pencil size={13} />{t("Edit", "تعديل")}</button>
          <button className={`${BTN} !text-red-300`} onClick={() => void remove(it)}><Trash2 size={13} />{t("Delete", "حذف")}</button>
        </div>
      </div>
    );
  };

  const field = (label: string, key: Exclude<keyof OfficeData, "files">, opts?: { ltr?: boolean; area?: boolean }): JSX.Element => (
    <div><label className={LBL}>{label}</label>
      {opts?.area
        ? <textarea className={INPUT} rows={3} dir="auto" value={form?.data[key] ?? ""} onChange={(e) => setData({ [key]: e.target.value })} />
        : <input className={INPUT} dir={opts?.ltr ? "ltr" : "auto"} value={form?.data[key] ?? ""} onChange={(e) => setData({ [key]: e.target.value })} />}
    </div>
  );

  return (
    <div className="space-y-4" data-testid="office-page">
      <div className="flex flex-wrap items-center gap-2">
        <Briefcase size={18} className="text-blue-400" />
        <h2 className="text-lg font-bold text-white flex-1">{t("Office Center", "مركز المكتب")}</h2>
        <button className={`${BTN} ${section === "info" ? "!bg-blue-600 !text-white !border-blue-500" : ""}`} onClick={() => setSection("info")} data-testid="office-sec-info">{t("Info book", "دفتر المعلومات")}</button>
        <button className={`${BTN} ${section === "tasks" ? "!bg-blue-600 !text-white !border-blue-500" : ""}`} onClick={() => setSection("tasks")} data-testid="office-sec-tasks">{t("Tasks", "المهام")}</button>
        {isAdmin && <button className={`${BTN} ${section === "log" ? "!bg-blue-600 !text-white !border-blue-500" : ""}`} onClick={() => setSection("log")} data-testid="office-sec-log">{t("Access log", "سجل الاطلاع")}</button>}
        {section === "info" && available && kinds.map((k) => <button key={k} className={BTN} onClick={() => { setErr(null); setForm(emptyForm(k)); }} data-testid={`office-new-${k}`}><Plus size={13} />{KIND_ONE[k]}</button>)}
      </div>

      {section === "tasks" && org && <TasksPanel orgId={org.id} parties={parties} />}
      {section === "log" && isAdmin && org && <AccessLogPanel orgId={org.id} />}
      {section === "info" && !available && <div className={`${CARD} p-4 text-sm text-amber-300`} role="alert" data-testid="office-unavailable">{t("The Office Center tables are not set up yet. Ask the administrator to apply the setup script.", "جداول مركز المكتب غير مفعّلة بعد. اطلب من المسؤول تطبيق سكربت الإعداد.")}</div>}

      {section === "info" && alerts.length > 0 && (
        <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-3 space-y-1" data-testid="office-alerts">
          <div className="flex items-center gap-2 text-sm font-bold text-amber-300"><AlertTriangle size={15} />{t("Documents needing attention", "مستندات تحتاج متابعة")}</div>
          {alerts.map((a) => { const n = daysUntil(a.expires_on) ?? 0; return <div key={a.id} className="text-xs text-slate-200">{a.title} — {n < 0 ? t(`expired ${-n} days ago`, `منتهي منذ ${-n} يوم`) : t(`expires in ${n} days`, `ينتهي بعد ${n} يوم`)}</div>; })}
        </div>
      )}

      {section === "info" && available && (
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[200px]"><Search size={14} className="absolute top-2.5 start-2.5 text-slate-400" /><input className={`${INPUT} ps-8`} placeholder={t("Search name, phone, bank, note…", "ابحث بالاسم أو الجوال أو البنك أو الملاحظة…")} value={q} onChange={(e) => setQ(e.target.value)} data-testid="office-search" /></div>
          <div className="flex flex-wrap gap-1">
            {(["all", ...kinds] as const).map((k) => <button key={k} onClick={() => setTab(k)} className={`${BTN} ${tab === k ? "!bg-blue-600 !text-white !border-blue-500" : ""}`} data-testid={`office-tab-${k}`}>{k === "all" ? t("All", "الكل") : KIND_LBL[k]}</button>)}
          </div>
        </div>
      )}

      {section === "info" && available && !loading && shown.length === 0 && <div className={`${CARD} p-6 text-center text-sm text-slate-300`} data-testid="office-empty">{items.length ? t("No matches.", "لا توجد نتائج.") : t("Nothing here yet. Add your first item with the buttons above.", "لا يوجد شيء بعد. أضف أول عنصر من الأزرار بالأعلى.")}</div>}
      {section === "info" && <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{shown.map(renderItem)}</div>}

      {section === "info" && form && (
        <div className="fixed inset-0 z-[90] bg-black/60 flex items-center justify-center p-3" role="dialog" aria-modal="true" data-testid="office-form">
          <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl border border-slate-700 bg-slate-900 p-4 space-y-3">
            <h3 className="font-bold text-white">{form.id == null ? t("New ", "إضافة ") : t("Edit ", "تعديل ")}{KIND_ONE[form.kind]}</h3>
            <div><label className={LBL}>{form.kind === "bank" ? t("Label (e.g. Al Rajhi - main)", "الاسم (مثل: الراجحي - الرئيسي)") : t("Title", "العنوان")}</label><input className={INPUT} dir="auto" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} data-testid="office-f-title" /></div>
            {form.kind === "bank" && (<>{field(t("Bank", "البنك"), "bank")}{field(t("Beneficiary name", "اسم المستفيد"), "holder")}{field("IBAN", "iban", { ltr: true })}{field(t("Account number", "رقم الحساب"), "account", { ltr: true })}{field("SWIFT", "swift", { ltr: true })}</>)}
            {form.kind === "contact" && (<>{field(t("Contact person", "اسم المسؤول"), "person")}{field(t("Role", "الوظيفة"), "role")}{field(t("Phone", "الجوال"), "phone", { ltr: true })}{field(t("WhatsApp (if different)", "واتساب (إن اختلف)"), "whatsapp", { ltr: true })}{field(t("Email", "البريد"), "email", { ltr: true })}</>)}
            {form.kind === "document" && (<>{field(t("Number", "الرقم"), "number", { ltr: true })}{field(t("Issuer", "الجهة المصدرة"), "issuer")}<div><label className={LBL}>{t("Expiry date", "تاريخ الانتهاء")}</label><DatePicker value={form.expires_on} onChange={(e) => setForm({ ...form, expires_on: e.target.value })} className={INPUT} /></div><div data-testid="office-file-box"><label className={LBL}>{t("Attachments (private — PDF, images, Word, Excel · up to 10 MB)", "المرفقات (خاصة — PDF وصور وWord وExcel · حتى 10 ميجا)")}</label>
              <div className="space-y-1">{(form.data.files ?? []).map((f) => <div key={f.path} className="flex items-center gap-2 text-xs text-slate-200 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1"><Paperclip size={12} className="shrink-0 text-slate-400" /><span className="flex-1 truncate" dir="auto">{f.name}</span><span className="text-slate-400" dir="ltr">{fmtSize(f.size)}</span><button type="button" className="text-red-300" onClick={() => dropFile(f)} aria-label={t("Remove", "إزالة")}><X size={13} /></button></div>)}</div>
              <label className={`${BTN} mt-1 cursor-pointer ${fileBusy ? "opacity-60 pointer-events-none" : ""}`}><Upload size={13} />{fileBusy ? t("Uploading…", "جارٍ الرفع…") : t("Add file", "إضافة ملف")}<input type="file" multiple className="hidden" accept=".pdf,.png,.jpg,.jpeg,.webp,.heic,.heif,.doc,.docx,.xls,.xlsx,image/*" onChange={(e) => { pickFiles(e.target.files); e.target.value = ""; }} data-testid="office-file-input" /></label></div></>)}
            {form.kind === "note" ? field(t("Note", "الملاحظة"), "body", { area: true }) : field(t("Notes", "ملاحظات"), "note", { area: true })}
            {form.kind !== "note" && parties.length > 0 && (
              <div><label className={LBL}>{t("Linked customer / supplier (optional)", "عميل / مورد مرتبط (اختياري)")}</label>
                <SearchSelect<number> value={form.party_id ?? ""} onChange={(v) => setForm({ ...form, party_id: v === "" ? null : Number(v) })} options={parties.map((p) => ({ value: p.id, label: p.name }))} emptyLabel={t("— None —", "— بدون —")} className={INPUT} testId="office-f-party" /></div>
            )}
            <label className="flex items-center gap-2 text-sm text-slate-200"><input type="checkbox" className="w-4 h-4 accent-blue-500" checked={form.pinned} onChange={(e) => setForm({ ...form, pinned: e.target.checked })} />{t("Pin to top", "تثبيت في الأعلى")}</label>
            {err && <div className="text-xs text-red-300" role="alert" data-testid="office-err">{ERR[err]}</div>}
            <div className="flex justify-end gap-2"><button className={BTN} onClick={cancelForm}>{t("Cancel", "إلغاء")}</button><button className={`${BTN} !bg-blue-600 !text-white !border-blue-500`} disabled={busy} onClick={() => void save()} data-testid="office-save">{t("Save", "حفظ")}</button></div>
          </div>
        </div>
      )}
      {scan && <DocScanQueue files={scan} onDone={(out) => { setScan(null); void uploadFiles(out); }} />}
    </div>
  );
}
