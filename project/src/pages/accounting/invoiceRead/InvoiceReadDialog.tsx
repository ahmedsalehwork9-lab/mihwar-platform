// =============================================================
// InvoiceReadDialog.tsx — قراءة فاتورة مورد (صورة/PDF) وتعبئة القيد اليومي للمراجعة.
// المحرك الثاني: قراءة بالذكاء الاصطناعي عبر دالة الخادم invoice-extract (مفتاح الخادم، وموافقة لكل منشأة). لا ترحيل تلقائي؛ يراجع المستخدم القيد ثم يحفظ.
// =============================================================
import { useEffect, useMemo, useRef, useState } from "react";
import { FileText, X } from "lucide-react";
import { notify } from "../../../components/Toaster";
import DocScanQueue from "../../../components/docScan/DocScanQueue";
import { useLang } from "../../../context/LanguageContext";
import type { GLAccount, GLParty } from "../../lib/accountingDb";
import { roleOf } from "../ledger/journalSuggest";
import { MAX_BYTES, giveConsent, hasConsent, readInvoiceFile, usageLeft, usageLevel, type CallError, type Usage } from "./invoiceReadApi";
import SearchSelect from "../../../components/ui/SearchSelect";
import { suggestParty } from "./partySuggest";
import { extractAllPages, extractText, type FreeError } from "./freeRead";
import { extractPositioned } from "./positioned";
import { findSeller, type Seller } from "./sellerParse";
import { locateNumber, locateText, parseItems, type Box, type Cell, type ReadItem } from "./tableParse";
import { parseInvoiceText } from "./freeParse";
import { buildTransferLines, looksLikeTransfer, parseTransferText } from "./transferParse";
import { isBankAccount } from "../ledger/journalSuggest";
import { aiToReadItems, buildLines, digitsOnly, matchByName, parseReadResult, type DraftLine, type ReadInvoice } from "./invoiceReadLogic";

export type ReadApply = { date: string; description: string; extRef: string; lines: DraftLine[]; file: File; /** نوع القيد المقترح (افتراضيًا مشتريات) */ etype?: "purchases" | "payment" | "receipt" };
type Props = { /** المنشأة الحالية: شرط للقراءة بالذكاء الاصطناعي (التحقق والموافقة لكل منشأة) */ orgId?: number; postable: GLAccount[]; parties: GLParty[]; resolvePartyAccount: (p: GLParty, all: GLParty[]) => number | null; onClose: () => void; onApply: (r: ReadApply) => void;
  /** وضع صفحة فواتير الشراء: يُرجع البيانات المقروءة فقط (بلا أسطر قيد) مع المورد المطابق من حسابات الموردين */
  purchase?: { suppliers: { id: number; name: string; taxNumber?: string | null }[]; /** الرقم الضريبي لمنشأتنا (المشتري) كي لا يُؤخذ كرقم المورد */ ownVat?: string | null; onApply: (r: PurchaseReadApply) => void } };
/** بنود الجدول ومواضع الحقول في المستند (لوضع الشاشة المقسومة)؛ فارغة عند القراءة بـClaude. */
export type ReadDocInfo = { seller: Seller | null; items: ReadItem[]; fieldBoxes: { invoiceNo: Box | null; subtotal: Box | null; vat: Box | null; total: Box | null }; scanned: boolean };
export type PurchaseReadApply = { inv: ReadInvoice; supplierId: number | null; file: File; doc: ReadDocInfo };
const NO_DOC: ReadDocInfo = { seller: null, items: [], fieldBoxes: { invoiceNo: null, subtotal: null, vat: null, total: null }, scanned: false };
function docInfoOf(cells: Cell[], inv: ReadInvoice, scanned: boolean, text: string, ownVat: string | null): ReadDocInfo {
  const tb = parseItems(cells); const below = tb.lastRowBottom ? { belowPage: tb.lastRowBottom.page, belowY: tb.lastRowBottom.y0 } : undefined;
  return { seller: findSeller(cells, text, ownVat), items: tb.items, scanned, fieldBoxes: { invoiceNo: inv.invoiceNo ? locateText(cells, inv.invoiceNo) : null, subtotal: locateNumber(cells, inv.subtotal, below), vat: locateNumber(cells, inv.vat, below), total: locateNumber(cells, inv.total, below) } };
}

