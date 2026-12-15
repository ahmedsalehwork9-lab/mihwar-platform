// =============================================================
// OfficePage.tsx — مركز المكتب (المرحلة 1): دفتر المعلومات المهمة.
// بنوك (للمدير)، جهات اتصال، مستندات بتنبيه انتهاء، ملاحظات. نسخ ومشاركة كنص جاهز.
// عربي/إنجليزي + RTL، بحث ذكي، منتقي التاريخ المشترك، واضح في الوضعين. لا كلمات مرور.
// =============================================================
import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, Building2, Copy, Eye, EyeOff, FileText, MessageCircle, Pencil, Phone, Pin, PinOff, Plus, Search, Share2, StickyNote, Trash2, Briefcase } from "lucide-react";
import { notify } from "../../components/Toaster";
import { confirmAsync } from "../../components/ConfirmDialog";
import DatePicker from "../../components/ui/DatePicker";
import SearchSelect from "../../components/ui/SearchSelect";
import { useAuth } from "../../context/AuthContext";
import { useLang } from "../../context/LanguageContext";
import * as DB from "../lib/accountingDb";
import { smartMatch } from "../lib/smartSearch";
import * as API from "./officeApi";
import TasksPanel from "./TasksPanel";
import { KINDS, bankShareText, cleanIban, contactShareText, daysUntil, expiryAlerts, expiryStatus, groupIban, maskIban, searchText, sortItems, validateItem, whatsappNumber, type FormErr, type OfficeData, type OfficeItem, type OfficeKind } from "./officeLogic";

const CARD = "rounded-2xl border border-slate-800 bg-slate-900/60";
const INPUT = "w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100";
const LBL = "block text-[11px] font-bold text-slate-400 mb-1";
const BTN = "inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2 py-1 text-xs text-slate-200 hover:bg-slate-700";

type Party = { id: number; name: string };
type Form = { id: number | null; kind: OfficeKind; title: string; data: OfficeData; party_id: number | null; expires_on: string; pinned: boolean };
const emptyForm = (kind: OfficeKind): Form => ({ id: null, kind, title: "", data: {}, party_id: null, expires_on: "", pinned: false });

export default function OfficePage(): JSX.Element {
  const { t, lang } = useLang();
  const auth = useAuth() as unknown as { ownedShopId: number | null; branches?: { id: number }[]; isAdmin: boolean };
  const isAdmin = !!auth.isAdmin;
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
  const [section, setSection] = useState<"info" | "tasks">("info");

  const kinds = useMemo(() => KINDS.filter((k) => k !== "bank" || isAdmin), [isAdmin]);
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
  const save = async (): Promise<void> => {
    if (!org || !form) return;
    const e = validateItem(form.kind, form.title, form.data, form.expires_on);
    if (e) { setErr(e); return; }
    setErr(null); setBusy(true);
    const data: OfficeData = { ...form.data, ...(form.data.iban ? { iban: cleanIban(form.data.iban) } : {}) };
    const r = await API.saveItem(org.id, form.id, { kind: form.kind, title: form.title, data, party_id: form.party_id, expires_on: form.expires_on || null, pinned: form.pinned });
    setBusy(false);
    if (!r.ok) { notify(t("Could not save: ", "تعذّر الحفظ: ") + (r.error ?? "")); return; }
    notify(t("Saved.", "تم الحفظ.")); setForm(null); void load();
  };
  const remove = async (it: OfficeItem): Promise<void> => {
    if (!org || !(await confirmAsync(t(`Delete "${it.title}"?`, `حذف «${it.title}»؟`)))) return;
    const r = await API.deleteItem(org.id, it.id);
    if (!r.ok) { notify(t("Could not delete: ", "تعذّر الحذف: ") + (r.error ?? "")); return; }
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
        {it.kind === "document" && (<>{row(t("Number", "الرقم"), d.number)}{row(t("Issuer", "الجهة"), d.issuer)}{row(t("Expires", "ينتهي"), it.expires_on ?? undefined)}</>)}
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

  const field = (label: string, key: keyof OfficeData, opts?: { ltr?: boolean; area?: boolean }): JSX.Element => (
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
        {section === "info" && available && kinds.map((k) => <button key={k} className={BTN} onClick={() => { setErr(null); setForm(emptyForm(k)); }} data-testid={`office-new-${k}`}><Plus size={13} />{KIND_ONE[k]}</button>)}
      </div>

      {section === "tasks" && org && <TasksPanel orgId={org.id} parties={parties} />}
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
            {form.kind === "document" && (<>{field(t("Number", "الرقم"), "number", { ltr: true })}{field(t("Issuer", "الجهة المصدرة"), "issuer")}<div><label className={LBL}>{t("Expiry date", "تاريخ الانتهاء")}</label><DatePicker value={form.expires_on} onChange={(e) => setForm({ ...form, expires_on: e.target.value })} className={INPUT} /></div></>)}
            {form.kind === "note" ? field(t("Note", "الملاحظة"), "body", { area: true }) : field(t("Notes", "ملاحظات"), "note", { area: true })}
            {form.kind !== "note" && parties.length > 0 && (
              <div><label className={LBL}>{t("Linked customer / supplier (optional)", "عميل / مورد مرتبط (اختياري)")}</label>
                <SearchSelect<number> value={form.party_id ?? ""} onChange={(v) => setForm({ ...form, party_id: v === "" ? null : Number(v) })} options={parties.map((p) => ({ value: p.id, label: p.name }))} emptyLabel={t("— None —", "— بدون —")} className={INPUT} testId="office-f-party" /></div>
            )}
            <label className="flex items-center gap-2 text-sm text-slate-200"><input type="checkbox" className="w-4 h-4 accent-blue-500" checked={form.pinned} onChange={(e) => setForm({ ...form, pinned: e.target.checked })} />{t("Pin to top", "تثبيت في الأعلى")}</label>
            {err && <div className="text-xs text-red-300" role="alert" data-testid="office-err">{ERR[err]}</div>}
            <div className="flex justify-end gap-2"><button className={BTN} onClick={() => setForm(null)}>{t("Cancel", "إلغاء")}</button><button className={`${BTN} !bg-blue-600 !text-white !border-blue-500`} disabled={busy} onClick={() => void save()} data-testid="office-save">{t("Save", "حفظ")}</button></div>
          </div>
        </div>
      )}
    </div>
  );
}
