// =============================================================
// src/pages/purchases/entry/PurchaseEntryForm.tsx
// نموذج فاتورة الشراء: بحث أصناف من الخادم + مسح كود، تحقق لكل سطر، تحذير تغيّر التكلفة،
// منع تكرار رقم فاتورة المورد، مسودة تلقائية، لوحة مفاتيح، طباعة بعد الحفظ. ثنائي اللغة RTL/LTR.
// الحفظ عبر DB.createPurchaseInvoice كما هو (قيد + فاتورة + استلام مخزون).
// =============================================================
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Check, Eye, EyeOff, FileText, History, Keyboard, Plus, Printer, Save, ScanLine, Search, Trash2, X } from "lucide-react";
import { useLang } from "../../../context/LanguageContext";
import * as DB from "../../lib/accountingDb";
import { ACTIVE, cur as curOf, curNow } from "../../lib/orgConfig";
import type { GLAccount, GLTreasury, PurchaseKind, PurchasePayType } from "../../lib/accountingDb";
import { branchCashOptions } from "../../lib/cashAccounts";
import { fetchPrintOrg, type PrintOrg } from "../../sales/salesInvoiceApi";
import { printHTML } from "../../sales/salesInvoicePrint";
import { buildPurchaseInvoiceHTML, type PurchasePrintInv } from "../print/purchasePrint";
import * as API from "./entryApi";
import { newOpId, isNetworkError } from "../../../lib/offline/queue";
import { postPurchaseRpc, queuePurchaseInvoice, type PurchaseRpcPayload } from "../offlinePurchase";
import {
  addDays, addProduct, bumpKey, clearDraft, costDelta, draftKey, duplicates, emptyLine, endOfMonth, isBlank, lineErrors, loadDraft, num, r2, saveDraft, validateLines, ymd,
  type DupInv, type EntryDraft, type FLine, type LineErr, type PickedProduct,
} from "./entryLogic";
import { branchInventoryAccount, fetchInventoryOwners, foreignInventoryOwner } from "../../lib/branchInventoryAccount";
import DatePicker from '../../../components/ui/DatePicker';
import SearchSelect from '../../../components/ui/SearchSelect';
import AddPartyButton from "../../../components/ui/AddPartyButton";
import { takeHandoff } from "../orders/poHandoff";
import { setPOStatus } from "../orders/poApi";
import { linkPOInvoice } from "../orders/grnApi";
import { notify } from "../../../components/Toaster";
import { normalizeText } from "../../lib/smartSearch";
import InvoiceReadDialog, { type PurchaseReadApply } from '../../accounting/invoiceRead/InvoiceReadDialog';
import QuickProductDialog from "../../../components/QuickProductDialog";
import ReaderViewer, { type DocBox } from "./ReaderViewer";
import { MatchedNote, UnmatchedCell } from "./ReadLineCells";
import { awaitingConfirm, buildLinks, linesFromItems, needsMatch, reconcile, stripSrc, withProduct, type PickedLike, type SuggestedProduct } from "./readLines";
import { assignSeed, codeLike, coreQuery, decide, decideByCode, descKey, nameQueries, queryTokens, rankCandidates, rankForAssign, type AssignTag } from "../../accounting/invoiceRead/itemMatch";
import { fetchLinks, saveLinks } from "../../accounting/invoiceRead/linkApi";

