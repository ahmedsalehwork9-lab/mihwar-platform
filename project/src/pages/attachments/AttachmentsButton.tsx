// =============================================================
// AttachmentsButton.tsx — زر «المرفقات» لأي مستند: رفع (PDF/صور حتى 15MB)، فتح برابط موقّع قصير العمر (لا رابط عام)، إزالة منطقية بسبب.
// عربي/إنجليزي، RTL/LTR، وضوح في الوضعين.
// =============================================================
import { useCallback, useEffect, useRef, useState } from "react";
import { ExternalLink, FileText, Image as ImageIcon, Paperclip, Trash2, Upload, X } from "lucide-react";
import SearchSelect from "../../components/ui/SearchSelect";
import { promptAsync } from "../../components/ConfirmDialog";
import { useBackClose } from "../../components/navGuards";
import { notify } from "../../components/Toaster";
import { useLang } from "../../context/LanguageContext";
import type { DocType } from "../activity/activityLogic";
import { listAttachments, openAttachment, removeAttachment, uploadAttachment } from "./attachApi";
import { MAX_BYTES, fmtSize, kindLabel, kindsFor, type AttachKind, type AttachRow } from "./attachLogic";

function Dialog({ orgId, docType, docId, title, canEdit, onClose }: { orgId: number; docType: DocType; docId: number; title: string; canEdit: boolean; onClose: () => void }) {
  const { t, lang, isRTL } = useLang(); useBackClose(onClose);
  const L = lang === "en" ? "en" : "ar"; const kinds = kindsFor(docType);
  const [rows, setRows] = useState<AttachRow[] | null>(null); const [unsupported, setUnsupported] = useState(false); const [busy, setBusy] = useState(false);
  const [kind, setKind] = useState<AttachKind>(kinds[0]); const input = useRef<HTMLInputElement>(null);
  const load = useCallback(async () => { const r = await listAttachments(orgId, docType, docId); if (r.ok) { setRows(r.rows); setUnsupported(false); } else if (r.missing) setUnsupported(true); else { notify.error(r.error); setRows([]); } }, [orgId, docType, docId]);
  useEffect(() => { void load(); }, [load]);
  const why = (e: string): string => e === "too_large" ? t(`The file is larger than ${MAX_BYTES / 1048576}MB.`, `الملف أكبر من ${MAX_BYTES / 1048576}MB.`) : e === "type" ? t("Only PDF and images (JPG/PNG/WebP/HEIC) are allowed.", "المسموح PDF وصور (JPG/PNG/WebP/HEIC) فقط.") : e === "empty" ? t("The file is empty.", "الملف فارغ.") : e === "unsupported" ? t("Attachments are not enabled on the server yet.", "المرفقات غير مفعّلة على الخادم بعد.") : e;
  const pick = async (files: FileList | null): Promise<void> => {
    if (!files?.length) return; setBusy(true); let ok = 0;
    for (const f of Array.from(files)) { const r = await uploadAttachment(orgId, docType, docId, kind, f); if (r.ok) ok++; else notify.warn(`${f.name}: ${why(r.error)}`); }
    setBusy(false); if (input.current) input.current.value = ""; if (ok) { notify.success(t(`${ok} file(s) attached.`, `تم إرفاق ${ok} ملف.`)); await load(); }
  };
  const open = async (a: AttachRow): Promise<void> => { const u = await openAttachment(a.filePath); if (u) window.open(u, "_blank", "noopener"); else notify.error(t("Could not open the file.", "تعذّر فتح الملف.")); };
  const remove = async (a: AttachRow): Promise<void> => {
    const reason = await promptAsync({ title: t("Remove attachment", "إزالة المرفق"), message: t("The file is hidden from this document but kept as accounting evidence. Enter the reason.", "يُخفى الملف من المستند ويبقى محفوظًا كدليل محاسبي. اكتب السبب.") });
    if (reason == null) return; if (!reason.trim()) { notify.warn(t("The reason is required.", "السبب مطلوب.")); return; }
    const r = await removeAttachment(orgId, a.id, reason); if (!r.ok) notify.error(r.error); else { notify.success(t("Attachment removed.", "أُزيل المرفق.")); await load(); }
  };
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true" dir={isRTL ? "rtl" : "ltr"} onClick={onClose} data-testid="attach-dialog">
      <div className="w-full max-w-lg max-h-[85vh] overflow-y-auto rounded-2xl border border-slate-700 bg-slate-900 p-4 text-slate-100 space-y-3" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between gap-2"><h3 className="font-bold flex items-center gap-2"><Paperclip size={16} />{t("Attachments", "المرفقات")} <span dir="ltr" className="text-slate-400 text-sm">{title}</span></h3>
          <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-slate-400 hover:text-white" aria-label={t("Close", "إغلاق")}><X size={16} /></button></div>
        {unsupported ? <div className="text-xs text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-xl px-3 py-2" data-testid="attach-unsupported">{t("Attachments are not enabled on the server yet.", "المرفقات غير مفعّلة على الخادم بعد.")}</div> : (<>
          {canEdit && (
            <div className="flex gap-2 items-end flex-wrap rounded-xl border border-slate-800 bg-slate-950 p-3">
              <div className="w-48"><label className="text-[10px] text-slate-500 font-bold mb-1 block">{t("Type", "النوع")}</label>
                <SearchSelect<string> value={kind} onChange={(v) => v && setKind(v as AttachKind)} options={kinds.map((k) => ({ value: k, label: kindLabel(k, L) }))} className="w-full bg-slate-950 border border-slate-700 rounded-xl text-white px-3 py-2 text-sm flex items-center justify-between" testId="attach-kind" /></div>
              <input ref={input} type="file" multiple accept="application/pdf,image/jpeg,image/png,image/webp,image/heic,image/heif,.pdf,.jpg,.jpeg,.png,.webp,.heic" className="hidden" onChange={(e) => void pick(e.target.files)} data-testid="attach-input" />
              <button type="button" disabled={busy} onClick={() => input.current?.click()} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white font-bold text-xs" data-testid="attach-upload"><Upload size={14} />{busy ? "…" : t("Add files", "إضافة ملفات")}</button>
              <span className="text-[10px] text-slate-400">{t("PDF or images, up to 15MB each", "PDF أو صور، حتى 15MB للملف")}</span>
            </div>)}
          {rows == null ? <div className="p-6 text-center text-slate-500 text-sm">{t("Loading…", "جارٍ التحميل…")}</div>
            : rows.length === 0 ? <div className="p-6 text-center text-slate-400 text-sm" data-testid="attach-empty">{t("No attachments yet.", "لا توجد مرفقات بعد.")}</div>
            : <ul className="space-y-2" data-testid="attach-list">{rows.map((a) => (
              <li key={a.id} className="flex items-center gap-3 rounded-xl border border-slate-800 bg-slate-950 p-3">
                <span className="h-8 w-8 shrink-0 rounded-lg bg-slate-800 flex items-center justify-center text-slate-300">{a.mime?.startsWith("image/") ? <ImageIcon size={15} /> : <FileText size={15} />}</span>
                <div className="min-w-0 flex-1"><div className="text-sm font-bold truncate" title={a.fileName}>{a.fileName}</div>
                  <div className="text-[11px] text-slate-400"><span className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-200">{kindLabel(a.kind, L)}</span> · {fmtSize(a.size)} · {a.createdAt.slice(0, 10)}</div></div>
                <button type="button" onClick={() => void open(a)} className="rounded-lg p-2 text-blue-400 hover:bg-white/5" aria-label={t("Open", "فتح")} title={t("Open", "فتح")}><ExternalLink size={15} /></button>
                {canEdit && <button type="button" onClick={() => void remove(a)} className="rounded-lg p-2 text-red-400 hover:bg-white/5" aria-label={t("Remove", "إزالة")} title={t("Remove", "إزالة")}><Trash2 size={15} /></button>}
              </li>))}</ul>}
        </>)}
      </div>
    </div>
  );
}

export default function AttachmentsButton({ orgId, docType, docId, title, canEdit = true, className, compact }: { orgId: number | null | undefined; docType: DocType; docId: number; title: string; canEdit?: boolean; className?: string; compact?: boolean }) {
  const { t } = useLang(); const [open, setOpen] = useState(false);
  if (!orgId) return null;
  return (<>
    <button type="button" title={t("Attachments", "المرفقات")} aria-label={t("Attachments", "المرفقات")} data-testid="attach-btn" onClick={(e) => { e.stopPropagation(); setOpen(true); }}
      className={className ?? "inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-slate-200 hover:text-white text-[11px] font-bold"}><Paperclip size={13} />{!compact && t("Attachments", "المرفقات")}</button>
    {open && <span onClick={(e) => e.stopPropagation()}><Dialog orgId={orgId} docType={docType} docId={docId} title={title} canEdit={canEdit} onClose={() => setOpen(false)} /></span>}
  </>);
}