export default function InvoiceReadDialog({ orgId, postable, parties, resolvePartyAccount, onClose, onApply, purchase }: Props): JSX.Element {
  const { t, lang } = useLang(); const ar = lang !== "en";
  const [engine, setEngine] = useState<"free" | "claude">(purchase ? "claude" : "free"); const [status, setStatus] = useState("");
  const [consent, setConsent] = useState(orgId != null && hasConsent(orgId)); const [file, setFile] = useState<File | null>(null); const [scanFiles, setScanFiles] = useState<File[] | null>(null);
  const [usage, setUsage] = useState<Usage | null>(null); const [busy, setBusy] = useState(false); const [err, setErr] = useState<CallError | FreeError | "PARSE" | "EMPTY" | null>(null);
  const [res, setRes] = useState<{ inv: ReadInvoice; warnings: string[] } | null>(null); const [docInfo, setDocInfo] = useState<ReadDocInfo>(NO_DOC);
  useEffect(() => { const h = (e: KeyboardEvent): void => { if (e.key === "Escape") onClose(); }; window.addEventListener("keydown", h); return () => window.removeEventListener("keydown", h); }, [onClose]);

  const ERR: Record<string, { en: string; ar: string }> = {
    QUOTA: { en: "This organization has used up its invoice-reading balance. Contact the platform admin — manual entry still works.", ar: "انتهى رصيد قراءة الفواتير لهذه المنشأة. تواصل مع الإدارة — الإدخال اليدوي ما زال متاحًا." },
    NO_SERVER_KEY: { en: "AI reading is not enabled on the server yet. Ask the platform admin.", ar: "قراءة الذكاء الاصطناعي غير مفعّلة على الخادم بعد. راجع مدير المنصة." }, TOO_BIG: { en: `File is larger than ${MAX_BYTES / 1048576} MB.`, ar: `الملف أكبر من ${MAX_BYTES / 1048576} ميجابايت.` },
    TYPE: { en: "Use a PDF or an image (PNG/JPG/WebP).", ar: "استخدم ملف PDF أو صورة (PNG/JPG/WebP)." }, AUTH: { en: "Not allowed for this organization or the session expired.", ar: "غير مسموح لهذه المنشأة أو انتهت الجلسة." },
    RATE: { en: "Too many requests. Try again shortly.", ar: "طلبات كثيرة. جرّب بعد قليل." }, NETWORK: { en: "Could not reach the service.", ar: "تعذّر الوصول للخدمة." },
    API: { en: "The service returned an error.", ar: "أعادت الخدمة خطأ." }, PARSE: { en: "Could not understand the result. Try a clearer file.", ar: "تعذّر فهم النتيجة. جرّب ملفًا أوضح." }, EMPTY: { en: "No amounts were found in the file.", ar: "لم تُوجد مبالغ في الملف." },
    LOAD: { en: "Could not load the free reader (internet needed the first time).", ar: "تعذّر تحميل القارئ المجاني (يحتاج إنترنت أول مرة)." }, OCR: { en: "Could not read this file. Try a clearer/straighter image.", ar: "تعذّرت قراءة الملف. جرّب صورة أوضح ومستقيمة." },
  };
  const WARN: Record<string, { en: string; ar: string }> = { ITEMS_MISMATCH: { en: "The item lines do not add up to the subtotal — review the lines.", ar: "مجموع البنود لا يطابق الإجمالي قبل الضريبة — راجع البنود." }, TRANSFER: { en: "Bank transfer receipt detected — check the direction, the party and the bank account.", ar: "تم التعرّف على إيصال تحويل بنكي — راجع الاتجاه والطرف وحساب البنك." }, NO_DIRECTION: { en: "Transfer direction was not clear — choose it below.", ar: "اتجاه التحويل غير واضح — اخترْه أدناه." }, TOTAL_MISMATCH: { en: "Subtotal + VAT does not equal the total — check the amounts.", ar: "المجموع قبل الضريبة + الضريبة لا يساوي الإجمالي — راجع المبالغ." }, NO_VAT: { en: "No VAT line was found — the total is used as the subtotal.", ar: "لم يُعثر على سطر ضريبة — يُستخدم الإجمالي كمبلغ قبل الضريبة." }, NO_DATE: { en: "No date was found; today's date is kept.", ar: "لم يُعثر على تاريخ؛ يبقى تاريخ اليوم." } };

  // الطرف المقترح (قابل للتغيير): في وضع المشتريات الموردون فقط، وفي القيد كل الأطراف (عملاء وموردون) كي يُعرف مرسل إيصال التحويل
  const candidates = useMemo(() => purchase ? purchase.suppliers.map((x) => ({ id: x.id, name: x.name })) : parties.map((p) => ({ id: p.id, name: p.name })), [parties, purchase]);
  const [partyId, setPartyId] = useState<number | "">("");
  const [dir, setDir] = useState<"out" | "in" | "">("");
  const supplierNames = useMemo(() => purchase ? purchase.suppliers.map((x) => x.name) : parties.filter((p) => /supplier|مورد/i.test(p.type)).map((p) => p.name), [parties, purchase]);
  const autoApply = useRef(false);
  const read = async (): Promise<void> => {
    const eng = engine;
    if (!file) { notify(t("Choose a file first", "اختر ملفًا أولًا")); return; }
    autoApply.current = Boolean(purchase);
    setBusy(true); setErr(null); setRes(null); setStatus(""); setDocInfo(NO_DOC);
    if (eng === "free") {
      const pz = purchase ? await extractPositioned(file, setStatus) : null;
      const x = pz ?? await extractText(file, setStatus); setBusy(false);
      if (x.error) { setErr(x.error); return; }
      if (!purchase) {
        let tr = parseTransferText(x.text);
        if (!tr && looksLikeTransfer(x.text) && file.type === "application/pdf") { setBusy(true); const y = await extractAllPages(file, setStatus, 1); setBusy(false); if (!y.error) tr = parseTransferText(y.text); }
        if (tr) {
          const sg = suggestParty(tr.counterparty, candidates); setPartyId(sg.party?.id ?? ""); setDir(tr.direction === "unknown" ? "" : tr.direction);
          const warnings = ["TRANSFER"].concat(tr.direction === "unknown" ? ["NO_DIRECTION"] : [], tr.date ? [] : ["NO_DATE"]);
          setRes({ inv: { supplier: sg.party?.name || tr.counterparty, invoiceNo: tr.ref, date: tr.date, description: tr.description, subtotal: tr.amount, vat: 0, total: tr.amount, vatRatePct: null, paid: "unknown", transfer: { direction: tr.direction, ref: tr.ref, bankAccountNo: tr.bankAccountNo } }, warnings }); return;
        }
      }
      const p = parseInvoiceText(x.text, supplierNames); if (!p.ok) { setErr(p.error); return; }
      const sg = suggestParty(x.text, candidates); setPartyId(sg.party?.id ?? "");
      const inv2 = { ...p.inv, supplier: sg.party?.name || p.inv.supplier || sg.rawName };
      if (pz && !pz.error) {
        const di = docInfoOf(pz.cells, inv2, pz.scanned, pz.text, purchase?.ownVat ?? null); setDocInfo(di);
        // المورد: بالرقم الضريبي أولًا ثم بالاسم المقروء من عمود البائع
        const dg = (v: string | null | undefined): string => (v ?? "").replace(/\D/g, "");
        const byVat = di.seller ? purchase?.suppliers.find((x) => dg(x.taxNumber) === di.seller!.vat) : undefined;
        const byName = !byVat && di.seller?.name ? matchByName(di.seller.name, purchase?.suppliers ?? []) : null;
        const hit = byVat ?? byName; if (hit) { setPartyId(hit.id); inv2.supplier = hit.name; } else if (!sg.party && di.seller?.name) inv2.supplier = di.seller.name;
      }
      setRes({ inv: inv2, warnings: p.warnings }); return;
    }
    if (orgId == null || !consent) { setErr("NO_SERVER_KEY"); setBusy(false); return; }
    const r = await readInvoiceFile(file, orgId);
    if (r.usage) setUsage(r.usage);
    if (r.error) { setErr(r.error); setBusy(false); return; }
    const p = parseReadResult(r.text); setBusy(false);
    if (!p.ok) { setErr(p.error); return; }
    // المورد: بالرقم الضريبي أولًا ثم بالاسم
    const vatHit = p.inv.vatNumber ? purchase?.suppliers.find((x) => digitsOnly(x.taxNumber) === p.inv.vatNumber && p.inv.vatNumber !== digitsOnly(purchase.ownVat)) : undefined;
    const hit = vatHit ?? matchByName(p.inv.supplier, candidates);
    setPartyId(hit?.id ?? "");
    if (purchase) setDocInfo({ ...NO_DOC, items: aiToReadItems(p.inv.items ?? [], p.inv.vatRatePct), seller: p.inv.vatNumber && p.inv.vatNumber !== digitsOnly(purchase.ownVat) ? { name: p.inv.supplier, vat: p.inv.vatNumber } : null });
    setRes({ inv: p.inv, warnings: p.warnings });
  };

  const guess = useMemo(() => {
    const live = postable.filter((a) => !a.is_group && a.is_active !== false);
    const only = (role: string, pref?: RegExp): number | "" => { const c = live.filter((a) => roleOf(a) === role); const pf = pref ? c.filter((a) => pref.test(`${a.name} ${a.name_en ?? ""}`)) : []; return pf.length === 1 ? pf[0].id : c.length === 1 ? c[0].id : ""; };
    return { expense: only("inventory"), vat: only("vat", /مدخلات|input/i) };
  }, [postable]);

  // صفحة الشراء (القراءة المجانية): بعد نجاح القراءة تُفتح الشاشة المقسومة مباشرة والمراجعة في النموذج بجانب المستند
  useEffect(() => { if (autoApply.current && res && !res.inv.transfer && file) { autoApply.current = false; apply(); } }); // eslint-disable-line react-hooks/exhaustive-deps

  const apply = (): void => {
    if (!res || !file) return;
    if (purchase) {
      const chosen = partyId === "" ? null : purchase.suppliers.find((x) => x.id === partyId) ?? null; const m1 = chosen ?? matchByName(res.inv.supplier, purchase.suppliers);
      purchase.onApply({ inv: { ...res.inv, supplier: chosen?.name ?? res.inv.supplier }, supplierId: m1?.id ?? null, file, doc: docInfo });
      notify(t("Invoice filled — review the supplier, items and amounts, then save.", "تمت تعبئة الفاتورة — راجع المورد والأصناف والمبالغ ثم احفظ."));
      onClose(); return;
    }
    if (res.inv.transfer) {
      if (dir === "") { notify(t("Choose the transfer direction first.", "اختر اتجاه التحويل أولًا.")); return; }
      const sel = partyId === "" ? null : parties.find((p) => p.id === partyId) ?? null;
      const pAcc = sel ? resolvePartyAccount(sel, parties) : null;
      const banks = postable.filter((a) => !a.is_group && a.is_active !== false && isBankAccount(a));
      const tl = buildTransferLines({ amount: res.inv.total, direction: dir, counterparty: sel?.name ?? res.inv.supplier, ref: res.inv.transfer.ref }, { bank: banks.length === 1 ? banks[0]!.id : "", party: pAcc ?? "", partyId: sel?.id ?? null });
      onApply({ date: res.inv.date, description: tl[0]!.note, extRef: res.inv.transfer.ref, lines: tl, file, etype: dir === "out" ? "payment" : "receipt" });
      notify(t("Entry filled from the transfer receipt — pick the bank account if empty, review, then save.", "تمت تعبئة القيد من إيصال التحويل — اختر حساب البنك إن كان فارغًا، راجع ثم احفظ."));
      onClose(); return;
    }
    const sup = partyId === "" ? matchByName(res.inv.supplier, candidates) : candidates.find((x) => x.id === partyId) ?? null;
    const party = sup ? parties.find((p) => p.id === sup.id) ?? null : null;
    const credit = party ? resolvePartyAccount(party, parties) : null;
    const inv = { ...res.inv, supplier: sup?.name ?? res.inv.supplier };
    const lines = buildLines(inv, { expense: guess.expense, vat: guess.vat, credit: credit ?? "", supplierPartyId: party?.id ?? null });
    onApply({ date: res.inv.date, description: [t("Purchase invoice", "فاتورة مشتريات"), inv.supplier, inv.invoiceNo && `#${inv.invoiceNo}`].filter(Boolean).join(" "), extRef: res.inv.invoiceNo, lines, file });
    notify(t("Entry filled — review accounts and amounts, then save.", "تمت تعبئة القيد — راجع الحسابات والمبالغ ثم احفظ."));
    onClose();
  };
  const m = (n: number): string => n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  return (
    <>
    {scanFiles && <DocScanQueue files={scanFiles} enhance={false} onDone={(out) => { setScanFiles(null); if (out[0]) setFile(out[0]); }} />}
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true" dir={ar ? "rtl" : "ltr"}>
      <div className="w-full max-w-lg rounded-2xl border border-slate-700 bg-slate-900 p-5 text-slate-100 shadow-2xl space-y-3 max-h-[90vh] overflow-y-auto" data-testid="ir-dialog">
        <div className="flex items-center justify-between"><h3 className="font-bold flex items-center gap-2"><FileText size={16} />{t("Read an invoice / bank transfer receipt", "قراءة فاتورة مورد / إيصال تحويل بنكي")}</h3><button type="button" onClick={onClose} aria-label={t("Close", "إغلاق")} className="text-slate-400 hover:text-white"><X size={16} /></button></div>
        {!purchase && (
        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label={t("Reading engine", "محرك القراءة")}>
          <button type="button" role="radio" aria-checked={engine === "free"} onClick={() => { setEngine("free"); setRes(null); setErr(null); }} data-testid="ir-eng-free" className={`rounded-xl border p-2 text-start text-xs ${engine === "free" ? "border-blue-400 bg-blue-500/15 text-blue-100" : "border-slate-700 bg-slate-950 text-slate-300"}`}><b className="block">{t("Free (on your device)", "مجاني (على جهازك)")}</b>{t("PDF text or OCR. No key, no cost. Less accurate.", "نص PDF أو OCR. بلا مفتاح ولا تكلفة. دقة أقل.")}</button>
          <button type="button" role="radio" aria-checked={engine === "claude"} onClick={() => { setEngine("claude"); setRes(null); setErr(null); }} data-testid="ir-eng-claude" className={`rounded-xl border p-2 text-start text-xs ${engine === "claude" ? "border-blue-400 bg-blue-500/15 text-blue-100" : "border-slate-700 bg-slate-950 text-slate-300"}`}><b className="block">{t("AI reading", "قراءة بالذكاء الاصطناعي")}</b>{t("More accurate, reads the item lines too. The file leaves the platform.", "أدق وتقرأ البنود أيضًا. يغادر الملف المنصة.")}</button>
        </div>
        )}
        {engine === "free"
          ? <p className="text-[11px] text-slate-300 bg-slate-800/60 border border-slate-700 rounded-lg p-2">{t("The file is read inside your browser (the reader loads once from the internet) and is not sent to any AI service. Always review the result.", "يُقرأ الملف داخل متصفحك (يُحمَّل القارئ مرة من الإنترنت) ولا يُرسل لأي خدمة ذكاء اصطناعي. راجع النتيجة دائمًا.")}</p>
          : orgId == null
            ? <p className="text-[11px] text-amber-200 bg-amber-500/10 border border-amber-500/30 rounded-lg p-2" data-testid="ir-ai-noorg">{t("AI reading needs an organization context.", "القراءة بالذكاء الاصطناعي تحتاج سياق منشأة.")}</p>
            : consent
              ? <p className="text-[11px] text-slate-300 bg-slate-800/60 border border-slate-700 rounded-lg p-2">{t("The file is sent securely through the platform to an external AI provider (Anthropic, USA) only to read it; it is not stored there by the platform. Always review the result before saving.", "يُرسل الملف عبر المنصة إلى مزوّد ذكاء اصطناعي خارجي (Anthropic، الولايات المتحدة) للقراءة فقط، ولا تحفظه المنصة. راجع النتيجة دائمًا قبل الحفظ.")}</p>
              : <div className="text-[11px] text-amber-100 bg-amber-500/10 border border-amber-500/30 rounded-lg p-2 space-y-2" data-testid="ir-consent"><p>{t("Using AI reading sends invoice images/PDFs, which may hold financial data, to an external provider (Anthropic, USA). This approval is recorded once for this organization on this browser.", "القراءة بالذكاء الاصطناعي ترسل صور وملفات الفواتير، وقد تحوي بيانات مالية، إلى مزوّد خارجي (Anthropic، الولايات المتحدة). تُسجَّل هذه الموافقة مرة واحدة لهذه المنشأة على هذا المتصفح.")}</p><div className="flex flex-wrap gap-2"><button type="button" onClick={() => { giveConsent(orgId); setConsent(true); }} className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-bold" data-testid="ir-consent-ok">{t("I approve for this organization", "أوافق لهذه المنشأة")}</button></div></div>}
        <div><label className="block text-[11px] font-bold text-slate-400 mb-1">{t("Invoice file (PDF or image)", "ملف الفاتورة (PDF أو صورة)")}</label><input type="file" accept="application/pdf,image/png,image/jpeg,image/webp" onChange={(e) => { const f = e.target.files?.[0] ?? null; setRes(null); setErr(null); if (f && f.type.startsWith("image/")) setScanFiles([f]); else setFile(f); e.target.value = ""; }} className="block w-full text-xs text-slate-300 file:mr-2 file:rounded-lg file:border-0 file:bg-slate-700 file:px-3 file:py-1.5 file:text-slate-100" data-testid="ir-file" />{file && <p className="mt-1 text-[11px] text-slate-400 truncate" dir="ltr" data-testid="ir-file-name">{file.name}</p>}</div>
        {err && <div className="text-xs text-red-300" role="alert">{ERR[err][ar ? "ar" : "en"]}</div>}
        {usage && usageLevel(usage) === "warn" && <div className="text-xs text-amber-300" data-testid="ir-quota-warn">⚠ {t(`Only ${usageLeft(usage)} AI invoice reads left (of ${usage.quota}).`, `متبقٍّ ${usageLeft(usage)} قراءة فقط من ${usage.quota} قراءة بالذكاء الاصطناعي.`)}</div>}
        {res && (
          <div className="rounded-xl border border-slate-700 bg-slate-950/60 p-3 text-sm space-y-1" data-testid="ir-result">
            <div className="space-y-1"><span className="block text-slate-400 text-[11px]">{purchase ? t("Supplier", "المورد") : t("Party (customer / supplier)", "الطرف (عميل / مورد)")}</span>
              <SearchSelect<number> value={partyId} onChange={setPartyId} options={candidates.map((c) => ({ value: c.id, label: c.name }))} emptyLabel={t("— Not linked —", "— بدون ربط —")} searchPlaceholder={t("Search a name…", "ابحث بالاسم…")} testId="ir-party" ariaLabel={t("Party", "الطرف")} />
              {partyId === "" && res.inv.supplier && <span className="block text-[11px] text-amber-300" data-testid="ir-party-raw">{t(`Name found in the file: ${res.inv.supplier} — no matching party; choose one above or leave unlinked.`, `الاسم في الملف: ${res.inv.supplier} — لا يوجد طرف مطابق؛ اختر من القائمة أو اتركه دون ربط.`)}</span>}</div>
            <div className="flex justify-between"><span className="text-slate-400">{res.inv.transfer ? t("Reference / date", "المرجع / التاريخ") : t("Invoice no. / date", "رقم الفاتورة / التاريخ")}</span><b dir="ltr">{res.inv.invoiceNo || "—"} · {res.inv.date || "—"}</b></div>
            {res.inv.transfer && <>
              <div className="flex justify-between items-center gap-2"><span className="text-slate-400">{t("Direction", "الاتجاه")}</span>
                <div className="flex gap-1" role="radiogroup" aria-label={t("Transfer direction", "اتجاه التحويل")}>
                  {(["out", "in"] as const).map((d) => <button key={d} type="button" role="radio" aria-checked={dir === d} onClick={() => setDir(d)} data-testid={`ir-dir-${d}`} className={`px-3 py-1 rounded-lg border text-xs font-bold ${dir === d ? "border-blue-400 bg-blue-500/20 text-blue-100" : "border-slate-700 bg-slate-900 text-slate-300"}`}>{d === "out" ? t("Outgoing (payment)", "صادر (دفع)") : t("Incoming (receipt)", "وارد (قبض)")}</button>)}
                </div></div>
              <div className="flex justify-between border-t border-slate-700 pt-1"><span className="text-slate-300">{t("Amount", "المبلغ")}</span><b className="tabular-nums" dir="ltr">{m(res.inv.total)}</b></div>
            </>}
            {!res.inv.transfer && <><div className="flex justify-between"><span className="text-slate-400">{t("Subtotal", "قبل الضريبة")}</span><b className="tabular-nums" dir="ltr">{m(res.inv.subtotal)}</b></div>
            <div className="flex justify-between"><span className="text-slate-400">{t("VAT", "الضريبة")}</span><b className="tabular-nums" dir="ltr">{m(res.inv.vat)}</b></div>
            <div className="flex justify-between border-t border-slate-700 pt-1"><span className="text-slate-300">{t("Total", "الإجمالي")}</span><b className="tabular-nums" dir="ltr">{m(res.inv.total)}</b></div></>}
            {purchase && !res.inv.transfer && docInfo.seller && <div className="flex justify-between text-xs gap-2" data-testid="ir-seller"><span className="text-slate-400">{t("Seller in the document", "البائع في المستند")}</span><b dir="auto" className="truncate">{docInfo.seller.name || "—"} · <span dir="ltr">{docInfo.seller.vat}</span></b></div>}
            {purchase && !res.inv.transfer && <div className="flex justify-between text-xs" data-testid="ir-items"><span className="text-slate-400">{t("Items read from the table", "بنود مقروءة من الجدول")}</span><b className={docInfo.items.length ? "text-emerald-300" : "text-amber-300"}>{docInfo.items.length ? docInfo.items.length : t("none — add items manually", "لا شيء — أضف الأصناف يدويًا")}</b></div>}
            {res.warnings.map((w) => <div key={w} className="text-xs text-amber-300">⚠ {WARN[w][ar ? "ar" : "en"]}</div>)}
          </div>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="px-4 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm font-bold">{t("Cancel", "إلغاء")}</button>
          <button type="button" disabled={busy || !file || (engine === "claude" && !(consent && orgId != null))} onClick={() => void read()} className="px-4 py-2 rounded-lg bg-slate-700 text-white text-sm font-bold disabled:opacity-40" data-testid="ir-read">{busy ? `${t("Reading…", "جارٍ القراءة…")} ${status}`.trim() : t("Read", "قراءة")}</button>
          <button type="button" disabled={!res} onClick={apply} className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-sm font-bold disabled:opacity-40" data-testid="ir-apply">{purchase ? t("Fill the invoice", "تعبئة الفاتورة") : t("Fill the entry", "تعبئة القيد")}</button>
        </div>
      </div>
    </div>
    </>
  );
}