import { confirmChoice } from '../../../components/ConfirmDialog';
const CARD = "bg-slate-900 border border-slate-800 rounded-2xl";
const LBL = "block text-xs font-semibold text-slate-400 mb-1";
const INP = "w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-blue-500 disabled:opacity-50";
const KBD = "px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 text-[10px] font-mono text-slate-300";
const fmt = (n: number): string => (Number(n) || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const KIND: Record<PurchaseKind, { en: string; ar: string }> = { inventory: { en: "Inventory", ar: "مخزون" }, expense: { en: "Expense", ar: "مصروف" }, asset: { en: "Fixed asset", ar: "أصل ثابت" } };
const PAYL: Record<PurchasePayType, { en: string; ar: string }> = { credit: { en: "Credit", ar: "آجل" }, cash: { en: "Cash", ar: "نقدي" }, partial: { en: "Partial", ar: "جزئي" }, card: { en: "Card", ar: "شبكة" } };
type Hit = PickedProduct & { barcode: string | null };

export type PurchaseEntryProps = {
  org: { id: number; name: string }; shopId: number | null; accounts: GLAccount[]; treasuries: GLTreasury[];
  reloadAccounts: () => Promise<void>; onChanged: () => void; onClose: () => void;
};

export default function PurchaseEntryForm(p: PurchaseEntryProps) {
  const { t, lang, isRTL } = useLang(); const l2 = lang === "en" ? "en" : "ar";
  const { org, shopId, accounts, treasuries } = p;
  const today = ymd(new Date());
  const [fDate, setFDate] = useState(today); const [fSupplierName, setFSupplierName] = useState(""); const [fSupplierInvNo, setFSupplierInvNo] = useState("");
  const [fKind, setFKind] = useState<PurchaseKind>("inventory"); const [fDebitAcc, setFDebitAcc] = useState<number | "">(""); const [fTaxAcc, setFTaxAcc] = useState<number | "">("");
  const [fRate, setFRate] = useState(String(ACTIVE.taxRate)); const [fInclusive, setFInclusive] = useState(false); const [fPay, setFPay] = useState<PurchasePayType>("credit");
  const [fTreasury, setFTreasury] = useState<number | "">(""); const [fSupplierAcc, setFSupplierAcc] = useState<number | "">(""); const [fPaid, setFPaid] = useState(""); const [fDue, setFDue] = useState(""); const [fNotes, setFNotes] = useState("");
  const [lines, setLines] = useState<FLine[]>([emptyLine()]);
  const [showAddSup, setShowAddSup] = useState(false); const [addingSup, setAddingSup] = useState(false); const [nsName, setNsName] = useState(""); const [nsPhone, setNsPhone] = useState(""); const [nsTax, setNsTax] = useState("");
  const [err, setErr] = useState<string | null>(null); const [showErrs, setShowErrs] = useState(false); const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<{ no: number; year: number; total: number; paid: number; due: number; items: DB.PurchaseItem[]; supplier: string; date: string; sub: number; tax: number; rate: number; inclusive: boolean; dueDate: string | null; supInv: string | null; notes: string | null; pay: PurchasePayType } | null>(null);
  const opKey = useRef<string>(newOpId()); const [queuedSave, setQueuedSave] = useState(false);
  const [shop, setShop] = useState<PrintOrg | null>(null); const [showKeys, setShowKeys] = useState(false);
  // بحث الأصناف
  const [q, setQ] = useState(""); const [hits, setHits] = useState<Hit[]>([]); const [hitsQ, setHitsQ] = useState<string | null>(null); const [hi, setHi] = useState(0); const [open, setOpen] = useState(false); const [searching, setSearching] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null); const [showRead, setShowRead] = useState(false); const [chooser, setChooser] = useState(true); const [readNote, setReadNote] = useState<string | null>(null);
  // مستند المورد المقروء (الشاشة المقسومة) وربط بنوده بالأصناف
  const [readDoc, setReadDoc] = useState<{ file: File; info: PurchaseReadApply["doc"]; read: { subtotal: number; vat: number; total: number } } | null>(null);
  const [supTax, setSupTax] = useState<Map<number, string>>(new Map());
  const [showDoc, setShowDoc] = useState(true); const [docSheet, setDocSheet] = useState(false); const [activeLine, setActiveLine] = useState<number | null>(null);
  const [hitTags, setHitTags] = useState<Record<number, AssignTag>>({}); const assignCtx = useRef<{ desc: string; code?: string; seed: string } | null>(null);
  const [assignTo, setAssignTo] = useState<number | null>(null); const [newProdFor, setNewProdFor] = useState<number | null>(null);
  const [dups, setDups] = useState<DupInv[]>([]); const [dupOk, setDupOk] = useState(false);
  const [restore, setRestore] = useState<EntryDraft | null>(null); const [draftAt, setDraftAt] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null); const refs = useRef<Record<string, HTMLInputElement | null>>({}); const seq = useRef(0);
  const dKey = draftKey(org.id, shopId);
  const store = (): Storage | null => { try { return window.localStorage; } catch { return null; } };

  // ── الحسابات ──
  const byCode = useCallback((c: string) => accounts.find((a) => a.code === c && !a.is_group), [accounts]);
  // حساب مخزون الفرع المحدد (من ربط الحسابات/المستودع) — لا نختار أول حساب مخزون في الدليل فيظهر مخزون فرع آخر.
  const [branchInvIds, setBranchInvIds] = useState<number[]>([]);
  useEffect(() => { let a = true; setBranchInvIds([]); if (shopId != null) void API.fetchBranchInventoryAccountIds(org.id, shopId).then((r) => { if (a) setBranchInvIds(r); }); return () => { a = false; }; }, [org.id, shopId]);
  const [invOwners, setInvOwners] = useState<{ accountId: number; branchId: number }[]>([]);
  useEffect(() => { let a = true; void fetchInventoryOwners(org.id).then((r) => { if (a) setInvOwners(r); }); return () => { a = false; }; }, [org.id]);
  const inventoryAcc = useMemo(() => branchInventoryAccount(accounts, branchInvIds), [accounts, branchInvIds]);
  const purchaseExpAcc = useMemo(() => byCode("5101") ?? accounts.find((a) => a.type === "expense" && !a.is_group), [accounts, byCode]);
  const inputVatAcc = useMemo(() => byCode("1106") ?? accounts.find((a) => !a.is_group && /مدخلات/.test(a.name)), [accounts, byCode]);
  const defaultSupplierAcc = useMemo(() => byCode("2101") ?? accounts.find((a) => a.type === "liability" && /مورد/.test(a.name)), [accounts, byCode]);
  const supplierAccounts = useMemo(() => {
    if (!defaultSupplierAcc) return [] as GLAccount[]; const pc = defaultSupplierAcc.code;
    return accounts.filter((a) => !a.is_group && a.id !== defaultSupplierAcc.id && (a.parent_id === defaultSupplierAcc.id || (a.code.length > pc.length && a.code.startsWith(pc))));
  }, [accounts, defaultSupplierAcc]);
  const nextChildCode = useCallback((parentId: number): string => {
    const parent = accounts.find((a) => a.id === parentId); if (!parent) return ""; const pc = parent.code;
    const kids = accounts.filter((a) => a.code.length > pc.length && a.code.startsWith(pc));
    if (kids.length) { const sfx = kids.map((k) => k.code.slice(pc.length)); return pc + String(Math.max(...sfx.map((s) => parseInt(s, 10) || 0)) + 1).padStart(sfx[0].length, "0"); }
    return pc + "01";
  }, [accounts]);
  const debitOptions = useMemo(() => (fKind === "expense" ? accounts.filter((a) => a.type === "expense" && !a.is_group) : accounts.filter((a) => a.type === "asset" && !a.is_group)), [accounts, fKind]);
  // الحساب التجميعي لا يظهر، وغير التجميعي (صندوق/بنك) يظهر — القيمة = رقم الحساب في الدليل.
  const cashBank = useMemo(() => branchCashOptions(accounts, treasuries, shopId), [accounts, treasuries, shopId]);
  const bankT = useMemo(() => cashBank.filter((o) => o.kind === "bank"), [cashBank]);
  const cashT = useMemo(() => cashBank.filter((o) => o.kind === "cash"), [cashBank]);
  const treasuryOptions = fPay === "card" ? bankT : [...cashT, ...bankT];
  useEffect(() => { setFDebitAcc((fKind === "inventory" ? inventoryAcc?.id : fKind === "expense" ? purchaseExpAcc?.id : debitOptions[0]?.id) ?? ""); }, [fKind, inventoryAcc, purchaseExpAcc, debitOptions]);
  useEffect(() => { setFTaxAcc(inputVatAcc?.id ?? ""); }, [inputVatAcc]);
  useEffect(() => { if (fPay === "card") setFTreasury(bankT[0]?.id ?? ""); else if (fPay === "cash" || fPay === "partial") setFTreasury(cashT[0]?.id ?? bankT[0]?.id ?? ""); }, [fPay, bankT, cashT]);
  useEffect(() => { let a = true; void fetchPrintOrg(org.id, shopId).then((s) => { if (a) setShop(s); }).catch(() => undefined); return () => { a = false; }; }, [org.id, shopId]);

  // ── المسودة ──
  useEffect(() => { const d = loadDraft(store(), dKey); if (d) { setRestore(d); setChooser(false); } }, [dKey]);
  const snap = useCallback((): EntryDraft => ({ v: 1, savedAt: new Date().toISOString(), date: fDate, kind: fKind, pay: fPay, supplierAcc: fSupplierAcc, supplierName: fSupplierName, supplierInvNo: fSupplierInvNo, rate: fRate, inclusive: fInclusive, paid: fPaid, due: fDue, notes: fNotes, lines: stripSrc(lines) }), [fDate, fKind, fPay, fSupplierAcc, fSupplierName, fSupplierInvNo, fRate, fInclusive, fPaid, fDue, fNotes, lines]);
  useEffect(() => {
    if (saved || restore) return; const h = window.setTimeout(() => { const d = snap(); if (saveDraft(store(), dKey, d)) setDraftAt(d.savedAt); else setDraftAt(null); }, 600);
    return () => window.clearTimeout(h);
  }, [snap, dKey, saved, restore]);
  const applyDraft = (d: EntryDraft) => {
    d.lines.forEach((l) => bumpKey(l.key)); setFDate(d.date); setFKind(d.kind); setFPay(d.pay as PurchasePayType); setFSupplierAcc(d.supplierAcc); setFSupplierName(d.supplierName); setFSupplierInvNo(d.supplierInvNo);
    setFRate(d.rate); setFInclusive(d.inclusive); setFPaid(d.paid); setFDue(d.due); setFNotes(d.notes); setLines(d.lines.length ? d.lines : [emptyLine()]); setRestore(null);
  };
  const discardDraft = () => { clearDraft(store(), dKey); setRestore(null); setDraftAt(null); };

  // ── بحث الأصناف ──
  useEffect(() => {
    if (!open || shopId == null || fKind !== "inventory") return; const my = ++seq.current; setSearching(true);
    const h = window.setTimeout(async () => {
      const ctx = assignTo != null ? assignCtx.current : null;
      if (ctx && q === ctx.seed) {   // اختيار صنف لبند مقروء: الكود الأقرب أولًا ثم الاسم الأقرب
        const cands: (PickedProduct & { barcode: string | null })[] = [];
        if (ctx.code) { const ex = await API.findByCode(shopId, ctx.code); if (ex) cands.push(ex); }
        for (const r of await Promise.all([q, ...nameQueries(ctx.desc)].filter((x, i, a) => x && a.indexOf(x) === i).map((tk) => API.searchProducts(shopId, tk, 15)))) cands.push(...r);
        const rk = rankForAssign(ctx.desc, ctx.code, cands, 15);
        if (my === seq.current) { setHits(rk.map((x) => x.cand)); setHitTags(Object.fromEntries(rk.map((x) => [x.cand.id, x.tag]))); setHitsQ(q); setHi(0); setSearching(false); }
        return;
      }
      const r = await API.searchProducts(shopId, q, 15); if (my === seq.current) { setHits(r); setHitTags({}); setHitsQ(q); setHi(0); setSearching(false); }
    }, 180);
    return () => window.clearTimeout(h);
  }, [q, open, shopId, fKind, assignTo]);
  const focusCell = (key: number, col: "qty" | "cost") => window.setTimeout(() => refs.current[`${key}:${col}`]?.focus(), 30);
  const assignProduct = (key: number, pr: PickedLike, state: "done" | "linked" = "done"): void => setLines((ls) => ls.map((l) => (l.key === key ? withProduct(l, pr, state) : l)));
  const startAssign = (key: number): void => {
    const l = lines.find((x) => x.key === key); const desc = l?.src?.desc ?? l?.description ?? ""; const seed = assignSeed(desc, l?.src?.code); assignCtx.current = { desc, code: l?.src?.code, seed }; setAssignTo(key); setActiveLine(key); setQ(seed); setOpen(true); window.setTimeout(() => searchRef.current?.focus(), 30);
  };
  const choose = (pr: PickedProduct, qty = 1) => {
    if (assignTo != null) { assignProduct(assignTo, pr); setAssignTo(null); setOpen(false); setQ(""); setMsg({ ok: true, text: t(`Linked to ${pr.product_name}`, `رُبط بالصنف: ${pr.product_name}`) }); return; }
    const r = addProduct(lines, pr, qty); setLines(r.lines); setOpen(false); setQ(""); setMsg({ ok: true, text: r.merged ? t(`${pr.product_name}: quantity increased`, `${pr.product_name}: زادت الكمية`) : t(`${pr.product_name} added`, `أُضيف: ${pr.product_name}`) });
    focusCell(r.lines[r.index].key, r.merged ? "qty" : "cost");
  };
  const onSearchKey = async (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setOpen(true); setHi((i) => Math.min(i + 1, Math.max(0, hits.length - 1))); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setHi((i) => Math.max(0, i - 1)); }
    else if (e.key === "Escape") setOpen(false);
    else if (e.key === "Enter") {
      e.preventDefault(); const typed = q.trim();
      if (typed && shopId != null) { const exact = await API.findByCode(shopId, typed); if (exact) { choose(exact); return; } }
      // لا نعتمد على نتائج قديمة: إن لم تكن النتائج للنص الحالي نبحث من جديد قبل الاختيار
      const list = hitsQ === q && !searching ? hits : shopId != null && typed ? await API.searchProducts(shopId, q, 15) : hits;
      const pickI = hitsQ === q ? hi : 0;
      if (typed && list[pickI]) choose(list[pickI]); else if (!typed && open && hits[hi]) choose(hits[hi]); else if (typed) setMsg({ ok: false, text: t(`No item matches: ${typed}`, `لا صنف مطابق: ${typed}`) });
    }
  };

  // ── تكرار رقم فاتورة المورد ──
  const supplierName = fSupplierAcc ? supplierAccounts.find((a) => a.id === fSupplierAcc)?.name ?? null : fSupplierName.trim() || null;
  useEffect(() => {
    const no = fSupplierInvNo.trim(); if (!no) { setDups([]); setDupOk(false); return; } let a = true;
    const h = window.setTimeout(() => { void API.findSupplierInvoiceNo(org.id, no).then((r) => { if (a) { setDups(r); setDupOk(false); } }); }, 350);
    return () => { a = false; window.clearTimeout(h); };
  }, [fSupplierInvNo, org.id]);
  const dupHits = useMemo(() => duplicates(dups, fSupplierInvNo, supplierName), [dups, fSupplierInvNo, supplierName]);

  // ── الإجماليات ──
  const totals = useMemo(() => DB.invoiceTotals(lines.filter((l) => !(l.product_id == null && l.description.trim() === "" && l.unit_cost.trim() === "")).map((l) => ({ qty: num(l.qty) ?? 0, unit_price: num(l.unit_cost) ?? 0 })), num(fRate) ?? 0, fInclusive), [lines, fRate, fInclusive]);
  const paidNow = fPay === "cash" || fPay === "card" ? totals.total : fPay === "credit" ? 0 : Math.min(Math.max(num(fPaid) ?? 0, 0), totals.total);
  const dueNow = r2(totals.total - paidNow); const supplierRequired = fPay === "credit" || fPay === "partial";
  const unitsN = lines.reduce((s, l) => s + (lineErrors(l, fKind).length === 0 && num(l.qty) ? (num(l.qty) as number) : 0), 0);
  const errMap = useMemo(() => new Map(lines.map((l) => [l.key, lineErrors(l, fKind)] as const)), [lines, fKind]);
  const errText = (e: LineErr): string => ({ no_product: t("Pick an item", "اختر صنفًا"), no_desc: t("Add a description", "أضف وصفًا"), bad_qty: t("Quantity must be > 0", "الكمية يجب أن تكون > 0"), bad_cost: t("Cost must be > 0", "التكلفة يجب أن تكون > 0") })[e];

  const setLine = (key: number, patch: Partial<FLine>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  // في النوع المخزني لا نعرض السطر الفارغ: الأصناف تُضاف من البحث العلوي فقط وتتراكم تحت بعضها.
  const shownLines = useMemo(() => (fKind === "inventory" ? lines.filter((l) => !isBlank(l)) : lines), [lines, fKind]);
  const addLine = () => { const l = emptyLine(); setLines((ls) => [...ls, l]); if (fKind !== "inventory") window.setTimeout(() => refs.current[`${l.key}:desc`]?.focus(), 30); else searchRef.current?.focus(); };
  const delLine = (key: number) => setLines((ls) => (ls.length > 1 ? ls.filter((l) => l.key !== key) : [emptyLine()]));

  const poRef = useRef<number | null>(null); // الأمر المصدر: يُعلَّم «مستلَم» بعد حفظ الفاتورة فعليًا
  // تعبئة مسبقة من أمر شراء (للمراجعة فقط؛ لا حفظ تلقائي). تُستهلك مرة واحدة.
  useEffect(() => {
    const h = takeHandoff(); if (!h) return; poRef.current = h.poId || null;
    const key = (s: string): string => normalizeText(s);
    const acc = h.supplierName ? supplierAccounts.find((a) => key(a.name) === key(h.supplierName)) : undefined;
    if (acc) { setFSupplierAcc(acc.id); setFSupplierName(""); } else { setFSupplierAcc(""); setFSupplierName(h.supplierName); }
    setFRate(String(h.taxRate)); setFInclusive(false);
    setLines(h.items.map((i) => ({ ...emptyLine(), product_id: i.product_id, code: i.code, description: i.name, qty: String(i.qty), unit_cost: String(i.cost) })));
    setFNotes(t(`From purchase order ${h.poNo}`, `من أمر الشراء ${h.poNo}`));
    setMsg({ ok: true, text: t(`Filled from ${h.poNo} — pick missing items/supplier, review, then save. The order is marked received automatically after saving.`, `تمت التعبئة من ${h.poNo} — اختر الأصناف/المورد الناقص وراجع ثم احفظ. يُعلَّم الأمر «مستلَم» تلقائيًا بعد حفظ الفاتورة.`) });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // مطابقة بنود المستند بالأصناف: ربط محفوظ للمورد ثم كود في الوصف ثم بحث ذكي بدرجة ثقة (يُختار تلقائيًا عند ثقة عالية فقط)
  const matchLines = async (ls: FLine[], supplierId: number | null): Promise<void> => {
    if (shopId == null) return;
    const links = supplierId != null ? await fetchLinks(org.id, supplierId) : new Map<string, string>();
    const upd = (key: number, fn: (l: FLine) => FLine): void => setLines((cur) => cur.map((l) => (l.key === key && l.product_id == null ? fn(l) : l)));
    for (const l of ls.slice(0, 80)) {
      const desc = l.src?.desc ?? l.description; if (!desc.trim() && !l.src?.code) continue;
      try {
        const code = links.get(descKey(desc)); const linked = code ? await API.findByCode(shopId, code) : null;
        if (linked) { upd(l.key, (x) => withProduct(x, linked, "linked")); continue; }
        const cands: PickedProduct[] = [];
        // الكود المطبوع في السطر أولًا: مطابقة تامة ثم بجوهر الكود (تجاهل لاحقة المنشأ مثل CH/0)
        const pc = l.src?.code?.trim();
        if (pc) {
          const ex = await API.findByCode(shopId, pc); if (ex) cands.push(ex);
          cands.push(...await API.searchProducts(shopId, coreQuery(pc), 15));
          const bc = decideByCode(pc, cands);
          if (bc.pick) { upd(l.key, (x) => withProduct({ ...x, src: x.src ? { ...x.src, sugg: [] } : x.src }, bc.pick as PickedProduct, "auto", bc.level === "exact" ? 1 : 0.9)); continue; }
          if (bc.matches.length) { const sg: SuggestedProduct[] = bc.matches.slice(0, 3).map((m) => ({ id: m.id, code: m.product_code, name: m.product_name, price: m.price, quantity: m.quantity, conf: 0.8 })); upd(l.key, (x) => ({ ...x, src: x.src ? { ...x.src, sugg: sg } : x.src })); continue; }
        }
        for (const c of codeLike(desc)) { const f = await API.findByCode(shopId, c); if (f) cands.push(f); }
        for (const r of await Promise.all((nameQueries(desc).length ? nameQueries(desc) : queryTokens(desc)).map((tk) => API.searchProducts(shopId, tk, 15)))) cands.push(...r);
        const ranked = rankCandidates(desc, cands, 3); const d = decide(ranked);
        const sugg: SuggestedProduct[] = ranked.map((x) => ({ id: x.cand.id, code: x.cand.product_code, name: x.cand.product_name, price: x.cand.price, quantity: x.cand.quantity, conf: x.conf }));
        if (d.pick) upd(l.key, (x) => withProduct({ ...x, src: x.src ? { ...x.src, sugg } : x.src }, d.pick as PickedProduct, "auto", ranked[0]?.conf ?? null));
        else upd(l.key, (x) => ({ ...x, src: x.src ? { ...x.src, sugg } : x.src }));
      } catch { /* بند بلا اقتراح: يربطه المستخدم يدويًا */ }
    }
  };
  const applyRead = (r: PurchaseReadApply): void => {
    const inv = r.inv; if (inv.date) setFDate(inv.date); setFSupplierInvNo(inv.invoiceNo);
    if (r.supplierId != null) { setFSupplierAcc(r.supplierId); setFSupplierName(""); } else { setFSupplierAcc(""); setFSupplierName(inv.supplier); }
    const rate = inv.vatRatePct ?? (inv.subtotal > 0 ? Math.round((inv.vat / inv.subtotal) * 100) : 0); setFRate(String(rate)); setFInclusive(false);
    if (inv.paid === "cash") setFPay("cash"); else if (inv.paid === "credit") setFPay("credit");
    const sl = r.doc.seller; if (r.supplierId == null && sl) { setNsName(sl.name || inv.supplier || ""); setNsTax(sl.vat); setNsPhone(""); setShowAddSup(true); setFSupplierName(sl.name || inv.supplier || ""); }
    setReadDoc({ file: r.file, info: r.doc, read: { subtotal: inv.subtotal, vat: inv.vat, total: inv.total } }); setShowDoc(true); setActiveLine(null); setAssignTo(null);
    if (r.doc.items.length) {
      const ls = linesFromItems(r.doc.items); setReadNote(null); setErr(null); setShowErrs(false);
      if (fKind === "inventory") { setLines(ls); void matchLines(ls, r.supplierId); setMsg({ ok: true, text: t(`${ls.length} item(s) read from the document — review the matches, then save.`, `قُرئ ${ls.length} بند من المستند — راجع ربط الأصناف ثم احفظ.`) }); }
      else setLines(ls.map((l) => ({ ...l, src: l.src ? { ...l.src, state: "done" as const } : l.src })));
      return;
    }
    if (fKind === "inventory") { setReadNote(t(`Read from the file: subtotal ${inv.subtotal.toFixed(2)} · VAT ${inv.vat.toFixed(2)} · total ${inv.total.toFixed(2)}. No item table was recognised — add the items by search; the total should match.`, `المقروء من الملف: قبل الضريبة ${inv.subtotal.toFixed(2)} · الضريبة ${inv.vat.toFixed(2)} · الإجمالي ${inv.total.toFixed(2)}. لم يُتعرَّف على جدول البنود — أضف الأصناف بالبحث؛ ويجب أن يطابق الإجمالي.`)); }
    else { setReadNote(null); setLines([{ ...emptyLine(), description: [inv.supplier, inv.invoiceNo && `#${inv.invoiceNo}`].filter(Boolean).join(" ") || t("Supplier invoice", "فاتورة مورد"), qty: "1", unit_cost: String(inv.subtotal) }]); }
  };
  const addSupplier = async () => {
    if (!defaultSupplierAcc) { setErr(t("Account 2101 (Suppliers) not found in the chart.", "لا يوجد حساب «الموردون (2101)» في دليل الحسابات.")); return; }
    const nm = nsName.trim(); if (!nm) { setErr(t("Enter the supplier name.", "اكتب اسم المورد.")); return; }
    setAddingSup(true); const parent = defaultSupplierAcc; let accId: number | null = supplierAccounts.find((a) => a.name.trim() === nm)?.id ?? null;
    if (!accId) {
      const ra = await DB.addAccountReturningId({ organization_id: org.id, code: nextChildCode(parent.id), name: nm, type: parent.type, parent_id: parent.id, is_group: false, is_active: true });
      if (!ra.ok || !ra.id) { setAddingSup(false); setErr(ra.error || t("Could not create the supplier account.", "تعذّر إنشاء حساب المورد.")); return; }
      accId = ra.id;
      if (nsPhone.trim() || nsTax.trim()) await DB.addPartyQuick({ organization_id: org.id, type: "supplier", name: nm, phone: nsPhone.trim() || null, tax_number: nsTax.trim() || null, branch_id: shopId, account_id: accId });
    }
    await p.reloadAccounts(); setAddingSup(false); setFSupplierAcc(accId); setShowAddSup(false); setNsName(""); setNsPhone(""); setNsTax(""); setErr(null);
  };

  const save = useCallback(async () => {
    if (saving || saved) return; setErr(null);
    const v = validateLines(lines, fKind); setShowErrs(true);
    if (v.errors.length) { setErr(t(`${v.errors.length} line(s) need fixing (highlighted).`, `${v.errors.length} سطر يحتاج تصحيحًا (مظلّل).`)); return; }
    if (!v.items.length) { setErr(t("Add at least one item with quantity and cost.", "أضف صنفًا واحدًا على الأقل بكمية وتكلفة صحيحة.")); return; }
    if (supplierRequired && !fSupplierAcc) { setErr(t("Credit purchase requires choosing a supplier (use + to add one).", "الشراء الآجل يتطلب اختيار مورد (أضف جديدًا بزر «+»).")); return; }
    if (dupHits.length && !dupOk) { setErr(t("This supplier invoice number already exists — confirm it is a different invoice.", "رقم فاتورة المورد مسجّل سابقًا — أكّد أنها فاتورة مختلفة.")); return; }
    setSaving(true);
    const body = {
      branch_id: shopId, date: fDate, due_date: supplierRequired ? fDue || null : null, party_id: null, supplier_name: supplierName, supplier_invoice_no: fSupplierInvNo.trim() || null,
      purchase_kind: fKind, debit_account_id: Number(fDebitAcc) || 0, tax_account_id: fTaxAcc ? Number(fTaxAcc) : null, payment_type: fPay, treasury_account_id: fTreasury ? Number(fTreasury) : null,
      supplier_account_id: fSupplierAcc ? Number(fSupplierAcc) : null, tax_rate: num(fRate) ?? 0, tax_inclusive: fInclusive, items: v.items, paid_amount: num(fPaid) ?? 0, notes: fNotes.trim() || null,
    };
    // فحوص الحسابات قبل الحفظ (كانت داخل createPurchaseInvoice)
    if (!body.debit_account_id) { setSaving(false); setErr(t("Pick the debit account (inventory/expense/asset).", "اختر حساب المدين (مخزون/مصروف/أصل).")); return; }
    if (paidNow > 0 && !body.treasury_account_id) { setSaving(false); setErr(t("Pick the paying treasury/bank.", "اختر خزنة/بنك الدفع للجزء النقدي.")); return; }
    if (totals.tax > 0 && !body.tax_account_id) { setSaving(false); setErr(t("Pick the input VAT account.", "اختر حساب «ضريبة القيمة المضافة - المدخلات».")); return; }
    const payload: PurchaseRpcPayload = { ...body, idempotency_key: opKey.current };
    const saveOffline = async (): Promise<{ ok: boolean; error?: string; invoiceNo?: number; queued?: boolean }> => {
      try { await queuePurchaseInvoice(org.id, payload, totals.total); return { ok: true, queued: true }; }
      catch (e) { return { ok: false, error: e instanceof Error ? e.message : String(e) }; }
    };
    let res: { ok: boolean; error?: string; invoiceNo?: number; queued?: boolean };
    if (!navigator.onLine) res = await saveOffline();
    else {
      const r = await postPurchaseRpc(org.id, payload);
      if (r.ok) res = { ok: true, invoiceNo: r.invoiceNo ?? 0 };
      else if (r.missing) res = await DB.createPurchaseInvoice(org.id, body);   // الدالة غير مُركَّبة بعد: المسار القديم
      else if (isNetworkError(r.error)) res = await saveOffline();
      else res = { ok: false, error: r.error };
    }
    setSaving(false);
    if (!res.ok) { setErr(res.error || t("Could not save the invoice.", "تعذّر حفظ الفاتورة.")); return; }
    clearDraft(store(), dKey); setDraftAt(null); opKey.current = newOpId(); setQueuedSave(Boolean(res.queued));
    if (!res.queued && fSupplierAcc && readDoc) void saveLinks(org.id, Number(fSupplierAcc), buildLinks(lines));
    setSaved({ no: res.invoiceNo ?? 0, year: Number(fDate.slice(0, 4)), total: totals.total, paid: paidNow, due: dueNow, items: v.items, supplier: supplierName ?? t("Cash supplier", "مورد نقدي"), date: fDate, sub: totals.subtotal, tax: totals.tax, rate: num(fRate) ?? 0, inclusive: fInclusive, dueDate: supplierRequired ? fDue || null : null, supInv: fSupplierInvNo.trim() || null, notes: fNotes.trim() || null, pay: fPay });
    p.onChanged();
    if (!res.queued && poRef.current) { const id = poRef.current; poRef.current = null; if (res.invoiceNo) void linkPOInvoice(org.id, id, res.invoiceNo, Number(fDate.slice(0, 4))); void setPOStatus(id, "received").then((r) => notify(r.ok ? t("The source purchase order was marked received.", "عُلِّم أمر الشراء المصدر «مستلَم».") : t("Invoice saved, but the purchase order status was not updated — change it from Purchase Orders.", "حُفظت الفاتورة لكن لم تتحدّث حالة أمر الشراء — غيّرها من أوامر الشراء."))); }
  }, [saving, saved, lines, fKind, supplierRequired, fSupplierAcc, dupHits, dupOk, org.id, shopId, fDate, fDue, supplierName, fSupplierInvNo, fDebitAcc, fTaxAcc, fPay, fTreasury, fRate, fInclusive, fPaid, fNotes, dKey, totals, paidNow, dueNow, readDoc, t, p]);

  const reset = () => {
    setSaved(null); setQueuedSave(false); setFDate(ymd(new Date())); setFSupplierAcc(""); setFSupplierName(""); setFSupplierInvNo(""); setFKind("inventory"); setFRate(String(ACTIVE.taxRate)); setFInclusive(false); setFPay("credit");
    setFPaid(""); setFDue(""); setFNotes(""); setLines([emptyLine()]); setErr(null); setShowErrs(false); setDups([]); setDupOk(false); setMsg(null); setReadDoc(null); setAssignTo(null); setActiveLine(null); setReadNote(null); window.setTimeout(() => searchRef.current?.focus(), 50);
  };
  const doPrint = (inv: PurchasePrintInv, pay: PurchasePayType) => {
    const org2: PrintOrg = shop ?? { name: org.name, tax_number: null, commercial_registration: null, phone: null, address: null, logo_url: null };
    printHTML(buildPurchaseInvoiceHTML(inv, { ...org2, name: org2.name || org.name }, { paymentLabel: PAYL[pay][l2], currency: curOf(l2 === "ar") }, l2));
  };
  const printSaved = () => {
    if (!saved) return;
    doPrint({ branch_id: shopId, invoice_no: queuedSave ? null : saved.no, invoice_year: saved.year, date: saved.date, due_date: saved.dueDate, supplier_name: saved.supplier, supplier_invoice_no: saved.supInv, items: saved.items, subtotal: saved.sub, tax_rate: saved.rate, tax_amount: saved.tax, tax_inclusive: saved.inclusive, total: saved.total, paid_amount: saved.paid, notes: saved.notes }, saved.pay);
  };
  const previewDraft = () => {
    const v = validateLines(lines, fKind);
    if (!v.items.length) { setMsg({ ok: false, text: t("Nothing to preview yet.", "لا توجد أسطر صالحة للمعاينة.") }); return; }
    doPrint({ branch_id: shopId, invoice_no: null, invoice_year: Number(fDate.slice(0, 4)), date: fDate, due_date: supplierRequired ? fDue || null : null, supplier_name: supplierName, supplier_invoice_no: fSupplierInvNo.trim() || null, items: v.items, subtotal: totals.subtotal, tax_rate: num(fRate) ?? 0, tax_amount: totals.tax, tax_inclusive: fInclusive, total: totals.total, paid_amount: paidNow, notes: fNotes.trim() || null }, fPay);
  };
  const saveDraftNow = () => { const d = snap(); if (saveDraft(store(), dKey, d)) { setDraftAt(d.savedAt); setMsg({ ok: true, text: t("Draft saved on this device", "حُفظت المسودة على هذا الجهاز") }); } else setMsg({ ok: false, text: t("Could not save the draft", "تعذّر حفظ المسودة") }); };

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === "s" || e.key === "Enter")) { e.preventDefault(); void save(); }
      else if (e.key === "F10") { e.preventDefault(); void save(); }
      else if (e.key === "F1" || e.key === "F2") { e.preventDefault(); searchRef.current?.focus(); setOpen(true); }
      else if (e.key === "F8") { e.preventDefault(); saveDraftNow(); }
      else if (e.key === "F9") { e.preventDefault(); previewDraft(); }
      else if (e.key === "Escape") setOpen(false);
      else if (e.altKey && e.key.toLowerCase() === "n") { e.preventDefault(); addLine(); }
    };
    window.addEventListener("keydown", h); return () => window.removeEventListener("keydown", h);
  });

  const seg = (on: boolean) => `flex-1 py-2 rounded-lg text-xs font-bold border ${on ? "bg-blue-600 border-blue-500 text-white" : "bg-slate-800 border-slate-700 text-slate-400"}`;
  const totRow = (label: string, val: string, tid: string, cls = "text-slate-100") => <div className="flex justify-between py-1.5 border-b border-slate-800"><span className="text-slate-400">{label}</span><b dir="ltr" className={cls} data-testid={tid}>{val}</b></div>;
  // إلغاء الإدخال: تأكيد مع ملخص ما سيُفقد؛ «حفظ كمسودة» تُبقي المسودة المحلية (تُستعاد عند فتح النموذج لاحقًا)
  const cancelEntry = async (): Promise<void> => {
    if (!real.length) { p.onClose(); return; }
    const r = await confirmChoice({
      title: t("Cancel this invoice?", "إلغاء هذه الفاتورة؟"),
      message: t("The entered lines will be discarded. You can keep them as a draft and restore them later.", "سيتم تجاهل الأصناف المُدخلة. يمكنك إبقاؤها كمسودة واستعادتها لاحقًا."),
      tone: "danger", icon: "trash", confirmLabel: t("Yes, cancel invoice", "نعم، إلغاء الفاتورة"), draftLabel: t("Save as draft", "حفظ كمسودة"), cancelLabel: t("Keep editing", "متابعة التعديل"),
      chips: [t(`${real.length} item(s)`, `${real.length} صنف`), `${t("Total", "الإجمالي")} ${totals.total.toFixed(2)}`],
    });
    if (r === "yes") { clearDraft(store(), dKey); setDraftAt(null); p.onClose(); }
    else if (r === "draft") { saveDraft(store(), dKey, snap()); p.onClose(); }
  };
  useEffect(() => { let a = true; void DB.fetchParties(org.id, "supplier").then((ps) => { if (a) setSupTax(new Map(ps.filter((x) => x.account_id != null && x.tax_number).map((x) => [x.account_id as number, x.tax_number as string]))); }).catch(() => undefined); return () => { a = false; }; }, [org.id, saved]);
  const real = lines.filter((l) => !isBlank(l)); const cur = hits[hi];
  const split = readDoc != null && showDoc;
  const nNeed = fKind === "inventory" ? needsMatch(lines) : 0; const nAuto = awaitingConfirm(lines);
  const recon = readDoc ? reconcile(readDoc.read, totals) : null;
  const docBoxes = useMemo<DocBox[]>(() => {
    if (!readDoc) return []; const out: DocBox[] = []; const shown = fKind === "inventory" ? lines.filter((l) => !isBlank(l)) : lines;
    shown.forEach((l, i) => { if (l.src?.box) out.push({ id: `l${l.key}`, box: l.src.box, kind: "line", label: `#${i + 1} ${l.src.desc}`.trim(), tone: fKind !== "inventory" || (l.product_id != null && l.src.state !== "auto") ? "ok" : "warn" }); });
    const fb = readDoc.info.fieldBoxes; const lab: [string, keyof typeof fb][] = [["رقم الفاتورة / Invoice no.", "invoiceNo"], ["قبل الضريبة / Subtotal", "subtotal"], ["الضريبة / VAT", "vat"], ["الإجمالي / Total", "total"]];
    for (const [l2x, k] of lab) { const b = fb[k]; if (b) out.push({ id: `f-${k}`, box: b, kind: "field", label: l2x, tone: "info" }); }
    return out;
  }, [readDoc, lines, fKind]);
  const pickBox = (id: string): void => { if (!id.startsWith("l")) return; const k = Number(id.slice(1)); setActiveLine(k); document.querySelector(`[data-line-key="${k}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" }); }; const code = accounts.find((a) => a.id === Number(fDebitAcc));
  const taxRate = num(fRate) ?? 0; const cur$ = curNow();

  return (
    <div className={`p-4 lg:p-6 min-h-screen text-slate-100 ${split ? "lg:grid lg:grid-cols-2 lg:gap-5 lg:items-start" : ""}`} dir={isRTL ? "rtl" : "ltr"} data-testid="purchase-entry" data-split={split ? "1" : undefined}>
    <div className="space-y-4 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-xs text-slate-500">{t("Purchases", "المشتريات")} / {t("New purchase invoice", "فاتورة شراء جديدة")}{draftAt && !saved && <span className="ms-3 text-emerald-400/80" data-testid="pe-draft-badge">{t("Draft saved", "حُفظت مسودة")} {new Date(draftAt).toLocaleTimeString(lang === "en" ? "en-US" : "ar-SA-u-nu-latn", { hour: "2-digit", minute: "2-digit" })}</span>}</div>
          <h1 className="text-xl font-bold flex items-center gap-2"><FileText size={22} className="text-blue-400" />{t("New Purchase Invoice", "فاتورة شراء جديدة")}</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="px-4 py-2 rounded-lg text-sm font-semibold border bg-blue-600 border-blue-500 text-white">{t("New invoice", "فاتورة جديدة")}</button>
          <button type="button" onClick={p.onClose} disabled={saving} data-testid="pe-back" className="px-4 py-2 rounded-lg text-sm font-semibold border flex items-center gap-1 bg-slate-800 border-slate-700 text-slate-300"><History size={15} />{t("Invoices list", "قائمة الفواتير")}</button>
          <button type="button" onClick={() => setShowKeys((v) => !v)} data-testid="pe-keys-toggle" className="px-3 py-2 rounded-lg text-sm bg-slate-800 border border-slate-700 text-slate-300 flex items-center gap-1"><Keyboard size={15} />{t("Shortcuts", "الاختصارات")}</button>
        </div>
      </div>

      {showKeys && (
        <div className="rounded-xl border border-slate-700 bg-slate-900 p-3 text-xs text-slate-300 grid gap-x-6 gap-y-1 sm:grid-cols-2 lg:grid-cols-4" data-testid="pe-keys">
          <span><span className={KBD}>F1</span> / <span className={KBD}>F2</span> {t("Search / scan item", "بحث / مسح صنف")}</span><span><span className={KBD}>↑ ↓</span> {t("Move in list", "تنقل في القائمة")}</span>
          <span><span className={KBD}>F8</span> {t("Save draft", "حفظ مسودة")}</span><span><span className={KBD}>F9</span> {t("Print preview", "معاينة الطباعة")}</span>
          <span><span className={KBD}>F10</span> / <span className={KBD}>Ctrl+S</span> {t("Save & post", "حفظ وترحيل")}</span><span><span className={KBD}>Enter</span> {t("Add / next field", "إضافة / الحقل التالي")}</span>
          <span><span className={KBD}>Alt+N</span> {t("New line", "سطر جديد")}</span><span><span className={KBD}>Esc</span> {t("Close list", "إغلاق القائمة")}</span>
        </div>
      )}

      {saved ? (
        <div className={CARD + " border-emerald-500/30 p-4"} data-testid="pe-saved">
          <div className="flex items-center gap-2 text-base font-black text-white mb-2"><Check className="text-emerald-400" size={20} />{queuedSave ? t("Saved offline — will post when internet returns", "حُفظت بدون إنترنت — ستُرحَّل تلقائيًا عند عودة الاتصال") : t("Invoice saved and posted", "تم حفظ الفاتورة وترحيلها")} {!queuedSave && <span className="font-mono text-blue-300 text-sm" dir="ltr" data-testid="pe-saved-no">PI-{saved.year}-{String(saved.no).padStart(4, "0")}</span>}</div>
          <div className="text-sm text-slate-300 mb-3">{saved.supplier} · <span className="font-mono" dir="ltr">{fmt(saved.total)}</span> · {t("due", "مستحق")} <span className="font-mono" dir="ltr">{fmt(saved.due)}</span></div>
          <div className="flex flex-wrap gap-2"><button type="button" onClick={printSaved} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-800 border border-slate-700 text-slate-200 text-xs font-bold" data-testid="pe-print"><Printer size={14} /> {t("Print", "طباعة")}</button>
            <button type="button" onClick={reset} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-bold" data-testid="pe-new"><Plus size={14} /> {t("New invoice", "فاتورة جديدة")}</button>
            <button type="button" onClick={p.onClose} className="px-4 py-2 rounded-xl text-xs text-slate-400 hover:text-white" data-testid="pe-to-list">{t("Back to list", "العودة للقائمة")}</button></div>
        </div>
      ) : (<>
        {restore && <div className="rounded-xl border border-sky-500/30 bg-sky-500/5 px-4 py-3 text-xs text-sky-200 flex flex-wrap items-center gap-3" data-testid="pe-restore"><span>{t("An unsaved draft exists", "توجد مسودة غير محفوظة")} ({new Date(restore.savedAt).toLocaleString(lang === "en" ? "en-US" : "ar-SA-u-nu-latn")}) — {restore.lines.filter((l) => l.product_id != null || l.description).length} {t("line(s)", "سطر")}</span>
          <button type="button" onClick={() => applyDraft(restore)} className="px-3 py-1.5 rounded-lg bg-sky-600 text-white font-bold" data-testid="pe-restore-yes">{t("Restore", "استعادة")}</button><button type="button" onClick={discardDraft} className="px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-slate-300" data-testid="pe-restore-no">{t("Discard", "تجاهل")}</button></div>}
        <div className="flex flex-wrap justify-end gap-2">{readDoc && <><button type="button" onClick={() => setShowDoc((v) => !v)} className="hidden lg:flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-xs font-bold text-slate-200 hover:text-white" data-testid="pe-doc-toggle">{showDoc ? <EyeOff size={14} /> : <Eye size={14} />}{showDoc ? t("Hide document", "إخفاء المستند") : t("Show document", "عرض المستند")}</button><button type="button" onClick={() => setDocSheet(true)} className="lg:hidden flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-xs font-bold text-slate-200" data-testid="pe-doc-open"><Eye size={14} />{t("View document", "عرض المستند")}</button></>}<button type="button" onClick={() => setShowRead(true)} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-xs font-bold text-blue-300 hover:text-white" data-testid="pe-read-invoice"><FileText size={14} />{t("Read a supplier invoice (PDF/image)", "قراءة فاتورة مورد (PDF/صورة)")}</button></div>
        {readNote && <div className="rounded-xl border border-sky-500/30 bg-sky-500/5 px-4 py-2.5 text-xs text-sky-200" data-testid="pe-read-note">{readNote}</div>}
        {chooser && !saved && (
          <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true" data-testid="pe-chooser">
            <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-900 p-5 space-y-3 text-slate-100 shadow-2xl">
              <h3 className="font-bold text-center">{t("How do you want to create the invoice?", "كيف تريد إنشاء الفاتورة؟")}</h3>
              <button type="button" onClick={() => { setChooser(false); setShowRead(true); }} className="w-full rounded-xl border border-blue-500/50 bg-blue-500/10 p-3 text-start hover:bg-blue-500/20" data-testid="pe-choose-upload"><b className="flex items-center gap-2 text-blue-200"><FileText size={16} />{t("Upload the supplier invoice", "رفع فاتورة المورد")}</b><span className="block text-[11px] text-slate-300 mt-1">{t("Read automatically with AI: supplier, VAT number, items and totals.", "قراءة تلقائية بالذكاء الاصطناعي: المورد والرقم الضريبي والأصناف والإجماليات.")}</span></button>
              <button type="button" onClick={() => setChooser(false)} className="w-full rounded-xl border border-slate-700 bg-slate-800 p-3 text-start hover:bg-slate-700" data-testid="pe-choose-manual"><b className="text-slate-100">{t("Manual entry", "إدخال يدوي")}</b><span className="block text-[11px] text-slate-400 mt-1">{t("Type the items yourself.", "اكتب الأصناف بنفسك.")}</span></button>
            </div>
          </div>)}
        {showRead && <InvoiceReadDialog orgId={org.id} postable={[]} parties={[]} resolvePartyAccount={() => null} onClose={() => setShowRead(false)} onApply={() => undefined} purchase={{ suppliers: supplierAccounts.map((a) => ({ id: a.id, name: a.name, taxNumber: supTax.get(a.id) ?? null })), ownVat: shop?.tax_number ?? null, onApply: applyRead }} />}
        {err && <div className="rounded-xl border border-red-500/40 bg-red-500/10 text-red-200 text-sm p-3" data-testid="pe-err">{err}</div>}

        <div className={`${CARD} p-4 grid gap-3 md:grid-cols-3 xl:grid-cols-6`}>
          <div><label className={LBL}>{t("Invoice date", "تاريخ الفاتورة")} *</label><DatePicker value={fDate} onChange={(e) => setFDate(e.target.value)} className={INP + " [color-scheme:dark]"} data-testid="pe-date" /></div>
          <div className="xl:col-span-2"><div className="mb-1 flex items-center justify-between gap-2"><label className="block text-xs font-semibold text-slate-400">{supplierRequired ? t("Supplier (required for credit)", "المورد (مطلوب للآجل)") : t("Supplier", "المورد")} *</label><AddPartyButton kind="supplier" onClick={() => setShowAddSup((v) => !v)} testId="pe-add-sup" active={showAddSup} /></div>
            <div className="flex gap-1.5"><div className="flex-1 min-w-0"><SearchSelect<number> value={fSupplierAcc} onChange={(v) => setFSupplierAcc(v === "" ? "" : Number(v))} className={`${INP} flex items-center justify-between gap-2 text-start ${supplierRequired && !fSupplierAcc && showErrs ? "border-amber-500/60" : ""}`} testId="pe-supplier"
              emptyLabel={supplierRequired ? t("— choose supplier —", "— اختر موردًا —") : t("— cash supplier / none —", "— مورد نقدي / بدون —")}
              options={supplierAccounts.map((a) => ({ value: a.id, label: a.name, hint: a.code, keywords: a.name_en ?? "", group: defaultSupplierAcc ? `${defaultSupplierAcc.code} · ${defaultSupplierAcc.name}` : undefined }))}
              action={{ label: t("Add supplier", "إضافة مورد"), onClick: () => setShowAddSup(true) }} /></div>
              </div></div>
          <div><label className={LBL}>{t("Supplier invoice no.", "رقم فاتورة المورد")}</label><input value={fSupplierInvNo} onChange={(e) => setFSupplierInvNo(e.target.value)} placeholder={t("optional", "اختياري")} className={INP} dir="ltr" data-testid="pe-sinv" /></div>
          <div className="xl:col-span-2"><label className={LBL}>{t("Purchase type", "نوع الشراء")}</label><div className="flex gap-1.5">{(["inventory", "expense", "asset"] as PurchaseKind[]).map((k) => <button key={k} type="button" onClick={() => setFKind(k)} className={seg(fKind === k)} data-testid={`pe-kind-${k}`}>{KIND[k][l2]}</button>)}</div></div>
          {!supplierRequired && !fSupplierAcc && <div className="md:col-span-2 xl:col-span-3"><label className={LBL}>{t("Supplier name (text)", "اسم المورد (نصي)")}</label><input value={fSupplierName} onChange={(e) => setFSupplierName(e.target.value)} placeholder={t("empty = cash supplier", "فارغ = مورد نقدي")} className={INP} /></div>}
          {dupHits.length > 0 && <div className="md:col-span-3 xl:col-span-6 rounded-xl border border-amber-500/40 bg-amber-500/5 px-4 py-2.5 text-xs text-amber-200" data-testid="pe-dup"><div className="flex items-center gap-2 font-bold"><AlertTriangle size={14} />{t("This supplier invoice number is already recorded:", "رقم فاتورة المورد هذا مسجّل سابقًا:")}</div>
            <ul className="mt-1 font-mono" dir="ltr">{dupHits.map((d) => <li key={d.id}>PI-{d.invoice_year}-{String(d.invoice_no).padStart(4, "0")} · {d.date} · {d.supplier_name ?? "—"}</li>)}</ul>
            <label className="mt-2 flex items-center gap-2 cursor-pointer"><input type="checkbox" className="accent-amber-500" checked={dupOk} onChange={(e) => setDupOk(e.target.checked)} data-testid="pe-dup-ok" />{t("It is a different invoice — save anyway", "فاتورة مختلفة — احفظ رغم ذلك")}</label></div>}
          {showAddSup && <div className="md:col-span-3 xl:col-span-6 bg-slate-800/50 border border-slate-700 rounded-xl p-3" data-testid="pe-sup-box"><div className="grid grid-cols-1 md:grid-cols-3 gap-2">
            <input value={nsName} onChange={(e) => setNsName(e.target.value)} placeholder={t("Supplier name *", "اسم المورد *")} className={INP} data-testid="pe-ns-name" /><input value={nsPhone} onChange={(e) => setNsPhone(e.target.value)} placeholder={t("Mobile (optional)", "الجوال (اختياري)")} className={INP} /><input value={nsTax} onChange={(e) => setNsTax(e.target.value)} placeholder={t("VAT number (optional)", "الرقم الضريبي (اختياري)")} className={INP} /></div>
            <div className="flex justify-end gap-2 mt-2"><button type="button" onClick={() => { setShowAddSup(false); setNsName(""); }} className="text-xs text-slate-400 px-2 py-1">{t("Cancel", "إلغاء")}</button><button type="button" onClick={() => void addSupplier()} disabled={addingSup || !nsName.trim()} className="flex items-center gap-1.5 bg-blue-600 disabled:opacity-50 text-white text-xs font-bold px-3 py-1.5 rounded-lg" data-testid="pe-ns-save"><Check size={14} /> {t("Add", "إضافة")}</button></div></div>}
        </div>

        <div className={`${CARD} p-4 space-y-3`}>
          {readDoc && recon && <div className="rounded-xl border border-sky-500/30 bg-sky-500/5 px-3 py-2 text-xs text-slate-200 flex flex-wrap items-center gap-x-4 gap-y-1.5" data-testid="pe-read-bar">
            <b className="text-blue-300">{t("Read from the document", "مقروء من المستند")}: {readDoc.info.items.length ? t(`${readDoc.info.items.length} item(s)`, `${readDoc.info.items.length} بند`) : t("totals only", "الإجماليات فقط")}</b>
            {nNeed > 0 && <b className="text-amber-300" data-testid="pe-need">{t(`${nNeed} item(s) need linking`, `${nNeed} بند بحاجة لربط بصنف`)}</b>}
            {nAuto > 0 && <b className="text-amber-300" data-testid="pe-auto">{t(`${nAuto} suggested automatically — review`, `${nAuto} مقترح تلقائيًا — راجعه`)}</b>}
            {([["sub", t("Subtotal", "قبل الضريبة"), readDoc.read.subtotal, totals.subtotal], ["vat", t("VAT", "الضريبة"), readDoc.read.vat, totals.tax], ["total", t("Total", "الإجمالي"), readDoc.read.total, totals.total]] as const).map(([k, lb, rd, fm]) => <span key={k} data-testid={`pe-recon-${k}`} data-ok={recon[k] ? "1" : "0"} className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border ${recon[k] ? "border-emerald-500/40 text-emerald-300" : "border-amber-500/50 text-amber-300"}`} title={t(`Document ${fmt(rd)} · Form ${fmt(fm)}`, `المستند ${fmt(rd)} · النموذج ${fmt(fm)}`)}>{recon[k] ? <Check size={12} /> : <AlertTriangle size={12} />}{lb} <span dir="ltr" className="tabular-nums">{fmt(rd)}{recon[k] ? "" : ` ≠ ${fmt(fm)}`}</span></span>)}
          </div>}
          {fKind === "inventory" ? (
            <div className="relative">
              <Search size={18} className="absolute top-1/2 -translate-y-1/2 start-3 text-slate-500" /><ScanLine size={18} className="absolute top-1/2 -translate-y-1/2 end-3 text-slate-500" />
              <input ref={searchRef} value={q} onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} onKeyDown={(e) => void onSearchKey(e)} className={`${INP} ps-10 pe-10 py-3 text-base`} autoComplete="off" data-testid="pe-search"
                placeholder={t("F1 · Search by code, name (Arabic/English) or barcode…", "F1 · ابحث بالكود أو الاسم (عربي/إنجليزي) أو الباركود…")} />
            </div>
          ) : <div className="flex justify-end"><button type="button" onClick={addLine} className="flex items-center gap-1 text-blue-400 text-xs font-bold" data-testid="pe-add-line"><Plus size={14} /> {t("Add line", "إضافة سطر")}</button></div>}
          {assignTo != null && (() => { const al = lines.find((x) => x.key === assignTo); return <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-xs text-amber-300 flex items-center justify-between gap-2" data-testid="pe-assign-bar"><span>{t("Pick the item for:", "اختر الصنف للبند:")} <b>{al?.src?.desc || al?.description}</b></span><button type="button" onClick={() => { setAssignTo(null); setOpen(false); setQ(""); }} className="text-amber-300 underline font-bold">{t("Cancel", "إلغاء")}</button></div>; })()}
          {msg && <div className={`text-[11px] ${msg.ok ? "text-emerald-300" : "text-red-300"}`} data-testid="pe-msg">{msg.text}</div>}

          {fKind === "inventory" && open && (
            <div className="rounded-xl border border-blue-500/40 bg-slate-950/60 overflow-hidden" data-testid="pe-hits">
              <div className="flex items-center justify-between px-3 py-1.5 text-[11px] text-slate-400 bg-slate-800/60">
                <span>{searching ? t("Searching…", "جارٍ البحث…") : t(`${hits.length} result(s)`, `${hits.length} نتيجة`)}</span>
                <span><span className={KBD}>↑↓</span> {t("move", "تنقل")} · <span className={KBD}>Enter</span> {t("add", "إضافة")} · <span className={KBD}>Esc</span> {t("close", "إغلاق")}</span>
              </div>
              <div className="max-h-[46vh] overflow-auto">
                {!searching && hits.length === 0 && <div className="px-4 py-6 text-center text-sm text-slate-500" data-testid="pe-nohits">{t("No matching items", "لا أصناف مطابقة")}</div>}
                {hits.map((h, i) => <button type="button" key={h.id} onMouseEnter={() => setHi(i)} onMouseDown={(e) => e.preventDefault()} onClick={() => choose(h)} data-testid="pe-hit" data-hi={hi === i ? "1" : undefined} aria-selected={hi === i}
                  className={`w-full text-start px-4 py-1.5 text-sm border-t border-slate-800 first:border-t-0 grid grid-cols-[11rem_1fr] gap-4 items-center ${hi === i ? "bg-blue-600/25" : "hover:bg-slate-800"}`}>
                  <span className="text-xs text-slate-400 truncate" dir="ltr">{h.product_code ?? "—"}</span><span className="font-semibold truncate">{hitTags[h.id] && hitTags[h.id] !== "name" && <span className={`me-2 rounded px-1.5 py-0.5 text-[10px] font-bold ${hitTags[h.id] === "near" ? "bg-sky-500/20 text-sky-300" : "bg-emerald-500/20 text-emerald-300"}`} data-testid="pe-hit-tag">{hitTags[h.id] === "exact" ? t("Same code", "نفس الكود") : hitTags[h.id] === "code" ? t("Code match", "كود مطابق") : t("Close code", "كود قريب")}</span>}{h.product_name}</span></button>)}
              </div>
              {cur && <div className="flex flex-wrap items-center gap-x-6 gap-y-1 px-4 py-2 text-sm bg-slate-800/70 border-t border-slate-700" data-testid="pe-detail">
                <span className="text-slate-400 truncate max-w-[40%]">{cur.product_name}</span>
                <span className={`font-bold ${cur.quantity <= 0 ? "text-red-400" : cur.quantity <= 2 ? "text-amber-300" : "text-emerald-400"}`}>{t("Stock", "المتاح")}: {cur.quantity}</span>
                <span className="font-bold text-slate-100" dir="ltr">{t("Current cost", "التكلفة الحالية")}: {fmt(cur.price)} {cur$}</span>
              </div>}
            </div>
          )}

          <div className="overflow-x-auto rounded-xl border border-slate-800">
            <table className="w-full text-sm min-w-[760px]" data-testid="pe-lines">
              <thead className="bg-slate-800/70 text-slate-300 text-xs"><tr>
                <th className="p-2 w-10">#</th><th className="p-2 text-start w-40">{t("Code", "الكود")}</th><th className="p-2 text-start">{fKind === "inventory" ? t("Item", "اسم الصنف") : t("Description", "الوصف")}</th>
                <th className="p-2 w-24">{t("Qty", "الكمية")}</th><th className="p-2 w-32">{t("Unit cost", "تكلفة الوحدة")}</th><th className="p-2 w-28">{t("VAT", "الضريبة")}</th><th className="p-2 w-28">{t("Total", "الإجمالي")}</th><th className="p-2 w-10" /></tr></thead>
              <tbody>
                {shownLines.length === 0 && <tr className="border-t border-slate-800"><td colSpan={8} className="p-6 text-center text-sm text-slate-500" data-testid="pe-empty">{t("No items yet — search above by name / code / barcode and press Enter to add.", "لا أصناف بعد — ابحث بالأعلى بالاسم / الكود / الباركود ثم Enter للإضافة.")}</td></tr>}
                {shownLines.map((l, i) => { const errs = errMap.get(l.key) ?? []; const bad = showErrs && errs.length > 0; const cd = costDelta(l.unit_cost, l.cur_cost, fInclusive, taxRate); const lt = r2((num(l.qty) ?? 0) * (num(l.unit_cost) ?? 0)); const vat = fInclusive ? r2(lt - lt / (1 + taxRate / 100)) : r2(lt * taxRate / 100); return (
                  <tr key={l.key} data-testid="pe-line" data-line-key={l.key} data-bad={bad ? "1" : undefined} onClick={() => { if (readDoc && l.src) setActiveLine(l.key); }} onFocusCapture={() => { if (readDoc && l.src) setActiveLine(l.key); }} className={`border-t border-slate-800 ${bad ? "bg-red-500/5" : ""} ${readDoc && activeLine === l.key ? "bg-yellow-500/10 outline outline-1 outline-yellow-500/40" : ""}`}>
                    <td className="p-2 text-center text-slate-500">{i + 1}</td>
                    <td className="p-2 text-xs text-slate-400" dir="ltr">{l.code || "—"}</td>
                    <td className="p-2">{fKind === "inventory" ? (l.product_id != null ? <div><div className="font-semibold" data-testid="pe-line-name">{l.description}</div>{l.stock != null && <div className="text-[11px] text-slate-500" data-testid="pe-line-stock">{t("Stock", "المتاح")}: {l.stock}</div>}<MatchedNote line={l} onPick={(sg) => assignProduct(l.key, { id: sg.id, product_code: sg.code, product_name: sg.name, price: sg.price, quantity: sg.quantity })} onSearch={() => startAssign(l.key)} onConfirm={() => setLines((ls) => ls.map((x) => (x.key === l.key && x.src ? { ...x, src: { ...x.src, state: "done" } } : x)))} /></div> : l.src ? <UnmatchedCell line={l} onPick={(sg) => assignProduct(l.key, { id: sg.id, product_code: sg.code, product_name: sg.name, price: sg.price, quantity: sg.quantity })} onSearch={() => startAssign(l.key)} onCreate={() => setNewProdFor(l.key)} /> : <div className="text-xs text-slate-500">{t("— pick an item above —", "— اختر صنفًا من البحث أعلاه —")}</div>)
                      : <input ref={(el) => { refs.current[`${l.key}:desc`] = el; }} value={l.description} onChange={(e) => setLine(l.key, { description: e.target.value })} placeholder={t("Line description (expense / service / asset)", "وصف السطر (مصروف/خدمة/أصل)")} className={INP} data-testid="pe-desc" onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); refs.current[`${l.key}:qty`]?.focus(); } }} />}
                      {bad && <div className="text-[11px] text-red-400" data-testid="pe-line-err">{errs.map(errText).join(" · ")}</div>}</td>
                    <td className="p-2"><input ref={(el) => { refs.current[`${l.key}:qty`] = el; }} value={l.qty} onChange={(e) => setLine(l.key, { qty: e.target.value })} inputMode="decimal" dir="ltr" aria-label={t("Quantity", "الكمية")} className={`${INP} text-center`} data-testid="pe-qty" onFocus={(e) => e.currentTarget.select()} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); refs.current[`${l.key}:cost`]?.focus(); } }} /></td>
                    <td className="p-2"><input ref={(el) => { refs.current[`${l.key}:cost`] = el; }} value={l.unit_cost} onChange={(e) => setLine(l.key, { unit_cost: e.target.value })} inputMode="decimal" dir="ltr" aria-label={t("Unit cost", "تكلفة الوحدة")} className={`${INP} text-center`} data-testid="pe-cost" onFocus={(e) => e.currentTarget.select()}
                      onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (fKind === "inventory") { searchRef.current?.focus(); setOpen(true); } else if (i === lines.length - 1) addLine(); else refs.current[`${lines[i + 1].key}:desc`]?.focus(); } }} />
                      {cd != null && cd !== 0 && <div className={`text-[10px] font-mono text-center mt-0.5 ${cd > 0 ? "text-red-300" : "text-emerald-300"}`} dir="ltr" data-testid="pe-delta" title={t("vs current item cost", "مقارنة بتكلفة الصنف الحالية")}>{cd > 0 ? "▲" : "▼"} {fmt(Math.abs(cd))}%</div>}</td>
                    <td className="p-2 text-center" dir="ltr">{fmt(vat)}</td>
                    <td className="p-2 text-center font-bold" dir="ltr" data-testid="pe-line-total">{fmt(lt)}</td>
                    <td className="p-2 text-center"><button type="button" onClick={() => delLine(l.key)} aria-label={t("Delete line", "حذف السطر")} className="text-red-400 hover:text-red-300" data-testid="pe-del"><Trash2 size={16} /></button></td>
                  </tr>); })}
              </tbody>
            </table>
          </div>
          <div className="text-[11px] text-slate-500" data-testid="pe-count">{t("Lines", "الأسطر")}: {real.length} · {t("Units", "الوحدات")}: {Math.round(unitsN * 1000) / 1000}</div>
        </div>

        <div className="grid gap-4 lg:grid-cols-3">
          <div className={`${CARD} p-4`}>
            <h3 className="font-bold mb-3">{t("Accounts & VAT", "الحسابات والضريبة")}</h3>
            <label className={LBL}>{fKind === "inventory" ? t("Inventory account (debit)", "حساب المخزون (مدين)") : fKind === "asset" ? t("Asset account (debit)", "حساب الأصل (مدين)") : t("Expense account (debit)", "حساب المصروف (مدين)")}</label>
            <SearchSelect<number> value={fDebitAcc} onChange={(v) => setFDebitAcc(v === "" ? "" : Number(v))} className={`${INP} flex items-center justify-between gap-2 text-start`} emptyLabel={t("— choose —", "— اختر —")} testId="pe-debit" options={debitOptions.map((a) => ({ value: a.id, label: a.name, hint: a.code }))} />
            {code && <div className="mt-1 text-[11px] text-slate-500">{code.code} · {code.name}</div>}
            {fKind === "inventory" && foreignInventoryOwner(invOwners, fDebitAcc, shopId) != null && <div className="mt-1 text-[11px] font-bold text-amber-300" role="alert" data-testid="pe-foreign-inv">{t("This inventory account belongs to another branch. Use this branch's account.", "حساب المخزون هذا يخص فرعًا آخر. استخدم حساب مخزون هذا الفرع.")}</div>}
            <label className={LBL + " mt-3"}>{t("Input VAT account", "ضريبة المدخلات")}</label>
            <SearchSelect<number> value={fTaxAcc} onChange={(v) => setFTaxAcc(v === "" ? "" : Number(v))} className={`${INP} flex items-center justify-between gap-2 text-start`} emptyLabel={t("— no VAT —", "— بدون ضريبة —")} testId="pe-taxacc" options={accounts.filter((a) => !a.is_group && /ضريبة|مدخلات|vat|tax/i.test(a.name)).map((a) => ({ value: a.id, label: a.name, hint: a.code }))} />
            <div className="grid grid-cols-2 gap-3 mt-3"><div><label className={LBL}>{t("VAT rate %", "نسبة الضريبة %")}</label><input value={fRate} onChange={(e) => setFRate(e.target.value)} inputMode="decimal" dir="ltr" className={INP} data-testid="pe-rate" /></div>
              <div><label className={LBL}>{t("VAT mode", "طريقة الضريبة")}</label><div className="flex gap-1.5"><button type="button" onClick={() => setFInclusive(false)} className={seg(!fInclusive)} data-testid="pe-excl">{t("Excl.", "غير شامل")}</button><button type="button" onClick={() => setFInclusive(true)} className={seg(fInclusive)} data-testid="pe-incl">{t("Incl.", "شامل")}</button></div></div></div>
          </div>
          <div className={`${CARD} p-4`}>
            <h3 className="font-bold mb-3">{t("Payment", "السداد")}</h3>
            <label className={LBL}>{t("Payment method", "طريقة السداد")}</label><div className="grid grid-cols-4 gap-1.5">{(["credit", "cash", "partial", "card"] as PurchasePayType[]).map((x) => <button key={x} type="button" onClick={() => setFPay(x)} className={seg(fPay === x)} data-testid={`pe-pay-${x}`}>{PAYL[x][l2]}</button>)}</div>
            {(fPay === "cash" || fPay === "card" || fPay === "partial") && <div className="mt-3"><label className={LBL}>{fPay === "card" ? t("Bank / terminal", "البنك/الشبكة") : t("Treasury / bank", "الخزنة/البنك")}</label><SearchSelect<number> value={fTreasury} onChange={(v) => setFTreasury(v === "" ? "" : Number(v))} className={`${INP} flex items-center justify-between gap-2 text-start`} emptyLabel={t("— choose —", "— اختر —")} testId="pe-treasury" options={treasuryOptions.map((x) => ({ value: x.id, label: x.name }))} /></div>}
            {fPay === "partial" && <div className="mt-3"><label className={LBL}>{t("Paid now", "المبلغ المدفوع الآن")}</label><input value={fPaid} onChange={(e) => setFPaid(e.target.value)} inputMode="decimal" dir="ltr" placeholder="0.00" className={INP} data-testid="pe-paid" /></div>}
            {supplierRequired && <div className="mt-3"><label className={LBL}>{t("Due date", "تاريخ الاستحقاق")}</label><DatePicker value={fDue} onChange={(e) => setFDue(e.target.value)} className={INP + " [color-scheme:dark]"} data-testid="pe-due" />
              <div className="flex flex-wrap gap-1 mt-1.5">{([[15, t("15 days", "15 يوم")], [30, t("30 days", "30 يوم")], [45, t("45 days", "45 يوم")]] as const).map(([n, l]) => <button key={n} type="button" onClick={() => setFDue(addDays(fDate, n))} className="text-[11px] px-2 py-1 rounded-md bg-slate-800 border border-slate-700 text-slate-300" data-testid={`pe-term-${n}`}>{l}</button>)}<button type="button" onClick={() => setFDue(endOfMonth(fDate))} className="text-[11px] px-2 py-1 rounded-md bg-slate-800 border border-slate-700 text-slate-300" data-testid="pe-term-eom">{t("End of month", "نهاية الشهر")}</button></div></div>}
            <div className="mt-3"><label className={LBL}>{t("Notes", "ملاحظات")}</label><input value={fNotes} onChange={(e) => setFNotes(e.target.value)} placeholder={t("optional", "اختياري")} className={INP} data-testid="pe-notes" /></div>
          </div>
          <div className={`${CARD} p-4 text-sm`} data-testid="pe-totals">
            {totRow(t("Items total (before VAT)", "إجمالي الأصناف (قبل الضريبة)"), fmt(totals.subtotal), "pe-t-sub")}
            {totRow(t(`VAT (${taxRate}%)`, `ضريبة القيمة المضافة (${taxRate}%)`), fmt(totals.tax), "pe-t-tax")}
            <div className="flex justify-between mt-2 px-3 py-3 rounded-xl bg-blue-600/20 border border-blue-500/40 text-base"><b>{t("Invoice total", "إجمالي الفاتورة")}</b><span dir="ltr" className="font-bold"><span data-testid="pe-t-total">{fmt(totals.total)}</span> {cur$}</span></div>
            <div className="mt-2">{totRow(t("Paid", "المدفوع"), fmt(paidNow), "pe-t-paid", "text-emerald-400")}{totRow(t("Due", "المستحق"), fmt(dueNow), "pe-t-due", "text-amber-300")}</div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 sticky bottom-0 bg-slate-950/90 backdrop-blur py-3 border-t border-slate-800">
          <div className="flex flex-wrap gap-2">
            <button type="button" className="px-4 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm flex items-center gap-2" onClick={previewDraft} disabled={!real.length} data-testid="pe-preview"><Printer size={15} />{t("Print preview", "معاينة الطباعة")} <span className={KBD}>F9</span></button>
            <button type="button" className="px-4 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm flex items-center gap-2" onClick={saveDraftNow} data-testid="pe-save-draft"><Save size={15} />{t("Save draft", "حفظ كمسودة")} <span className={KBD}>F8</span></button>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => void cancelEntry()} disabled={saving} className="px-4 py-2 rounded-lg border border-red-500/40 text-red-300 text-sm flex items-center gap-2" data-testid="pe-cancel"><X size={15} />{t("Cancel", "إلغاء")}</button>
            <button type="button" onClick={() => void save()} disabled={saving || !!saved} className="px-5 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white text-sm font-bold flex items-center gap-2" data-testid="pe-save"><Check size={16} />{saving ? t("Saving…", "جارٍ الحفظ…") : t("Save & post", "حفظ وترحيل")} <span className={KBD}>F10</span></button>
          </div>
        </div>
      </>)}
    </div>
    {split && readDoc && <aside className="hidden lg:block sticky top-3 h-[calc(100vh-1.5rem)]" data-testid="pe-doc-pane"><ReaderViewer file={readDoc.file} boxes={docBoxes} activeId={activeLine != null ? `l${activeLine}` : null} onPick={pickBox} onClose={() => setShowDoc(false)} /></aside>}
    {docSheet && readDoc && <div className="lg:hidden fixed inset-0 z-[90] bg-black/70 p-2" role="dialog" data-testid="pe-doc-sheet"><ReaderViewer file={readDoc.file} boxes={docBoxes} activeId={activeLine != null ? `l${activeLine}` : null} onPick={(id) => { pickBox(id); setDocSheet(false); }} onClose={() => setDocSheet(false)} /></div>}
    {newProdFor != null && shopId != null && (() => { const nl = lines.find((x) => x.key === newProdFor); return <QuickProductDialog orgId={org.id} shopId={shopId} initial={{ name: nl?.src?.desc ?? nl?.description ?? "", cost: num(nl?.unit_cost ?? "") ?? undefined }} onClose={() => setNewProdFor(null)}
      onCreated={(np) => { const k = newProdFor; setNewProdFor(null); if (np.queued || np.id <= 0) { notify(t("The item was saved offline and will be created when the internet returns — link it after syncing.", "حُفظ الصنف دون إنترنت وسيُنشأ عند عودة الاتصال — اربطه بالبند بعد المزامنة.")); return; } assignProduct(k, { id: np.id, product_code: np.product_code, product_name: np.product_name, price: np.cost, quantity: np.quantity }); notify(t("Item created and linked.", "أُنشئ الصنف وربط بالبند.")); }} />; })()}
    </div>
  );
}
