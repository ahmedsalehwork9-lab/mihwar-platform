// =============================================================
// ShareButton.tsx — زر «إرسال» (واتساب / إيميل / مشاركة الملف / تنزيل PDF) للعرض والفاتورة والكشف.
// يلتقط HTML الطباعة الحالي (captureHtml) ويحوّله PDF؛ لا رابط عام ولا خادم خارجي. واتساب/الإيميل يفتحان رسالة جاهزة ويُحمَّل الـPDF لإرفاقه.
// =============================================================
import { useEffect, useRef, useState } from "react";
import { Download, Mail, MessageCircle, Send, Share2 } from "lucide-react";
import { useLang } from "../../context/LanguageContext";
import { promptAsync } from "../../components/ConfirmDialog";
import { notify } from "../../components/Toaster";
import { captureHtml } from "../print/printCore";
import { cleanEmail, mailtoUrl, pdfFileName, shareBody, shareSubject, waUrl, type ShareInput } from "./shareLogic";
import { logActivity, type LoggedAction } from "../activity/activityApi";
import type { DocType } from "../activity/activityLogic";
import { canShareFile, downloadBlob, htmlToPdfBlob } from "./sharePdf";

type Props = { info: Omit<ShareInput, "lang">; phone?: string | null; email?: string | null; run: () => unknown; doc?: { orgId: number; type: DocType; id: number }; className?: string; compact?: boolean; testId?: string };

export default function ShareButton({ info, phone, email, run, doc, className, compact, testId }: Props) {
  const { t, lang } = useLang();
  const [open, setOpen] = useState(false); const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => { if (!open) return; const h = (e: MouseEvent): void => { if (!ref.current?.contains(e.target as Node)) setOpen(false); }; document.addEventListener("mousedown", h); return () => document.removeEventListener("mousedown", h); }, [open]);
  const L = lang === "en" ? "en" : "ar"; const full: ShareInput = { ...info, lang: L };

  const makePdf = async (): Promise<{ blob: Blob; file: File } | null> => {
    const html = await captureHtml(run);
    if (!html) { notify.warn(t("Could not prepare the document.", "تعذّر تجهيز المستند.")); return null; }
    try { const blob = await htmlToPdfBlob(html); return { blob, file: new File([blob], pdfFileName(full), { type: "application/pdf" }) }; }
    catch (e) { notify.error(t("PDF creation failed: ", "تعذّر إنشاء PDF: ") + (e instanceof Error ? e.message : String(e))); return null; }
  };
  const logIt = (a: LoggedAction, note?: string): void => { if (doc) void logActivity(doc.orgId, doc.type, doc.id, a, note); };
  const go = async (mode: "wa" | "mail" | "share" | "pdf"): Promise<void> => {
    setOpen(false); if (busy) return;
    let to = phone ?? "", em = email ?? "";
    if (mode === "wa" && !waUrl(to, "x")) { const v = await promptAsync({ title: t("WhatsApp number", "رقم الواتساب"), message: t("No valid number for this customer. Enter it (e.g. 05xxxxxxxx).", "لا يوجد رقم صالح لهذا العميل. أدخله (مثل 05xxxxxxxx)."), placeholder: "05xxxxxxxx" }); if (v == null) return; to = v; if (!waUrl(to, "x")) { notify.warn(t("Invalid number.", "رقم غير صالح.")); return; } }
    if (mode === "mail" && !cleanEmail(em)) { const v = await promptAsync({ title: t("Email address", "البريد الإلكتروني"), message: t("No valid email for this customer. Enter it.", "لا يوجد بريد صالح لهذا العميل. أدخله."), placeholder: "name@example.com" }); if (v == null) return; em = v; if (!cleanEmail(em)) { notify.warn(t("Invalid email.", "بريد غير صالح.")); return; } }
    setBusy(true);
    try {
      const pdf = await makePdf(); if (!pdf) return;
      const text = shareBody(full);
      if (mode === "pdf") { downloadBlob(pdf.blob, pdf.file.name); logIt("pdf_downloaded"); return; }
      if (mode === "share") {
        if (!canShareFile(pdf.file)) { downloadBlob(pdf.blob, pdf.file.name); notify.info(t("File sharing isn't supported here; the PDF was downloaded.", "مشاركة الملفات غير مدعومة هنا؛ تم تنزيل الـPDF.")); return; }
        try { await navigator.share({ files: [pdf.file], text, title: shareSubject(full) }); logIt("shared_file"); } catch { /* ألغى المستخدم */ }
        return;
      }
      downloadBlob(pdf.blob, pdf.file.name);
      const url = mode === "wa" ? waUrl(to, text) : mailtoUrl(cleanEmail(em) as string, shareSubject(full), text);
      if (url) { window.open(url, "_blank", "noopener"); logIt(mode === "wa" ? "shared_whatsapp" : "shared_email", mode === "wa" ? to.replace(/\D/g, "").slice(-12) : em); }
      notify.info(t("The PDF was downloaded — attach it to the message.", "تم تنزيل الـPDF — أرفقه بالرسالة."));
    } finally { setBusy(false); }
  };
  const item = "w-full flex items-center gap-2 px-3 py-2 text-xs text-slate-200 hover:bg-slate-800 text-start whitespace-nowrap";
  return (
    <span ref={ref} className="relative inline-block" onClick={(e) => e.stopPropagation()}>
      <button type="button" disabled={busy} title={t("Send", "إرسال")} aria-label={t("Send", "إرسال")} aria-haspopup="menu" aria-expanded={open} data-testid={testId ?? "share-btn"} onClick={() => setOpen((v) => !v)}
        className={className ?? "inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-slate-200 hover:text-white text-[11px] font-bold disabled:opacity-50"}>
        <Send size={13} />{!compact && (busy ? "…" : t("Send", "إرسال"))}
      </button>
      {open && (
        <div role="menu" className="absolute z-50 mt-1 end-0 min-w-[190px] rounded-xl border border-slate-700 bg-slate-900 shadow-2xl overflow-hidden">
          <button role="menuitem" className={item} onClick={() => void go("wa")} data-testid="share-wa"><MessageCircle size={14} className="text-emerald-400" />{t("WhatsApp", "واتساب")}</button>
          <button role="menuitem" className={item} onClick={() => void go("mail")} data-testid="share-mail"><Mail size={14} className="text-sky-400" />{t("Email", "إيميل")}</button>
          <button role="menuitem" className={item} onClick={() => void go("share")} data-testid="share-file"><Share2 size={14} />{t("Share file…", "مشاركة الملف…")}</button>
          <button role="menuitem" className={item} onClick={() => void go("pdf")} data-testid="share-pdf"><Download size={14} />{t("Download PDF", "تنزيل PDF")}</button>
        </div>)}
    </span>
  );
}
