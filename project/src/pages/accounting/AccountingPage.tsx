// =============================================================
// src/pages/accounting/AccountingPage.tsx
// وحدة المحاسبة — واجهة مُحسّنة (تعمل في الثيمين الفاتح والداكن):
//   دليل الحسابات · القيود اليومية · كشف حساب · ميزان المراجعة.
// الدفاتر على مستوى المؤسسة (من الفرع النشط)، مع مركز تكلفة بالفرع.
// عناصر جديدة: مسار تنقّل (breadcrumb) · بطاقة رقم القيد (JV) ·
//   نوع القيد · مركز تكلفة لكل سطر · حفظ كمسودة/ترحيل · ملاحظات عامة ·
//   فلاتر (نوع/حالة/بحث) · تعديل قيد.
// =============================================================

import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import SearchSelect from "../../components/ui/SearchSelect";
import {
  Home, ChevronLeft, Network, BookOpen, FileText, Scale,
  Plus, Lock, Download, Save, Check, Search,
  Building2,
  Wallet, Landmark, ArrowDownCircle, Users, Printer,
  TrendingDown, TrendingUp, BarChart3, ShoppingCart,
  LayoutDashboard, RotateCcw, ShieldCheck, CalendarCheck, Percent, ScrollText, ClipboardList,
} from "lucide-react";
import ActionMenu from "../../components/ui/ActionMenu";
import BudgetTab from "./budget/BudgetTab";
import { useAuth } from "../../context/AuthContext";
import { supabase } from "../lib/supabase";
import * as DB from "../lib/accountingDb";
import TreasuryPage from "./treasury/TreasuryPage";
import ChartTab from "./chart/ChartTab";
import LedgerTab from "./ledger/LedgerTab";
import PartiesTab from "./parties/PartiesTab";
import StatementsTab from "./statements/StatementsTab";
import IntegrityTab from "./integrity/IntegrityTab";
import PeriodTab from "./period/PeriodTab";
import AuditTab from "./audit/AuditTab";
import ApprovalsTab from "./approvals/ApprovalsTab";
import VatReturnTab from "./vat/VatReturnTab";
import SalesItemsReport from "./salesItems/SalesItemsReport";
import AssetsTab from "./assets/AssetsTab";
import PrepaidTab from "./prepaid/PrepaidTab";
import { buildReportHTML, openPrint, type ReportCol } from "./shared/printReport";
import * as XLSX from "xlsx";
import { useLang } from "../../context/LanguageContext";
import JournalCenter from "./journal/JournalCenter";
import { loadOpening, saveOpeningDelta } from "./openingApi";
import { stockHint } from "./stockHintLogic";
import GoLivePanel from "./GoLivePanel";
import { dayAfter } from "./goLiveLogic";
import { groupHolders, moveAmount, postableDescendants, toForm } from "./openingLogic";
import AccountingDashboard from "./dash/AccountingDashboard";
import { cashBankOptions } from "../lib/cashAccounts";
import { reportScope } from "../lib/reportScope";
import { salesReturnsCandidates } from "../lib/branchAccounts";
import type { GLAccount, GLLine, EntryWithLines, AccType } from "../lib/accountingDb";
import { smartMatch } from "../lib/smartSearch";
import DatePicker from '../../components/ui/DatePicker';
import { buildSalesReturnHTML, salesReturnLabel } from "../sales/salesReturnPrint";
import { ensureZatcaQr } from "../lib/zatcaClient";
import { fetchPrintOrg, type PrintOrg } from "../sales/salesInvoiceApi";
import { buildInvoiceHTML, printHTML } from "../sales/salesInvoicePrint";
import { ACTIVE, curAr } from "../lib/orgConfig";
import { useOrgConfig } from "../../context/OrgConfigContext";
import { saveCache, loadCache, cacheKey } from "../../lib/offline/cache";
import { newOpId, isNetworkError } from "../../lib/offline/queue";
import { pendingReturnedQty, postReturnRpc, queueReturn, returnsInvoicesKey, type ReturnRpcPayload } from "../purchases/offlineReturns";

import { confirmAsync } from '../../components/ConfirmDialog';
import { notify } from '../../components/Toaster';
import { fetchHeader } from "./shared/printHeaderApi";
import { type HeaderInfo } from "./shared/printHeaderLogic";
const fmt = (n: number) => (Math.round(n * 100) / 100).toLocaleString("en-US", { maximumFractionDigits: 2 });
const today = () => new Date().toISOString().slice(0, 10);
const monthStart = () => new Date().toISOString().slice(0, 8) + "01";

// ── رموز تنسيق موحّدة (كلاسات قياسية يعيد theme.css تلوينها للثيمين) ──
const CARD = "bg-slate-900 border border-slate-800 rounded-2xl";
const INPUT = "w-full bg-slate-950 border border-slate-700 rounded-xl text-white px-3 py-2 text-sm outline-none focus:border-blue-500 transition-colors";
const SELECT = INPUT;
const DATE = INPUT + " [color-scheme:dark]";
const LABEL = "text-[10px] text-slate-500 font-bold mb-1 block";
const BTN_PRIMARY = "inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-[#fff] font-bold text-xs transition-colors disabled:opacity-50";
const BTN_SOFT = "inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-slate-800 border border-slate-700 text-slate-300 hover:text-white font-bold text-xs transition-colors disabled:opacity-50";
const BTN_SUCCESS = "inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-emerald-950 font-extrabold text-sm transition-colors disabled:opacity-50";
const BTN_GHOST_EM = "inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 font-bold text-xs transition-colors disabled:opacity-50 hover:bg-emerald-500/20";
const BTN_GHOST_BL = "inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-blue-500/10 border border-blue-500/20 text-blue-300 font-bold text-xs transition-colors disabled:opacity-50 hover:bg-blue-500/20";

type Tab = "dashboard" | "chart" | "opening" | "journal" | "sales" | "sales-returns" | "sales-items" | "pos-ledger" | "ledger" | "trial" | "statements" | "assets" | "prepaid" | "treasury" | "parties" | "integrity" | "period" | "budget" | "vat" | "audit" | "approvals";
const TYPE_OPTS: AccType[] = ["asset", "liability", "equity", "revenue", "expense"];
const TABS: { k: Tab; label: string; icon: any }[] = [
  { k: "dashboard", label: "لوحة التحكم", icon: LayoutDashboard },
  { k: "chart", label: "دليل الحسابات", icon: Network },
  { k: "opening", label: "الأرصدة الافتتاحية", icon: Landmark },
  { k: "journal", label: "القيود اليومية", icon: BookOpen },
  { k: "sales", label: "المبيعات", icon: ShoppingCart },
  { k: "pos-ledger", label: "دفتر نقاط البيع", icon: ShoppingCart },
  { k: "sales-returns", label: "مرتجعات المبيعات", icon: RotateCcw },
  { k: "sales-items", label: "المبيعات بالأصناف", icon: ShoppingCart },
  { k: "treasury", label: "الخزن والبنوك", icon: Wallet },
  { k: "parties", label: "العملاء والموردين", icon: Users },
  { k: "ledger", label: "كشف حساب", icon: FileText },
  { k: "trial", label: "ميزان المراجعة", icon: Scale },
  { k: "statements", label: "القوائم المالية", icon: BarChart3 },
  { k: "budget", label: "الموازنات", icon: ClipboardList },
  { k: "integrity", label: "سلامة البيانات", icon: ShieldCheck },
  { k: "period", label: "إقفال الفترات", icon: CalendarCheck },
  { k: "approvals", label: "الاعتمادات", icon: ShieldCheck },
  { k: "audit", label: "سجل التدقيق", icon: ScrollText },
  { k: "vat", label: "إقرار الضريبة", icon: Percent },
  { k: "assets", label: "الأصول", icon: Building2 },
  { k: "prepaid", label: "المصروفات المقدمة", icon: Building2 },
];

const TAB_EN: Record<Tab, string> = { dashboard: "Dashboard", chart: "Chart of Accounts", opening: "Opening Balances", journal: "Journal Entries", sales: "Sales", "sales-returns": "Sales Returns", "pos-ledger": "POS Ledger", "sales-items": "Sales by Items", treasury: "Treasury & Banks", parties: "Customers & Suppliers", ledger: "Account Statement", trial: "Trial Balance", statements: "Financial Statements", assets: "Assets", prepaid: "Prepaid Expenses", integrity: "Data Integrity", period: "Period Closing", budget: "Budgets", vat: "VAT Return", audit: "Audit Log", approvals: "Approvals" };

function SectionHead({ icon: Icon, title, extra }: { icon: any; title: string; extra?: any }) {
  return (
    <div className="px-4 py-3 border-b border-slate-800 flex items-center gap-2.5">
      <span className="w-8 h-8 rounded-lg bg-blue-500/10 flex items-center justify-center text-blue-400"><Icon size={16} /></span>
      <h2 className="text-sm font-bold text-white">{title}</h2>
      {extra && <div className="mr-auto">{extra}</div>}
    </div>
  );
}

// ── طباعة كشف الحساب بترويسة المؤسسة (اسم/رقم ضريبي/سجل تجاري/شعار) ──
type PrintRow = { date: string; no: string; acc?: string; desc: string; debit: number; credit: number; running: number; extra?: string[] };
function printStatement(shop: any, o: {
  heading: string; account: string; from?: string; to?: string;
  showAccountCol?: boolean; opening?: number | null;
  rows: PrintRow[]; totalDebit: number; totalCredit: number; finalBalance: number; extraCols?: string[];
}) {
  const xc = o.extraCols || [];
  const period = (o.from && o.to) ? `الفترة: ${o.from} إلى ${o.to}` : (o.to ? `حتى: ${o.to}` : "");
  const acc = !!o.showAccountCol;
  const cols: ReportCol[] = [{ label: "التاريخ", align: "center", ltr: true }, { label: "القيد", align: "center", ltr: true }, ...(acc ? [{ label: "الحساب" } as ReportCol] : []), { label: "البيان" }, ...xc.map((l) => ({ label: l }) as ReportCol), { label: "مدين", align: "end" }, { label: "دائن", align: "end" }, { label: "الرصيد", align: "end" }];
  const pad = (v: (string | number | null)[]): (string | number | null)[] => v;
  const rows = [
    ...(o.opening != null ? [pad(["", "", ...(acc ? [""] : []), "رصيد افتتاحي", ...xc.map(() => ""), null, null, o.opening])] : []),
    ...o.rows.map((r) => pad([r.date || "", r.no, ...(acc ? [r.acc || ""] : []), r.desc || "—", ...xc.map((_, k) => r.extra?.[k] ?? ""), r.debit || null, r.credit || null, r.running])),
  ];
  const html = buildReportHTML({
    title: o.heading, subtitle: [o.account, period].filter(Boolean).join(" · "), orgName: shop?.shop_name || "المؤسسة",
    taxNumber: shop?.tax_number ?? null, logoUrl: shop?.logo_url ?? null, address: shop?.address ?? null, dir: "rtl", lang: "ar", cols, rows,
    totals: ["", "", ...(acc ? [""] : []), "الإجمالي", ...xc.map(() => ""), o.totalDebit, o.totalCredit, o.finalBalance],
  });
  if (!openPrint(html)) notify("فضلاً اسمح بالنوافذ المنبثقة لهذا الموقع لتفعيل الطباعة.");
}

// منتقي حساب قابل للبحث (بالاسم أو رقم الحساب) — يحل محل select الطويل
// تنقل بالأسهم داخل قوائم الاختيار: ↓ من حقل البحث إلى أول عنصر، ↑/↓ بين العناصر، ↑ من أول عنصر يرجع للبحث. Enter يختار (زر أصلي).
function navPickerList(e: React.KeyboardEvent<HTMLElement>) {
  if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
  const root = e.currentTarget;
  const opts = Array.from(root.querySelectorAll<HTMLElement>(".max-h-60 button:not([data-ph])"));
  if (!opts.length) return;
  e.preventDefault();
  const i = opts.indexOf(document.activeElement as HTMLElement);
  if (e.key === "ArrowDown") { const n = opts[Math.min(opts.length - 1, i + 1)]; n.focus(); n.scrollIntoView({ block: "nearest" }); }
  else if (i <= 0) root.querySelector<HTMLElement>("input")?.focus();
  else { const n = opts[i - 1]; n.focus(); n.scrollIntoView({ block: "nearest" }); }
}

function AccountPicker({ value, onChange, options, placeholder = "— اختر حساب", size = "sm", navId, onCreate }: {
  value: number | ""; onChange: (v: number | "") => void; options: GLAccount[]; placeholder?: string; size?: "sm" | "md"; navId?: string; onCreate?: () => void;
}) {
  const { lang } = useLang(); const en = lang === "en";
  const nm = (a: GLAccount) => (en && a.name_en ? a.name_en : a.name);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const btnRef = useRef<HTMLButtonElement>(null);
  const [rect, setRect] = useState<{ top: number; left: number; width: number } | null>(null);
  const selected = options.find((a) => a.id === value);
  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return options;
    return options.filter((a) => smartMatch(s, a.code, a.name, a.name_en));
  }, [q, options]);
  const openIt = () => {
    const r = btnRef.current?.getBoundingClientRect();
    if (r) setRect({ top: r.bottom + 4, left: r.left, width: r.width });
    setQ(""); setOpen(true);
  };
  const closeIt = () => { setOpen(false); window.setTimeout(() => btnRef.current?.focus(), 0); };
  const pick = (id: number | "") => { onChange(id); closeIt(); };
  const btnCls = size === "sm"
    ? "w-full min-w-[180px] bg-slate-950 border border-slate-700 rounded-lg text-white px-2 py-1.5 text-xs outline-none focus:border-blue-500"
    : "w-full bg-slate-950 border border-slate-700 rounded-xl text-white px-3 py-2 text-sm outline-none focus:border-blue-500";
  return (
    <>
      <button ref={btnRef} type="button" data-nav={navId} onClick={openIt} className={btnCls + " text-right flex items-center gap-1"}>
        <span className={`flex-1 truncate ${selected ? "" : "text-slate-500"}`}>{selected ? `${selected.code} - ${nm(selected)}` : placeholder}</span>
        <ChevronLeft size={12} className="text-slate-500 -rotate-90 shrink-0" />
      </button>
      {open && rect && (
        <div className="fixed inset-0 z-[95]" onClick={() => closeIt()}>
          <div className="absolute bg-slate-900 border border-slate-700 rounded-xl shadow-2xl overflow-hidden" style={{ top: rect.top, left: rect.left, width: Math.max(rect.width, 240), maxWidth: "90vw" }} onClick={(e) => e.stopPropagation()} onKeyDown={navPickerList} dir={en ? "ltr" : "rtl"}>
            <div className="flex items-center gap-2 px-2.5 py-2 border-b border-slate-800">
              <Search size={13} className="text-slate-500 shrink-0" />
              <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (filtered[0]) pick(filtered[0].id); } else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeIt(); } }} placeholder={en ? "Search by name or code…" : "ابحث بالاسم أو رقم الحساب…"} className="flex-1 bg-transparent text-white text-xs outline-none placeholder:text-slate-600" />
            </div>
            <div className="max-h-60 overflow-y-auto py-1">
              {placeholder && <button type="button" data-ph onClick={() => pick("")} className="w-full text-right px-3 py-1.5 text-xs text-slate-500 hover:bg-slate-800/60 focus:bg-blue-500/25 focus:outline-none">{placeholder}</button>}
              {filtered.length === 0 ? <div className="px-3 py-3 text-center text-slate-500 text-xs">{en ? "No results" : "لا نتائج"}</div> : (
                filtered.map((a) => (
                  <button key={a.id} type="button" onClick={() => pick(a.id)} className={`w-full flex items-center gap-2 px-3 py-1.5 text-right text-xs hover:bg-slate-800/60 focus:bg-blue-500/25 focus:outline-none ${a.id === value ? "bg-blue-500/10" : ""}`}>
                    <span className="font-mono text-slate-400 [direction:ltr] shrink-0">{a.code}</span>
                    <span className="flex-1 text-slate-200 truncate">{nm(a)}</span>
                  </button>
                ))
              )}
            </div>
            {onCreate && <button type="button" data-testid="picker-new-account" onClick={() => { setOpen(false); onCreate(); }} className="w-full flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-blue-300 border-t border-slate-800 hover:bg-slate-800/60 focus:bg-blue-500/25 focus:outline-none"><Plus size={13} />{en ? "New account" : "حساب جديد"}</button>}
          </div>
        </div>
      )}
    </>
  );
}

// حساب الذمة الفعلي لطرف: حسابه الخاص، وإلا حساب مركزه (الأب)
function resolvePartyAccount(p: DB.GLParty, all: DB.GLParty[]): number | null {
  if (p.account_id) return p.account_id;
  if (p.parent_id) { const parent = all.find((x) => x.id === p.parent_id); return parent?.account_id ?? null; }
  return null;
}

// منتقي طرف (عميل/مورد) قابل للبحث — يُستخدم في القيود والسندات
function PartyPicker({ parties, onPick, value, placeholder = "— اختر طرف", size = "md", compact = false }: {
  parties: DB.GLParty[]; onPick: (p: DB.GLParty) => void; value?: number | ""; placeholder?: string; size?: "sm" | "md"; compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const { lang: pl } = useLang(); const en = pl === "en";
  const [drill, setDrill] = useState<DB.GLParty | null>(null);   // المركز المفتوح لعرض فروعه
  const btnRef = useRef<HTMLButtonElement>(null);
  const [rect, setRect] = useState<{ top: number; left: number; width: number } | null>(null);
  const actives = useMemo(() => parties.filter((p) => p.is_active !== false), [parties]);
  const childrenOf = useMemo(() => {
    const m = new Map<number, DB.GLParty[]>();
    actives.forEach((p) => { if (p.parent_id != null) { if (!m.has(p.parent_id)) m.set(p.parent_id, []); m.get(p.parent_id)!.push(p); } });
    return m;
  }, [actives]);
  const topLevel = useMemo(() => actives.filter((p) => p.parent_id == null), [actives]);
  const searching = q.trim().length > 0;
  const searchResults = useMemo(() => {
    const s = q.trim().toLowerCase();
    return actives.filter((p) => smartMatch(s, p.name, p.phone));
  }, [q, actives]);
  const selected = value ? parties.find((p) => p.id === value) : null;
  const openIt = () => { const r = btnRef.current?.getBoundingClientRect(); if (r) setRect({ top: r.bottom + 4, left: r.left, width: r.width }); setQ(""); setDrill(null); setOpen(true); };
  const closeIt = () => { setOpen(false); window.setTimeout(() => btnRef.current?.focus(), 0); };
  const pick = (p: DB.GLParty) => { onPick(p); closeIt(); };
  const nameOf = (id: number | null) => (id == null ? "" : parties.find((x) => x.id === id)?.name || "");
  const leaf = (p: DB.GLParty, hint: string) => (
    <button key={p.id} type="button" onClick={() => pick(p)} className={`w-full flex items-center gap-2 px-3 py-1.5 text-right text-xs hover:bg-slate-800/60 ${p.id === value ? "bg-blue-500/10" : ""}`}>
      <span className="flex-1 text-slate-200 truncate">{p.name}</span>
      <span className="text-[9px] text-slate-500">{hint}</span>
    </button>
  );
  return (
    <>
      {compact ? (
        <button ref={btnRef} type="button" onClick={openIt} title={en ? "Pick customer/supplier" : "اختيار عميل/مورد"} className="w-8 h-8 shrink-0 rounded-lg bg-blue-500/10 text-blue-300 flex items-center justify-center hover:bg-blue-500/20"><Users size={14} /></button>
      ) : (
        <button ref={btnRef} type="button" onClick={openIt} className={(size === "sm" ? "w-full bg-slate-950 border border-slate-700 rounded-lg text-white px-2 py-1.5 text-xs" : "w-full bg-slate-950 border border-slate-700 rounded-xl text-white px-3 py-2 text-sm") + " outline-none focus:border-blue-500 text-right flex items-center gap-1"}>
          <span className={`flex-1 truncate ${selected ? "" : "text-slate-500"}`}>{selected ? selected.name : placeholder}</span>
          <ChevronLeft size={12} className="text-slate-500 -rotate-90 shrink-0" />
        </button>
      )}
      {open && rect && (
        <div className="fixed inset-0 z-[95]" onClick={() => setOpen(false)}>
          <div className="absolute bg-slate-900 border border-slate-700 rounded-xl shadow-2xl overflow-hidden" style={{ top: rect.top, left: compact ? Math.max(8, rect.left - 220) : rect.left, width: compact ? 270 : Math.max(rect.width, 250), maxWidth: "90vw" }} onClick={(e) => e.stopPropagation()} onKeyDown={navPickerList} dir="rtl">
            <div className="flex items-center gap-2 px-2.5 py-2 border-b border-slate-800">
              <Search size={13} className="text-slate-500 shrink-0" />
              <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (searchResults[0]) pick(searchResults[0]); } else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeIt(); } }} placeholder={en ? "Search name, phone or tax no…" : "ابحث بالاسم أو الجوال أو الرقم الضريبي…"} className="flex-1 bg-transparent text-white text-xs outline-none placeholder:text-slate-600" />
            </div>
            <div className="max-h-60 overflow-y-auto py-1">
              {searching ? (
                searchResults.length === 0
                  ? <div className="px-3 py-3 text-center text-slate-500 text-xs">{en ? "No results — add the party in Customers & Suppliers" : "لا نتائج — أضِف الطرف من «العملاء والموردين»"}</div>
                  : searchResults.map((p) => (
                      <button key={p.id} type="button" onClick={() => pick(p)} className={`w-full flex items-center gap-2 px-3 py-1.5 text-right text-xs hover:bg-slate-800/60 ${p.id === value ? "bg-blue-500/10" : ""}`}>
                        <span className="flex-1 text-slate-200 truncate">{p.name}</span>
                        <span className="text-[9px] text-slate-500">{p.type === "customer" ? (en ? "Customer" : "عميل") : (en ? "Supplier" : "مورد")}</span>
                        {p.parent_id != null && <span className="text-[9px] text-blue-300/70 truncate">{en ? "Under" : "تحت"} {nameOf(p.parent_id)}</span>}
                      </button>
                    ))
              ) : drill ? (
                <>
                  <button type="button" onClick={() => setDrill(null)} className="w-full flex items-center gap-1 px-3 py-1.5 text-right text-[11px] text-blue-300 hover:bg-slate-800/60 border-b border-slate-800"><ChevronLeft size={12} /> {en ? "Back to all" : "رجوع للكل"}</button>
                  <div className="px-3 py-1 text-[9px] text-slate-500">فروع {drill.name}</div>
                  {drill.account_id ? leaf(drill, "المركز نفسه") : null}
                  {(childrenOf.get(drill.id) || []).map((c) => leaf(c, "فرعي"))}
                  {(childrenOf.get(drill.id) || []).length === 0 && !drill.account_id && <div className="px-3 py-3 text-center text-slate-500 text-xs">لا فروع</div>}
                </>
              ) : (
                topLevel.length === 0
                  ? <div className="px-3 py-3 text-center text-slate-500 text-xs">لا عملاء/موردين — أضِفهم من «العملاء والموردين»</div>
                  : topLevel.map((p) => {
                      const kids = childrenOf.get(p.id) || [];
                      return kids.length > 0 ? (
                        <button key={p.id} type="button" onClick={() => setDrill(p)} className="w-full flex items-center gap-2 px-3 py-1.5 text-right text-xs hover:bg-slate-800/60">
                          <Users size={12} className="text-blue-400/70 shrink-0" />
                          <span className="flex-1 text-slate-200 truncate font-medium">{p.name}</span>
                          <span className="text-[9px] text-slate-500">{kids.length} فرعي</span>
                          <ChevronLeft size={12} className="text-slate-500 shrink-0" />
                        </button>
                      ) : leaf(p, p.type === "customer" ? "عميل" : "مورد");
                    })
              )}
            </div>
            {!searching && !drill && <div className="px-3 py-1.5 text-[9px] text-slate-500 border-t border-slate-800">اختر المركز لعرض فروعه · أو ابحث بالاسم مباشرة</div>}
          </div>
        </div>
      )}
    </>
  );
}

export default function AccountingPage({ section, onSection, onNavigate }: { section?: string; onSection?: (s: string) => void; onNavigate?: (p: string) => void } = {}) {
  const { ownedShopId, branches, isAdmin: isAdminFlag } = (useAuth() as any) ?? {};
  const { t: tr, lang: uiLang, isRTL: uiRTL } = useLang();
  const [org, setOrg] = useState<{ id: number; name: string } | null>(null);
  const [orgLoading, setOrgLoading] = useState(true);
  const [accounts, setAccounts] = useState<GLAccount[]>([]);
  const [internalTab, setInternalTab] = useState<Tab>("journal");
  const tab: Tab = (section as Tab) || internalTab;                       // يتحكم به الشريط الجانبي إن وُجد
  const setTab = (k: Tab) => { if (onSection) onSection(k); else setInternalTab(k); };
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      setOrgLoading(true);
      const o = await DB.getOrgForBranch(ownedShopId ?? null);
      if (!active) return;
      setOrg(o);
      if (o) setAccounts(await DB.fetchAccounts(o.id));
      setOrgLoading(false);
    })();
    return () => { active = false; };
  }, [ownedShopId]);

  const reloadAccounts = useCallback(async () => { if (org) setAccounts(await DB.fetchAccounts(org.id)); }, [org]);

  // بيانات المؤسسة/الفرع للطباعة (اسم/شعار/رقم ضريبي/سجل تجاري)
  const [shopInfo, setShopInfo] = useState<any>(null);
  // ترويسة المنشأة: الاسم/الرقم الضريبي من المنشأة، والعنوان من المقر الرئيسي (لا عنوان فرع المستخدم). الفرع المحدد يُستبدل عنوانه عند الطباعة عبر forBranch.
  useEffect(() => {
    if (!ownedShopId) { setShopInfo(null); return; }
    let alive = true;
    (async () => {
      const { data: own } = await supabase.from("shops").select("id, shop_name, logo_url, commercial_registration, phone, address").eq("id", ownedShopId).single();
      let hdr: HeaderInfo | null = null;
      if (org?.id) { try { hdr = await fetchHeader(org.id); } catch { hdr = null; } }
      if (!alive) return;
      if (!own && !hdr) { setShopInfo(null); return; }
      setShopInfo(hdr
        ? { ...(own || {}), shop_name: hdr.shop_name || (own as any)?.shop_name, logo_url: hdr.logo_url ?? (own as any)?.logo_url ?? null, commercial_registration: hdr.commercial_registration ?? (own as any)?.commercial_registration ?? null,
            phone: hdr.phone ?? (own as any)?.phone ?? null, address: hdr.address ?? null, tax_number: hdr.tax_number, branches: hdr.branches }
        : own);
    })();
    return () => { alive = false; };
  }, [ownedShopId, org?.id]);

  // قائمة الأطراف (عملاء/موردين) — لاختيارها داخل القيود والسندات
  const [parties, setParties] = useState<DB.GLParty[]>([]);
  useEffect(() => { if (org) DB.fetchParties(org.id).then(setParties); }, [org]);
  const refreshParties = useCallback(async () => { if (org) setParties(await DB.fetchParties(org.id)); }, [org]);

  const postable = useMemo(() => accounts.filter((a) => !a.is_group).sort((a, b) => a.code.localeCompare(b.code)), [accounts]);
  const accById = useMemo(() => new Map(accounts.map((a) => [a.id, a] as const)), [accounts]);
  const branchName = (id: number | null | undefined) => (id == null ? "" : (branches || []).find((b: any) => b.id === id)?.name || (tr("Branch ", "فرع ") + id));

  if (orgLoading) return <div className="p-10 text-center text-slate-500 text-sm">{tr("Loading…", "جارٍ التحميل…")}</div>;
  if (!org) return (
    <div className="p-4 lg:p-6" dir={uiRTL ? "rtl" : "ltr"}>
      <div className="bg-amber-500/10 border border-amber-500/20 rounded-2xl p-8 text-center max-w-lg mx-auto">
        <h2 className="text-amber-400 font-bold text-lg mb-2">{tr("Organization-level accounting", "الحسابات على مستوى المؤسسة")}</h2>
        <p className="text-slate-400 text-sm">{tr("The current branch is not linked to an organization. Link it to an organization from the Groups/Branches page first to enable the ledgers.", "الفرع الحالي غير مرتبط بمؤسسة. اربط الفرع بمؤسسة من صفحة المجموعات/المحلات أولًا لتفعيل الدفاتر.")}</p>
      </div>
    </div>
  );

  // «الخزن والبنوك»: صفحة مستقلة ثنائية اللغة (ترويستها ومسار تنقّلها داخلها)
  if (tab === "treasury") {
    return (
      <div className="p-4 lg:p-6 min-h-screen">
        <TreasuryPage org={org} postable={postable} accById={accById} branches={branches || []} parties={parties} shop={shopInfo} />
      </div>
    );
  }

  const activeTab = TABS.find((t) => t.k === tab)!;
  const ActiveIcon = activeTab.icon;
  const tabLabel = uiLang === "en" ? TAB_EN[activeTab.k] : activeTab.label;
  const shellDir = uiRTL ? "rtl" : "ltr";

  return (
    <div className="p-4 lg:p-6 min-h-screen" dir={shellDir}>
      {/* مسار التنقّل */}
      <nav className="flex items-center gap-1.5 text-[11px] text-slate-500 mb-3 flex-wrap">
        <span className="inline-flex items-center gap-1"><Home size={12} /> {tr("Home", "الرئيسية")}</span>
        <ChevronLeft size={12} className="opacity-60" />
        <span className="text-slate-400 font-bold">{tab === "sales" || tab === "sales-returns" || tab === "sales-items" || tab === "pos-ledger" ? tr("Sales", "المبيعات") : tr("Accounting", "الحسابات")}</span>
        <ChevronLeft size={12} className="opacity-60" />
        <span className="text-blue-400 font-bold">{tabLabel}</span>
      </nav>

      {/* الترويسة — تعكس القسم النشط (التنقّل من الشريط الجانبي) */}
      <div className="flex flex-wrap items-center justify-between gap-4 mb-5">
        <div className="flex items-center gap-3">
          <span className="w-11 h-11 rounded-2xl bg-blue-500/10 flex items-center justify-center text-blue-400"><ActiveIcon size={22} /></span>
          <div>
            <h1 className="text-2xl font-black text-white leading-tight">{tabLabel}</h1>
            <p className="text-slate-500 text-xs mt-0.5">{tab === "sales-returns" ? tr("Sales returns — posted to the ledger and returned to stock", "مرتجعات المبيعات — تُرحَّل للدفتر وتُرجع الكميات للمخزون") : tab === "pos-ledger" ? tr("POS ledger — POS invoices and returns only, separate from the sales ledger", "دفتر نقاط البيع — فواتير ومرتجعات نقاط البيع فقط، منفصلة عن دفتر المبيعات") : tab === "sales" ? tr("Sales management — posted to the ledger automatically", "إدارة المبيعات والفواتير — مرحّلة للدفتر تلقائيًا") : tr("Accounting — one ledger at organization level", "الحسابات — دفتر موحّد على مستوى المؤسسة")}</p>
          </div>
        </div>
        <div className="inline-flex items-center gap-2.5 bg-slate-900 border border-slate-800 rounded-xl px-4 py-2">
          <Building2 size={16} className="text-slate-500" />
          <div>
            <div className="text-[10px] text-slate-500 font-bold">{tr("Organization", "المؤسسة")}</div>
            <div className="text-sm font-bold text-white">{org.name}</div>
          </div>
        </div>
      </div>

      {tab === "dashboard" && <AccountingDashboard org={org} accounts={accounts} parties={parties} branches={branches || []} onSection={(k: string) => setTab(k as Tab)} onNavigate={onNavigate} />}
      {tab === "chart" && <ChartTab org={org} shop={shopInfo} accounts={accounts} branches={branches || []} reload={reloadAccounts} busy={busy} setBusy={setBusy} />}
      {tab === "opening" && <OpeningTab org={org} accounts={accounts} postable={postable} branches={branches} />}
      {tab === "journal" && <JournalCenter org={org} postable={postable} accById={accById} branches={branches || []} branchName={(id: number) => branchName(id)} parties={parties} ui={{ AccountPicker, PartyPicker, resolvePartyAccount }} onAccountsChanged={reloadAccounts} onSection={onSection ? (k: string) => setTab(k as Tab) : undefined} shopInfo={shopInfo} isAdmin={!!isAdminFlag} />}
      {tab === "sales-returns" && <SalesTab returnsMode org={org} postable={postable} accById={accById} branches={branches} branchName={branchName} parties={parties} onPartiesChange={refreshParties} shop={shopInfo} onNavigate={onNavigate} />}
      {tab === "pos-ledger" && <SalesTab channel="pos" org={org} postable={postable} accById={accById} branches={branches} branchName={branchName} parties={parties} onPartiesChange={refreshParties} shop={shopInfo} onNavigate={onNavigate} />}
      {tab === "sales" && <SalesTab org={org} postable={postable} accById={accById} branches={branches} branchName={branchName} parties={parties} onPartiesChange={refreshParties} shop={shopInfo} onNavigate={onNavigate} />}
      {tab === "ledger" && <LedgerTab org={org} accounts={accounts} branches={branches} shop={shopInfo} parties={parties} printStatement={printStatement} />}
      {tab === "trial" && <TrialTab shop={shopInfo} org={org} accById={accById} postable={postable} branches={branches} />}
      {tab === "sales-items" && org && <SalesItemsReport org={org} branches={branches || []} head={{ taxNumber: shopInfo?.tax_number, logoUrl: shopInfo?.logo_url, address: shopInfo?.address }} />}
      {tab === "statements" && <StatementsTab org={org} accounts={accounts} branches={branches} shop={shopInfo} />}
      {tab === "integrity" && org && <IntegrityTab org={org} accounts={accounts} branches={branches || []} />}
      {tab === "budget" && org && <BudgetTab org={org} accounts={accounts} branches={branches || []} />}
      {tab === "period" && org && <PeriodTab org={org} accounts={accounts} branches={branches || []} canEdit={!!isAdminFlag} />}
      {tab === "approvals" && org && <ApprovalsTab org={org} onOpenJournal={() => setTab("journal")} />}
      {tab === "audit" && org && <AuditTab org={org} accounts={accounts} />}
      {tab === "vat" && org && <VatReturnTab org={org} accounts={accounts} onOpenPeriod={() => setTab("period")} />}
      {tab === "prepaid" && <PrepaidTab org={org} accounts={accounts} postable={postable} branches={branches} />}
      {tab === "assets" && <AssetsTab org={org} accounts={accounts} postable={postable} branches={branches} shop={shopInfo} />}
      {tab === "parties" && <PartiesTab org={org} accounts={accounts} onAccountsChanged={reloadAccounts} postable={postable} accById={accById} branches={branches} shop={shopInfo} printStatement={printStatement} />}
    </div>
  );
}

// ══════════════ القيود اليومية ══════════════

// ══════════════ لوحة التحكم المحاسبية ══════════════

// ══════════════ ميزان المراجعة ══════════════
function TrialTab({ org, shop, accById, branches }: any) {
  const { t, isRTL } = useLang(); const dir = isRTL ? "rtl" : "ltr";
  const multiBranch = branches && branches.length > 1;
  const [from, setFrom] = useState(monthStart());
  const [to, setTo] = useState(today());
  const [fBranch, setFBranch] = useState<string>("");
  const [rows, setRows] = useState<{ id: number; code: string; name: string; debit: number; credit: number }[]>([]);
  const [loading, setLoading] = useState(false);

  const run = async () => {
    setLoading(true);
    const entries = await DB.fetchEntries(org.id, from, to, fBranch ? Number(fBranch) : null);
    const agg = new Map<number, { debit: number; credit: number }>();
    entries.forEach((e: EntryWithLines) => (e.lines || []).forEach((l) => {
      if (fBranch && l.branch_id != null && Number(l.branch_id) !== Number(fBranch)) return;
      const g = agg.get(l.account_id) || { debit: 0, credit: 0 };
      g.debit += Number(l.debit) || 0; g.credit += Number(l.credit) || 0;
      agg.set(l.account_id, g);
    }));
    const out: any[] = [];
    agg.forEach((v, id) => { const a = accById.get(id); if (a && (v.debit || v.credit)) out.push({ id, code: a.code, name: a.name, debit: v.debit, credit: v.credit }); });
    out.sort((a, b) => a.code.localeCompare(b.code));
    setRows(out); setLoading(false);
  };

  const totD = rows.reduce((s, r) => s + r.debit, 0);
  const totC = rows.reduce((s, r) => s + r.credit, 0);

  const exportExcel = () => {
    const r2 = (n: number) => Math.round(n * 100) / 100;
    const aoa: (string | number)[][] = [
      [t("Trial balance", "ميزان المراجعة")],
      [`${org.name} — ${from} ${t("To", "إلى")} ${to}`],
      [],
      [t("Code", "الكود"), t("Account", "الحساب"), t("Debit", "مدين"), t("Credit", "دائن"), t("Balance", "الرصيد")],
      ...rows.map((r) => [r.code, r.name, r2(r.debit), r2(r.credit), r2(r.debit - r.credit)]),
      [],
      [t("Total", "الإجمالي"), "", r2(totD), r2(totC), r2(totD - totC)],
    ];
    const ws = XLSX.utils.aoa_to_sheet(aoa); ws["!cols"] = [{ wch: 14 }, { wch: 42 }, { wch: 16 }, { wch: 16 }, { wch: 16 }];
    const wb = XLSX.utils.book_new(); (wb as unknown as { Workbook: unknown }).Workbook = { Views: [{ RTL: dir === "rtl" }] };
    XLSX.utils.book_append_sheet(wb, ws, t("Trial balance", "ميزان المراجعة").slice(0, 31));
    XLSX.writeFile(wb, `${t("Trial_balance", "ميزان_المراجعة")}_${from}_${to}.xlsx`);
  };

  const printTrial = () => {
    const sc = reportScope({ orgName: org.name, shop, branchId: fBranch ? Number(fBranch) : null, branches });
    const ok = openPrint(buildReportHTML({
      title: t("Trial balance", "ميزان المراجعة"), subtitle: t(`${from} to ${to}`, `${from} إلى ${to}`), orgName: sc.name, taxNumber: shop?.tax_number, logoUrl: shop?.logo_url, address: sc.address, dir: "rtl", lang: "ar",
      cols: [{ label: t("Code", "الكود"), mono: true }, { label: t("Account", "الحساب") }, { label: t("Debit", "مدين"), align: "end" }, { label: t("Credit", "دائن"), align: "end" }, { label: t("Balance", "الرصيد"), align: "end" }],
      rows: rows.map((r) => [r.code, r.name, r.debit, r.credit, r.debit - r.credit]), totals: [t("Total", "الإجمالي"), "", totD, totC, totD - totC],
    }));
    if (!ok) notify(t("Enable pop-ups to print.", "فعّل النوافذ المنبثقة للطباعة."));
  };

  const diff = Math.abs(totD - totC) < 0.01;

  return (
    <div>
      <div className={`${CARD} p-3 mb-4`}>
        <div className="flex flex-wrap items-end gap-3">
          <div><label className={LABEL}>{t("From", "من")}</label><DatePicker value={from} onChange={(e) => setFrom(e.target.value)} className={DATE} /></div>
          <div><label className={LABEL}>{t("To", "إلى")}</label><DatePicker value={to} onChange={(e) => setTo(e.target.value)} className={DATE} /></div>
          {multiBranch && <div><label className={LABEL}>{t("Branch", "الفرع")}</label><SearchSelect<string> value={fBranch} onChange={(v) => setFBranch(String(v))} className={`${SELECT} flex items-center justify-between gap-2 text-start`} emptyLabel={t("All branches", "كل الفروع")} options={(branches as any[]).map((b) => ({ value: String(b.id), label: b.name }))} /></div>}
          <button onClick={run} disabled={loading} className={BTN_PRIMARY}><Scale size={14} /> {loading ? t("Working…", "جارٍ…") : t("Show trial balance", "عرض الميزان")}</button>
          <ActionMenu className="px-3 py-2" testId="trial-actions" groups={[{ id: "out", title: t("Export & print", "تصدير وطباعة"), items: [
            { id: "excel", label: "Excel", icon: <Download size={15} />, disabled: !rows.length, onSelect: exportExcel },
            { id: "print", label: t("Print", "طباعة"), icon: <Printer size={15} />, disabled: !rows.length, onSelect: printTrial },
          ] }]} />
        </div>
      </div>

      <div className={`${CARD} overflow-hidden`}>
        <SectionHead icon={Scale} title={t("Trial balance", "ميزان المراجعة")} extra={
          <span className={`text-[11px] font-bold ${diff ? "text-emerald-400" : "text-amber-400"}`}>{diff ? t("✓ Balanced", "✓ متوازن") : `فرق: ${fmt(totD - totC)}`}</span>
        } />
        <div className="overflow-x-auto">
          <table className="w-full border-collapse" style={{ minWidth: 560 }}>
            <thead><tr>{[t("Code", "الكود"), t("Account", "الحساب"), t("Debit", "مدين"), t("Credit", "دائن"), t("Balance", "الرصيد")].map((h) => <th key={h} className="text-[10px] px-2 py-2.5 bg-slate-950 text-slate-500 whitespace-nowrap border-b border-slate-700">{h}</th>)}</tr></thead>
            <tbody>
              {rows.map((r) => { const bal = r.debit - r.credit; return (
                <tr key={r.id} className="hover:bg-white/[0.02]">
                  <td className="px-2 py-2 text-xs text-center font-mono text-slate-400 [direction:ltr] border-b border-slate-800">{r.code}</td>
                  <td className="px-2 py-2 text-xs text-right text-slate-200 border-b border-slate-800">{r.name}</td>
                  <td className="px-2 py-2 text-xs text-center font-mono text-emerald-400 [direction:ltr] border-b border-slate-800">{r.debit ? fmt(r.debit) : "—"}</td>
                  <td className="px-2 py-2 text-xs text-center font-mono text-amber-400 [direction:ltr] border-b border-slate-800">{r.credit ? fmt(r.credit) : "—"}</td>
                  <td className={`px-2 py-2 text-xs text-center font-mono font-bold [direction:ltr] border-b border-slate-800 ${bal >= 0 ? "text-emerald-300" : "text-red-300"}`}>{fmt(bal)}</td>
                </tr>
              ); })}
              {rows.length === 0 && <tr><td colSpan={5} className="p-8 text-center text-slate-500 text-sm">{t("Press “Show trial balance” to see account balances for the period.", "اضغط «عرض الميزان» لعرض أرصدة الحسابات ضمن الفترة.")}</td></tr>}
            </tbody>
            {rows.length > 0 && (
              <tfoot><tr className="bg-slate-950 font-bold">
                <td colSpan={2} className="px-2 py-2.5 text-xs text-right text-slate-200 border-t border-slate-600">{t("Total", "الإجمالي")}</td>
                <td className="px-2 py-2.5 text-xs text-center font-mono text-emerald-400 [direction:ltr] border-t border-slate-600">{fmt(totD)}</td>
                <td className="px-2 py-2.5 text-xs text-center font-mono text-amber-400 [direction:ltr] border-t border-slate-600">{fmt(totC)}</td>
                <td className="border-t border-slate-600" />
              </tr></tfoot>
            )}
          </table>
        </div>
      </div>
    </div>
  );
}

// ══════════════ الأرصدة الافتتاحية ══════════════
function OpeningTab({ org, accounts, postable, branches }: any) {
  const { t } = useLang();
  const multiBranch = branches && branches.length > 1;
  const [date, setDate] = useState(`${new Date().getFullYear() - 1}-12-31`);
  const [fBranch, setFBranch] = useState<string>("");
  const [balances, setBalances] = useState<Record<number, string>>({});
  const [balAcc, setBalAcc] = useState<number | "">("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [existing, setExisting] = useState(false);
  const [goLiveDate, setGoLiveDate] = useState<string | null>(null);

  const natureById = useMemo(() => new Map<number, "debit" | "credit">(accounts.map((a: GLAccount) => [a.id, DB.natureOf(a.type)] as [number, "debit" | "credit"])), [accounts]);

  // قيمة المخزون الفعلية من وحدة المخزون (الكمية × التكلفة) — صفحة المخزون لا تُنشئ قيودًا، فلا تظهر في الميزانية إلا عبر حساب المخزون.
  const { ownedShopId: ownShop, branchFilter: bFilter } = (useAuth() as any) ?? {};
  // النطاق: فرع محدّد من فلتر الترويسة، وإلا كل فروع المنشأة. المقارنة بالدفتر تستخدم نفس النطاق.
  const scopeBranch: number | null = bFilter != null ? Number(bFilter) : null;
  const scopeName = scopeBranch != null ? ((branches || []).find((b: any) => Number(b.id) === scopeBranch)?.name ?? `#${scopeBranch}`) : null;
  const [stock, setStock] = useState<{ value: number; items: number; byShop: { shop: number; value: number; items: number }[] } | null>(null);
  const invAcc = useMemo(() => postable.find((x: GLAccount) => x.code === "1104") ?? postable.find((x: GLAccount) => x.type === "asset" && /مخزون|inventory/i.test(x.name)), [postable]);
  useEffect(() => {
    let off = false;
    (async () => {
      const ids = scopeBranch != null ? [scopeBranch] : Array.from(new Set([...(branches || []).map((b: any) => Number(b.id)), ...(ownShop ? [Number(ownShop)] : [])].filter((n) => Number.isFinite(n))));
      if (!ids.length) { setStock({ value: 0, items: 0, byShop: [] }); return; }
      let value = 0, items = 0; const per = new Map<number, { value: number; items: number }>();
      for (let from = 0; ; from += 1000) {
        const { data, error } = await supabase.from("products").select("id,shop_id,quantity,price").in("shop_id", ids).order("id").range(from, from + 999);
        if (error || off) { if (!off) setStock(null); return; }
        const rows = (data as any[]) || [];
        rows.forEach((r) => { const q = Number(r.quantity) || 0; if (q > 0) { const v = q * (Number(r.price) || 0); value += v; items++; const k = Number(r.shop_id); const c = per.get(k) ?? { value: 0, items: 0 }; c.value += v; c.items++; per.set(k, c); } });
        if (rows.length < 1000) break;
      }
      if (!off) setStock({ value: Math.round(value * 100) / 100, items, byShop: Array.from(per, ([shop, c]) => ({ shop, value: Math.round(c.value * 100) / 100, items: c.items })).sort((a, b) => b.value - a.value) });
    })();
    return () => { off = true; };
  }, [branches, ownShop, scopeBranch]);

  // رصيد حساب المخزون الفعلي في الدفتر (كل القيود المرحّلة) — للمقارنة مع قيمة وحدة المخزون
  const [invLedger, setInvLedger] = useState<{ net: number; lines: number } | null>(null);
  // كل حسابات المخزون: الحساب الرئيسي 1104 وكل فروعه (وليس أول حساب مطابق فقط)
  const invIds = useMemo(() => {
    const ids = new Set<number>(); if (invAcc) ids.add(invAcc.id);
    const root = (accounts as GLAccount[]).find((a) => a.code === "1104");
    if (root) { ids.add(root.id); let grew = true; while (grew) { grew = false; (accounts as GLAccount[]).forEach((a) => { if (a.parent_id != null && ids.has(a.parent_id) && !ids.has(a.id)) { ids.add(a.id); grew = true; } }); } }
    return Array.from(ids);
  }, [accounts, invAcc]);
  useEffect(() => {
    if (!invAcc || !invIds.length) { setInvLedger(null); return; }
    let off = false;
    (async () => {
      let sum = 0, n = 0;
      for (let from = 0; ; from += 1000) {
        let q = supabase.from("gl_journal_lines")
          .select("id,debit,credit,entry:gl_journal_entries!inner(status,organization_id)")
          .in("account_id", invIds).eq("entry.organization_id", org.id).eq("entry.status", "posted");
        if (scopeBranch != null) q = q.eq("branch_id", scopeBranch);
        const { data, error } = await q.order("id").range(from, from + 999);
        if (error || off) { if (!off) setInvLedger(null); return; }
        const rows = (data as any[]) || [];
        rows.forEach((r) => { sum += (Number(r.debit) || 0) - (Number(r.credit) || 0); n++; });
        if (rows.length < 1000) break;
      }
      if (!off) setInvLedger({ net: Math.round(sum * 100) / 100, lines: n });
    })();
    return () => { off = true; };
  }, [invAcc, invIds, org.id, existing, scopeBranch]);
  const sHint = useMemo(() => (stock && invLedger ? stockHint(stock.value, invLedger.net, invLedger.lines) : null), [stock, invLedger]);

  const [net, setNet] = useState<Map<number, number>>(new Map());
  const natureRef = useRef(natureById); natureRef.current = natureById;
  const load = useCallback(async () => {
    setLoading(true);
    // الرصيد الحالي = مجموع كل القيود الافتتاحية المرحّلة (لا آخر قيد فقط)
    const st = await loadOpening(org.id);
    setBalances(toForm(st.net, (id) => natureRef.current.get(id) ?? "debit")); setNet(st.net); setExisting(st.entries.length > 0);
    setGoLiveDate(st.goLive);
    if (st.firstDate) setDate(st.firstDate); else if (st.goLive) setDate(dayAfter(st.goLive));
    setLoading(false);
  }, [org.id]);
  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (balAcc === "") { const eq = accounts.find((a: GLAccount) => a.type === "equity" && !a.is_group); if (eq) setBalAcc(eq.id); }
  }, [accounts]); // eslint-disable-line

  const totals = useMemo(() => {
    let D = 0, C = 0;
    postable.forEach((a: GLAccount) => {
      const amt = Number(balances[a.id]) || 0; if (!amt) return;
      if (DB.natureOf(a.type) === "debit") D += amt; else C += amt;
    });
    D = Math.round(D * 100) / 100; C = Math.round(C * 100) / 100;
    return { D, C, diff: Math.round((D - C) * 100) / 100 };
  }, [balances, postable]);

  const save = async () => {
    if (totals.D === 0 && totals.C === 0) { notify(t("Enter at least one opening balance.", "أدخل رصيدًا افتتاحيًا واحدًا على الأقل.")); return; }
    if (Math.abs(totals.diff) > 0.009 && balAcc === "") { notify(t(`There is a difference of ${fmt(totals.diff)}. Choose a “Balancing account” to close it, or adjust the balances.`, `هناك فرق ${fmt(totals.diff)}. اختر «حساب الموازنة» ليُقفَل فيه الفرق، أو عدّل الأرصدة لتتوازن.`)); return; }
    if (existing && !await confirmAsync(t("Saving posts an adjustment entry for the differences only — previous opening entries stay untouched. Continue?", "سيُنشأ قيد تعديل بالفروقات فقط — القيود الافتتاحية السابقة تبقى كما هي. متابعة؟"))) return;
    setSaving(true);
    const res = await saveOpeningDelta(org.id, { date, branchId: fBranch ? Number(fBranch) : null, balances, natureOf: (id) => natureById.get(id) ?? "debit", balancingId: balAcc === "" ? null : Number(balAcc) });
    setSaving(false);
    if (!res.ok) { notify(t("Could not save: ", "تعذّر الحفظ: ") + res.error); return; }
    notify(!res.changed ? t("No changes to save.", "لا توجد تغييرات للحفظ.") : t(`Opening balances saved (${res.lines} adjustment lines)`, `تم حفظ الأرصدة الافتتاحية (${res.lines} سطر تعديل)`) + (Math.abs(res.plug) > 0.009 ? t(` — a difference of ${fmt(res.plug)} was closed to the balancing account`, ` — أُقفل فرق ${fmt(res.plug)} في حساب الموازنة`) : ""));
    await load();
  };

  // حسابات تجميعية عليها رصيد افتتاحي: تُنقل إلى حساب فرعي ثم يُحفظ التعديل (يبقى القيد الأصلي كما هو وتُنشأ فروقات)
  const holders = useMemo(() => groupHolders<GLAccount>(accounts, net), [accounts, net]);
  const [moveTo, setMoveTo] = useState<Record<number, string>>({});

  const bySide = (ty: AccType) => DB.natureOf(ty) === "debit" ? t("Debit", "مدين") : t("Credit", "دائن");
  const balanced = Math.abs(totals.diff) < 0.009;

  return (
    <div>
      <GoLivePanel orgId={org.id} goLive={goLiveDate} onDone={load} />
      <div className={`${CARD} p-3 mb-4`}>
        <div className="flex flex-wrap items-end gap-3">
          <div><label className={LABEL}>{t("Opening entry date", "تاريخ القيد الافتتاحي")}</label><DatePicker value={date} onChange={(e) => setDate(e.target.value)} className={DATE} /></div>
          {multiBranch && <div><label className={LABEL}>{t("Branch", "الفرع")}</label><SearchSelect<string> value={fBranch} onChange={(v) => setFBranch(String(v))} className={`${SELECT} flex items-center justify-between gap-2 text-start`} emptyLabel={t("Organization (no branch)", "المؤسسة (بدون فرع)")} options={(branches as any[]).map((b) => ({ value: String(b.id), label: b.name }))} /></div>}
          <div className="min-w-[200px]"><label className={LABEL}>{t("Balancing account (for the difference)", "حساب الموازنة (للفرق)")}</label><AccountPicker value={balAcc} onChange={(v) => setBalAcc(v === "" ? "" : v)} options={postable} placeholder={t("— usually capital", "— رأس المال عادةً")} size="md" /></div>
          <button onClick={save} disabled={saving || loading} className={BTN_SUCCESS}><Save size={15} /> {saving ? t("Working…", "جارٍ…") : t("Save balances", "حفظ الأرصدة")}</button>
          <div className="mr-auto text-left">
            <div className="text-[10px] text-slate-500">{t("Debit", "مدين")} {fmt(totals.D)} {t("· Credit", "· دائن")} {fmt(totals.C)}</div>
            <div className={`text-xs font-bold ${balanced ? "text-emerald-400" : "text-amber-400"}`}>{balanced ? t("✓ Balanced", "✓ متوازن") : `${t("Difference to be closed in the balancing entry", "فرق سيُقفَل في الموازنة")}: ${fmt(totals.diff)}`}</div>
          </div>
        </div>
        {invAcc && stock && stock.value > 0 && sHint && sHint.kind !== "none" && (
          <div className={`mt-3 flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2 ${sHint.kind === "matched" ? "border-emerald-500/30 bg-emerald-500/10" : "border-amber-500/30 bg-amber-500/10"}`} data-testid="open-stock-hint" data-kind={sHint.kind}>
            <p className={`text-[11px] flex-1 min-w-[220px] ${sHint.kind === "matched" ? "text-emerald-200" : "text-amber-200"}`}>
              {sHint.kind === "matched" && <>{t("✓ Stock is recorded in the books", "✓ المخزون مسجَّل محاسبيًا")} ({scopeName ?? t("All branches", "كل الفروع")}): {t("inventory accounts balance", "رصيد حسابات المخزون")} ({invIds.length > 1 ? t("1104 and children", "1104 وفروعه") : invAcc.code}) {t("in the ledger", "في الدفتر")} <b className="[direction:ltr] inline-block">{fmt(sHint.ledger)}</b> ≈ {t("stock module value", "قيمة وحدة المخزون")} <b className="[direction:ltr] inline-block">{fmt(sHint.stock)}</b>{Math.abs(sHint.diff) >= 0.01 ? <> ({t("valuation difference", "فرق تقييم")} {fmt(sHint.diff)} — {t("usually due to cost of goods sold", "يعود عادةً لتكلفة المبيعات")})</> : null}. {t("No fill needed.", "لا حاجة لأي تعبئة.")}</>}
              {sHint.kind === "gap" && <>[{scopeName ?? t("All branches", "كل الفروع")}] {t("inventory accounts balance", "رصيد حسابات المخزون")} ({invIds.length > 1 ? t("1104 and children", "1104 وفروعه") : invAcc.code}) {t("in the ledger", "في الدفتر")} <b className="[direction:ltr] inline-block">{fmt(sHint.ledger)}</b> {t("vs stock module value", "مقابل قيمة وحدة المخزون")} <b className="[direction:ltr] inline-block">{fmt(sHint.stock)}</b> — {t("difference", "الفرق")} {fmt(sHint.diff)}. {t("Review purchase and stocktake entries before any change; filling is not suggested because the account already has activity (to avoid duplication).", "راجع قيود المشتريات والجرد قبل أي تعديل؛ لا يُقترح التعبئة لأن الحساب عليه حركة (تفاديًا للازدواج).")}</>}
              {sHint.kind === "empty" && <>[{scopeName ?? t("All branches", "كل الفروع")}] {t("Stock module value:", "قيمة المخزون في وحدة المخزون:")} <b className="[direction:ltr] inline-block">{fmt(sHint.stock)}</b> ({stock.items} {t("items at cost", "صنف بالتكلفة")}) {t(`and no entry exists on account "${invAcc.name}"`, `ولا يوجد أي قيد على حساب «${invAcc.name}»`)} ({invAcc.code}) — {t("so it does not appear in the balance sheet. You can fill it as an opening balance.", "لذلك لا تظهر في الميزانية. يمكنك تعبئتها كرصيد افتتاحي.")}</>}
              {sHint.kind !== "matched" && stock.byShop.length > 0 && (
                <span className="block mt-1.5 text-[11px] opacity-90" data-testid="open-stock-breakdown">
                  أين المخزون؟ {stock.byShop.slice(0, 6).map((x) => `${(branches || []).find((b: any) => Number(b.id) === x.shop)?.name ?? `#${x.shop}`}: ${fmt(x.value)} (${x.items} صنف)`).join(" · ")} — افتح «المخزون» لهذا الفرع للتأكد من الكميات.
                </span>
              )}
            </p>
            {sHint.canFill && (
              <button type="button" data-testid="open-stock-fill" onClick={() => setBalances((p) => ({ ...p, [invAcc.id]: String(stock.value) }))} className="px-3 py-1.5 rounded-lg text-xs font-bold bg-amber-500/20 border border-amber-500/40 text-amber-100 hover:bg-amber-500/30">
                تعبئة حساب المخزون بهذه القيمة
              </button>
            )}
          </div>
        )}
        {existing && <p className="text-[11px] text-blue-300/80 mt-2">{t("A saved opening entry exists — values below are the current total of all opening entries. Saving posts an adjustment for the differences only; nothing is deleted.", "يوجد قيد افتتاحي محفوظ — القيم أدناه هي إجمالي كل القيود الافتتاحية الحالية. الحفظ يُنشئ قيد تعديل بالفروقات فقط ولا يُحذف شيء.")}</p>}
      </div>

      {holders.length > 0 && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 mb-4" data-testid="open-group-holders">
          <p className="text-xs font-bold text-amber-200 mb-2">{t("Opening balance sits on a group account — move it to a sub-account, then save.", "رصيد افتتاحي على حساب تجميعي — انقله إلى حساب فرعي ثم احفظ.")}</p>
          {holders.map((g: GLAccount) => { const kids = postableDescendants<GLAccount>(accounts, g.id); const amt = Number(balances[g.id]) || 0; return (
            <div key={g.id} className="flex flex-wrap items-center gap-2 py-1.5 border-t border-amber-500/20 first:border-t-0">
              <span className="text-[10px] font-mono text-amber-300 [direction:ltr] w-16 shrink-0">{g.code}</span>
              <span className="flex-1 min-w-[140px] text-xs text-amber-100 truncate">{g.name}</span>
              <b className="text-xs text-amber-100 [direction:ltr]">{fmt(amt)}</b>
              {amt !== 0 && kids.length > 0 ? (<>
                <SearchSelect<string> value={moveTo[g.id] ?? ""} onChange={(v) => setMoveTo((p) => ({ ...p, [g.id]: String(v) }))} className={`${SELECT} flex items-center justify-between gap-2 text-start`} emptyLabel={t("— Move to… —", "— انقل إلى… —")} testId={`open-move-sel-${g.id}`} options={kids.map((k: GLAccount) => ({ value: String(k.id), label: k.name, hint: k.code, keywords: k.name_en || "" }))} />
                <button type="button" disabled={!moveTo[g.id]} onClick={() => { setBalances((p) => moveAmount(p, g.id, Number(moveTo[g.id]))); setMoveTo((p) => ({ ...p, [g.id]: "" })); }} className="px-3 py-1.5 rounded-lg text-xs font-bold bg-amber-500/20 border border-amber-500/40 text-amber-100 disabled:opacity-40" data-testid={`open-move-${g.id}`}>{t("Move", "نقل")}</button>
              </>) : amt !== 0 ? <span className="text-[11px] text-amber-300">{t("No sub-accounts yet — add one in the chart of accounts first.", "لا توجد حسابات فرعية بعد — أضف حسابًا فرعيًا من دليل الحسابات أولًا.")}</span> : <span className="text-[11px] text-emerald-300">{t("Moved — press save.", "تم النقل — اضغط حفظ.")}</span>}
            </div>); })}
        </div>)}

      {TYPE_OPTS.map((ty) => {
        const list = postable.filter((a: GLAccount) => a.type === ty);
        if (!list.length) return null;
        return (
          <div key={ty} className={`${CARD} overflow-hidden mb-4`}>
            <div className="px-4 py-2.5 bg-slate-950 border-b border-slate-800 flex items-center justify-between">
              <span className="text-sm font-bold text-slate-200">{DB.TYPE_LABEL[ty]}</span>
              <span className="text-[10px] text-slate-500">{t("Normal balance:", "الرصيد الطبيعي:")} {bySide(ty)}</span>
            </div>
            <div className="divide-y divide-slate-800/60">
              {list.map((a: GLAccount) => (
                <div key={a.id} data-testid="open-row" className="group flex items-center gap-3 px-4 py-2 border-s-4 border-transparent transition-colors hover:bg-blue-500/10 focus-within:bg-blue-500/20 focus-within:border-blue-400">
                  <span className="text-[10px] font-mono text-slate-500 [direction:ltr] w-20 shrink-0 group-focus-within:text-blue-300 group-hover:text-blue-300">{a.code}</span>
                  <span className="flex-1 text-xs text-slate-300 truncate group-focus-within:font-bold group-focus-within:text-white group-hover:text-white">{a.name}</span>
                  <input type="number" step="0.01" inputMode="decimal" value={balances[a.id] ?? ""} onChange={(e) => setBalances((p) => ({ ...p, [a.id]: e.target.value }))} placeholder="0.00"
                    className="w-36 bg-slate-950 border border-slate-700 rounded-lg text-white px-3 py-1.5 text-xs text-center [direction:ltr] outline-none focus:border-blue-500" />
                </div>
              ))}
            </div>
          </div>
        );
      })}
      {postable.length === 0 && <div className={`${CARD} p-8 text-center text-slate-500 text-sm`}>{t("No accounts. Create the chart of accounts first from “Chart of accounts”.", "لا توجد حسابات. أنشئ دليل الحسابات أولًا من «دليل الحسابات».")}</div>}
    </div>
  );
}

// رسوم SVG خفيفة بلا مكتبات
// ══════════════ فواتير المبيعات (نقدي/آجل/جزئي + ضريبة) ══════════════
/** أرقام الفواتير التي مصدرها نقاط البيع من بين الفواتير الأصلية للمرتجعات المعطاة (لفصل دفتر نقاط البيع). */
function usePosInvoiceIds(orgId: number, returns: DB.GLSalesReturn[]): Set<number> {
  const [ids, setIds] = useState<Set<number>>(new Set());
  const key = returns.map((r) => r.original_invoice_id).join(",");
  useEffect(() => {
    let alive = true;
    const orig = returns.map((r) => Number(r.original_invoice_id)).filter((x) => Number.isFinite(x) && x > 0);
    if (!orig.length) { setIds(new Set()); return; }
    DB.fetchInvoiceSources(orgId, orig).then((m) => { if (alive) setIds(new Set([...m.entries()].filter(([, src]) => src === "pos").map(([id]) => id))); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orgId, key]);
  return ids;
}

function SalesTab({ org, postable, branches, branchName, parties, shop, onNavigate, returnsMode = false, channel = "sales" }: any) {
  const { t, isRTL } = useLang();
  const { cfg: orgCfg } = useOrgConfig(); const cfgCur = orgCfg.currency;
  const isPosCh = channel === "pos";
  const multiBranch = branches && branches.length > 1;
  const [from, setFrom] = useState(returnsMode ? new Date(Date.now() - 365 * 864e5).toISOString().slice(0, 10) : monthStart()); // المرتجع قد يخص فاتورة أقدم من الشهر الحالي
  const [to, setTo] = useState(today());
  const [fBranch, setFBranch] = useState<string>("");
  const [invoices, setInvoices] = useState<DB.GLSalesInvoice[]>([]);
  const [loading, setLoading] = useState(false);

  const [showReturnForm, setShowReturnForm] = useState(false);
  const [branch] = useState<string>(branches?.length === 1 ? String(branches[0].id) : "");
  const [treasuryRows, setTreasuryRows] = useState<DB.GLTreasury[]>([]);

  const reload = useCallback(async () => {
    setLoading(true);
    // فصل الدفاتر: نقاط البيع (source=pos) منفصلة تمامًا عن دفتر المبيعات الأساسي
    setInvoices((await DB.fetchSalesInvoices(org.id, from, to, fBranch ? Number(fBranch) : null)).filter((x) => (x.source === "pos") === isPosCh));
    setLoading(false);
  }, [org.id, from, to, fBranch, isPosCh]);
  useEffect(() => { reload(); }, [reload]);
  useEffect(() => { DB.fetchTreasuries(org.id).then(setTreasuryRows); }, [org.id]);
  const targetBranchId = branch ? Number(branch) : (fBranch ? Number(fBranch) : (branches?.length === 1 ? Number(branches[0].id) : null));
  // الحساب التجميعي لا يظهر؛ الصندوق/البنك غير التجميعي يظهر (مربوطًا بخزنة أو لا).
  const treasuryAccounts = (() => { const ids = new Set(cashBankOptions(postable, treasuryRows.filter((t) => t.branch_id == null || targetBranchId == null || t.branch_id === targetBranchId), "all", { branchOnly: targetBranchId != null }).map((o) => o.id)); return postable.filter((a: GLAccount) => ids.has(a.id)); })();

  // لا نختار حسابات الإيراد أو ضريبة المخرجات تلقائيًا؛ يلزم اعتماد الحساب الصحيح لكل فرع.




  const partyName = (id: number | null) => (id == null ? "" : parties.find((p: DB.GLParty) => p.id === id)?.name || "");
  const invCustomer = (inv: DB.GLSalesInvoice) => inv.customer_name || partyName(inv.party_id) || t("Cash customer", "عميل نقدي");

  const printInv = (inv: DB.GLSalesInvoice) => {
    // نفس قالب فاتورة المبيعات الموحّد (A4، المبلغ كتابةً، QR للسعودية فقط)
    void fetchPrintOrg(org.id, inv.branch_id ?? null).catch(() => null).then((po) => {
      const info: PrintOrg = po ?? { name: shop?.shop_name || org.name, tax_number: shop?.tax_number ?? null, commercial_registration: null, phone: null, address: null, logo_url: shop?.logo_url ?? null, country: null };
      printHTML(buildInvoiceHTML(inv, info, { paymentLabel: DB.PAYTYPE_LABEL[inv.payment_type], currency: curAr(), currencyCode: cfgCur }, isRTL ? "ar" : "en"));
    });
  };

  const tTotal = invoices.reduce((s, i) => s + (Number(i.total) || 0), 0);
  const tPaid = invoices.reduce((s, i) => s + (Number(i.paid_amount) || 0), 0);
  const tDue = tTotal - tPaid;

  // المرتجعات (لحساب الحالة ومؤشّر المرتجعات)
  const [returns, setReturns] = useState<DB.GLSalesReturn[]>([]);
  useEffect(() => { DB.fetchSalesReturns(org.id).then(setReturns); }, [org.id, invoices.length]);
  const posIds = usePosInvoiceIds(org.id, returns);
  const tReturns = useMemo(() => returns.filter((r) => (posIds.has(Number(r.original_invoice_id)) === isPosCh) && r.date >= from && r.date <= to && (!fBranch || r.branch_id === Number(fBranch))).reduce((s, r) => s + (Number(r.total) || 0), 0), [returns, from, to, fBranch, posIds, isPosCh]);
  const returnedByInvoice = useMemo(() => { const m = new Map<number, number>(); returns.forEach((r) => { if (r.original_invoice_id) m.set(r.original_invoice_id, (m.get(r.original_invoice_id) || 0) + (Number(r.total) || 0)); }); return m; }, [returns]);
  const invStatus = (inv: DB.GLSalesInvoice): { label: string; cls: string } => {
    const ret = returnedByInvoice.get(inv.id) || 0; const tot = Number(inv.total) || 0;
    if (ret > 0 && ret >= tot - 0.009) return { label: t("Fully returned", "مرتجعة بالكامل"), cls: "bg-red-500/15 text-red-300" };
    if (ret > 0) return { label: t("Partially returned", "مرتجعة جزئيًا"), cls: "bg-orange-500/15 text-orange-300" };
    const due = tot - (Number(inv.paid_amount) || 0);
    if ((inv.payment_type === "credit" || inv.payment_type === "partial") && due > 0.009) return { label: t("On credit", "آجلة"), cls: "bg-amber-500/15 text-amber-300" };
    if (due > 0.009) return { label: t("Partially paid", "مدفوعة جزئيًا"), cls: "bg-blue-500/15 text-blue-300" };
    return { label: t("Paid", "مدفوعة"), cls: "bg-emerald-500/15 text-emerald-300" };
  };
  const srcLabel = (inv: DB.GLSalesInvoice) => ((inv as any).source === "pos" ? "POS" : t("Manual", "يدوي"));

  // تجميعات اللوحة

  return (
    <div>
      <div className={`${CARD} p-3 mb-4`}>
        <div className="flex flex-wrap items-end gap-3">
          <div><label className={LABEL}>{t("From", "من")}</label><DatePicker value={from} onChange={(e) => setFrom(e.target.value)} className={DATE} /></div>
          <div><label className={LABEL}>{t("To", "إلى")}</label><DatePicker value={to} onChange={(e) => setTo(e.target.value)} className={DATE} /></div>
          {multiBranch && <div><label className={LABEL}>{t("Branch", "الفرع")}</label><SearchSelect<string> value={fBranch} onChange={(v) => setFBranch(String(v))} className={`${SELECT} flex items-center justify-between gap-2 text-start`} emptyLabel={t("All branches", "كل الفروع")} options={(branches as any[]).map((b) => ({ value: String(b.id), label: b.name }))} /></div>}
          {!returnsMode && !isPosCh && <button onClick={() => onNavigate?.("sales-invoice")} className={BTN_GHOST_EM}><Plus size={14} /> {t("New invoice", "فاتورة جديدة")}</button>}
          <button data-testid="new-return" onClick={() => setShowReturnForm(true)} disabled={invoices.length === 0} className={BTN_GHOST_BL} title={invoices.length === 0 ? t("No invoices in the selected period", "لا توجد فواتير ضمن الفترة المحددة") : t("Create sales return", "إنشاء مرتجع مبيعات")}><ArrowDownCircle size={14} /> {t("Create return", "إنشاء مرتجع")}</button>
          {!returnsMode && <ActionMenu className="px-3 py-2" testId="sales-actions" groups={[{ id: "go", title: t("Go to", "انتقال"), items: [
            { id: "pos", label: isPosCh ? t("POS screen", "شاشة نقاط البيع") : t("Point of sale", "نقاط البيع"), icon: <ShoppingCart size={15} />, onSelect: () => onNavigate?.("pos") },
            { id: "reports", label: t("Sales reports", "تقارير المبيعات"), icon: <BarChart3 size={15} />, onSelect: () => onNavigate?.("reports") },
          ] }]} />}
          <span className="text-[11px] text-slate-500 mr-auto">{invoices.length} {t("invoices · Outstanding from customers:", "فاتورة · متبقٍّ على العملاء:")} <span className="font-mono text-amber-300 font-bold">{fmt(tDue)}</span></span>
        </div>
      </div>

      {/* مؤشّرات تشغيلية مختصرة */}
      {!returnsMode && <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 mb-4">
        {[
          { label: t("Invoices", "عدد الفواتير"), value: String(invoices.length), icon: ShoppingCart, tone: "blue" },
          { label: t("Total invoices", "إجمالي الفواتير"), value: fmt(tTotal), icon: TrendingUp, tone: "emerald" },
          { label: t("Collected", "المحصّل"), value: fmt(tPaid), icon: Wallet, tone: "violet" },
          { label: t("Receivable from customers", "المستحق على العملاء"), value: fmt(tDue), icon: ArrowDownCircle, tone: "amber" },
          { label: t("Total returns", "إجمالي المرتجعات"), value: fmt(tReturns), icon: TrendingDown, tone: "red" },
        ].map((k, i) => {
          const KIcon = k.icon;
          const tones: any = { emerald: "text-emerald-400 bg-emerald-500/10", blue: "text-blue-400 bg-blue-500/10", violet: "text-violet-400 bg-violet-500/10", amber: "text-amber-400 bg-amber-500/10", red: "text-red-400 bg-red-500/10" };
          return (
            <div key={i} className={`${CARD} p-4 flex items-center justify-between`}>
              <div>
                <div className="text-[11px] text-slate-500 mb-1">{k.label}</div>
                <div className="text-xl font-black text-slate-100 font-mono [direction:ltr]">{k.value}</div>
              </div>
              <span className={`w-11 h-11 rounded-2xl flex items-center justify-center ${tones[k.tone]}`}><KIcon size={20} /></span>
            </div>
          );
        })}
      </div>}

      {/* التحليلات والرسوم البيانية في «تقارير المبيعات» — هذه الصفحة تشغيلية */}


      {!returnsMode && <div className={`${CARD} overflow-hidden`}>
        <SectionHead icon={ShoppingCart} title={isPosCh ? t("POS invoices", "فواتير نقاط البيع") : t("Sales invoices", "فواتير المبيعات")} extra={<span className="text-[11px] text-slate-500">{t("Total:", "الإجمالي:")} <span className="font-mono text-emerald-400 font-bold">{fmt(tTotal)}</span></span>} />
        <div className="overflow-x-auto">
          <table className="w-full border-collapse" style={{ minWidth: 980 }}>
            <thead><tr>{[t("No.", "رقم"), t("Date", "التاريخ"), t("Customer", "العميل"), t("Source", "المصدر"), t("Type", "النوع"), t("Total", "الإجمالي"), t("Paid", "مدفوع"), t("Outstanding", "متبقٍّ"), t("Status", "الحالة"), ...(multiBranch ? [t("Branch", "الفرع")] : []), ""].map((h, i) => <th key={i} className="text-[10px] px-2 py-2.5 bg-slate-950 text-slate-500 whitespace-nowrap border-b border-slate-700">{h}</th>)}</tr></thead>
            <tbody>
              {invoices.map((inv) => { const d = (Number(inv.total) || 0) - (Number(inv.paid_amount) || 0); return (
                <tr key={inv.id} className="hover:bg-white/[0.02]">
                  <td className="px-2 py-2 text-xs text-center font-mono text-slate-300 [direction:ltr] border-b border-slate-800">{inv.invoice_no}</td>
                  <td className="px-2 py-2 text-xs text-center font-mono text-slate-400 [direction:ltr] border-b border-slate-800">{inv.date}</td>
                  <td className="px-2 py-2 text-xs text-right text-slate-200 border-b border-slate-800">{invCustomer(inv)}</td>
                  <td className="px-2 py-2 text-center border-b border-slate-800"><span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${(inv as any).source === "pos" ? "bg-sky-500/15 text-sky-300" : "bg-slate-600/30 text-slate-300"}`}>{srcLabel(inv)}</span></td>
                  <td className="px-2 py-2 text-xs text-center border-b border-slate-800"><span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${inv.payment_type === "cash" ? "bg-emerald-500/15 text-emerald-300" : inv.payment_type === "credit" ? "bg-amber-500/15 text-amber-300" : "bg-blue-500/15 text-blue-300"}`}>{DB.PAYTYPE_LABEL[inv.payment_type]}</span></td>
                  <td className="px-2 py-2 text-xs text-center font-mono text-slate-100 [direction:ltr] border-b border-slate-800">{fmt(inv.total)}</td>
                  <td className="px-2 py-2 text-xs text-center font-mono text-emerald-400 [direction:ltr] border-b border-slate-800">{fmt(inv.paid_amount)}</td>
                  <td className={`px-2 py-2 text-xs text-center font-mono [direction:ltr] border-b border-slate-800 ${d > 0.009 ? "text-red-300 font-bold" : "text-slate-600"}`}>{fmt(d)}</td>
                  <td className="px-2 py-2 text-center border-b border-slate-800">{(() => { const st = invStatus(inv); return <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${st.cls}`}>{st.label}</span>; })()}</td>
                  {multiBranch && <td className="px-2 py-2 text-xs text-center text-slate-400 border-b border-slate-800">{inv.branch_id != null ? branchName(inv.branch_id) : "—"}</td>}
                  <td className="px-2 py-2 border-b border-slate-800"><div className="flex items-center gap-1 justify-center"><button onClick={() => printInv(inv)} title={t("Print", "طباعة")} className="w-7 h-7 rounded-lg bg-blue-500/10 text-blue-300 flex items-center justify-center hover:bg-blue-500/20"><Printer size={13} /></button><span title={t("Issued invoices are locked. Correct with a credit note (sales return).", "الفاتورة الصادرة مقفلة. صحّحها بإشعار دائن (مرتجع مبيعات).")} className="w-7 h-7 rounded-lg bg-slate-500/10 text-slate-400 flex items-center justify-center" aria-label={t("Locked", "مقفلة")} data-testid="inv-locked"><Lock size={13} /></span></div></td>
                </tr>
              ); })}
              {invoices.length === 0 && <tr><td colSpan={multiBranch ? 11 : 10} className="p-8 text-center text-slate-500 text-sm">{loading ? t("Working…", "جارٍ…") : t("No invoices in the period. Press “New invoice”.", "لا فواتير في الفترة. اضغط «فاتورة جديدة».")}</td></tr>}
            </tbody>
            {invoices.length > 0 && (
              <tfoot><tr className="bg-slate-950 font-bold">
                <td colSpan={5} className="px-2 py-2.5 text-xs text-right text-slate-200 border-t border-slate-600">{t("Total", "الإجمالي")}</td>
                <td className="px-2 py-2.5 text-center font-mono text-xs text-slate-100 [direction:ltr] border-t border-slate-600">{fmt(tTotal)}</td>
                <td className="px-2 py-2.5 text-center font-mono text-xs text-emerald-400 [direction:ltr] border-t border-slate-600">{fmt(tPaid)}</td>
                <td className="px-2 py-2.5 text-center font-mono text-xs text-red-300 [direction:ltr] border-t border-slate-600">{fmt(tDue)}</td>
                <td className="border-t border-slate-600" colSpan={multiBranch ? 3 : 2} />
              </tr></tfoot>
            )}
          </table>
        </div>
      </div>}

      <SalesReturnsPanel channel={channel} returnsMode={returnsMode || isPosCh} org={org} invoices={invoices} parties={parties} postable={postable} treasuryAccounts={treasuryAccounts} branchName={branchName} shop={shop} reloadInvoices={reload} open={showReturnForm} setOpen={setShowReturnForm} />

    </div>
  );
}

// يطابق حساب مردودات المبيعات المخصص فقط (ولا يستخدم حساب المبيعات الأصلي بدلًا منه).
function normalizeAccountLabel(value: string) {
  return String(value || "").toLowerCase().replace(/[\u064B-\u065F\u0670ـ]/g, "").replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/[\s_\-–—]/g, "");
}
function isDedicatedSalesReturnsAccount(account: GLAccount) {
  if (account.type !== "revenue" || account.is_group || account.is_active === false) return false;
  const name = normalizeAccountLabel(account.name);
  const aliases = ["مردوداتالمبيعات", "مرتجعاتالمبيعات", "مردودالمبيعات", "مرتجعالمبيعات", "مردوداتمبيعات", "مرتجعاتمبيعات", "مردوداتالبيع", "مرتجعاتالبيع", "salesreturns", "salesreturn", "returnsales"];
  return aliases.some((alias) => name === alias || name.includes(alias));
}

// ══════════════ مرتجعات المبيعات — مستند مستقل SR ══════════════
/** مرتجع مبيعات من شاشة نقطة البيع: يعيد استخدام نفس نموذج مرتجعات المبيعات (نفس القيود والمخزون والتكلفة) داخل نافذة. */
export function PosReturnsDialog({ org, branchId, accounts, parties, branchName, shop, onClose, onDone }: { org: any; branchId: number; accounts: GLAccount[]; parties: DB.GLParty[]; branchName: string; shop: any; onClose: () => void; onDone?: () => void }) {
  const { lang: dl } = useLang(); const den = dl === "en";
  const [invoices, setInvoices] = useState<DB.GLSalesInvoice[]>([]); const [treasuries, setTreasuries] = useState<DB.GLTreasury[]>([]); const [loading, setLoading] = useState(true);
  const postable = useMemo(() => accounts.filter((a) => !a.is_group).sort((a, b) => a.code.localeCompare(b.code)), [accounts]);
  const load = useCallback(async () => {
    setLoading(true);
    const from = new Date(Date.now() - 180 * 864e5).toISOString().slice(0, 10);
    const ck = returnsInvoicesKey("sales", org.id, branchId);
    if (!navigator.onLine) {   // بلا إنترنت: آخر نسخة محفوظة من فواتير نقطة البيع والخزائن
      const c = await loadCache<{ inv: DB.GLSalesInvoice[]; tr: DB.GLTreasury[] }>(ck);
      if (c) { setInvoices(c.data.inv); setTreasuries(c.data.tr); }
      setLoading(false); return;
    }
    const [inv, tr] = await Promise.all([DB.fetchSalesInvoices(org.id, from, today(), branchId), DB.fetchTreasuries(org.id)]);
    const posInv = inv.filter((x) => x.source === "pos");
    if (inv.length || tr.length) { setInvoices(posInv); setTreasuries(tr); void saveCache(ck, { inv: posInv, tr }); }
    else { const c = await loadCache<{ inv: DB.GLSalesInvoice[]; tr: DB.GLTreasury[] }>(ck); if (c) { setInvoices(c.data.inv); setTreasuries(c.data.tr); } }
    setLoading(false);
  }, [org.id, branchId]);
  useEffect(() => { void load(); }, [load]);
  const treasuryAccounts = (() => { const ids = new Set(cashBankOptions(postable, treasuries.filter((x) => x.branch_id == null || x.branch_id === branchId), "all", { branchOnly: branchId != null }).map((o) => o.id)); return postable.filter((a: GLAccount) => ids.has(a.id)); })();
  // نموذج المرتجع نفسه نافذة كاملة الشاشة بزر «إلغاء» خاص به؛ نعرض فقط حالة التحميل قبله
  if (loading) return <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/70" role="dialog" data-testid="pos-returns-dialog" dir={den ? "ltr" : "rtl"}><div className={`${CARD} px-8 py-6 text-sm text-slate-200`}>{den ? "Loading invoices…" : "جارٍ تحميل الفواتير…"}</div></div>;
  return <div data-testid="pos-returns-dialog"><SalesReturnsPanel org={org} invoices={invoices} parties={parties} postable={postable} treasuryAccounts={treasuryAccounts} branchName={branchName} shop={shop} channel="pos"
    reloadInvoices={async () => { await load(); onDone?.(); }} open={true} setOpen={(v: boolean) => { if (!v) onClose(); }} /></div>;
}

function SalesReturnsPanel({ org, invoices, parties, postable, treasuryAccounts, branchName, reloadInvoices, open, setOpen, returnsMode = false, shop, channel = "sales" }: any) {
  const { lang: rl } = useLang(); const ren = rl === "en";
  const [rows, setRows] = useState<DB.GLSalesReturn[]>([]);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<{ no: string; html: string } | null>(null);
  const previewRef = useRef<HTMLIFrameElement>(null);
  const openReturnDoc = async (r: DB.GLSalesReturn) => {
    const info = await fetchPrintOrg(org.id, r.branch_id ?? null);
    const zq = await ensureZatcaQr(r.branch_id, r.id, "gl_sales_returns");
    setPreview({ no: salesReturnLabel(r), html: buildSalesReturnHTML(r, info, ren ? ACTIVE.code : ACTIVE.symbol, ren ? "en" : "ar", zq.state === "ok" ? { qr: zq.qr } : zq.state === "failed" ? { failed: true } : undefined) });
  };
  const [invoiceId, setInvoiceId] = useState("");
  const [returnDate, setReturnDate] = useState(today());
  const [reason, setReason] = useState("");
  const [refundMode, setRefundMode] = useState<"cash" | "credit">("cash");
  const [refundAccount, setRefundAccount] = useState<number | "">("");
  const [qtys, setQtys] = useState<Record<number, string>>({});
  const [saving, setSaving] = useState(false);
  const retKey = useRef<string>(newOpId());
  const selected = invoices.find((x: DB.GLSalesInvoice) => String(x.id) === invoiceId) as DB.GLSalesInvoice | undefined;
  // مردودات الفرع: حساب مخصص للفرع إن وُجد، وإلا المشترك؛ لا تُعرض ولا تُختار حسابات فروع أخرى.
  const returnAccountMatches = useMemo(() => { const base = postable.filter((a: GLAccount) => isDedicatedSalesReturnsAccount(a)); const ids = new Set(salesReturnsCandidates(base, selected?.branch_id ?? null).map((a: GLAccount) => a.id)); return base.filter((a: GLAccount) => ids.has(a.id)); }, [postable, selected]);
  const autoReturnAccount: GLAccount | null = returnAccountMatches.length === 1 ? returnAccountMatches[0] : null;
  const [sourceTaxAccount, setSourceTaxAccount] = useState<GLAccount | null>(null);
  const [taxAccountStatus, setTaxAccountStatus] = useState<"idle" | "loading" | "ready" | "none" | "missing" | "ambiguous">("idle");
  const reload = useCallback(async () => {
    setBusy(true);
    const rk = cacheKey("ret-rows", "sales", org.id);
    if (!navigator.onLine) { const c = await loadCache<DB.GLSalesReturn[]>(rk); setRows(c?.data ?? []); setBusy(false); return; }
    const r = await DB.fetchSalesReturns(org.id);
    if (r.length) void saveCache(rk, r);
    setRows(r); setBusy(false);
  }, [org.id]);
  // مرتجعات محفوظة في الطابور ولم تُرفع بعد: تُخصم من الكمية المتاحة للإرجاع
  const [pendingQ, setPendingQ] = useState<Record<number, number>>({});
  useEffect(() => { reload(); }, [reload]);
  useEffect(() => {
    if (open) {
      setInvoiceId("");
      setReturnDate(today());
      setReason("");
      setQtys({});
      setRefundAccount("");
      setRefundMode("cash");
    }
  }, [open]);
  useEffect(() => {
    let alive = true;
    setSourceTaxAccount(null);
    if (!selected || Number(selected.tax_amount || 0) <= 0.009) {
      setTaxAccountStatus("none");
      return () => { alive = false; };
    }
    if (!selected.entry_id) {
      setTaxAccountStatus("missing");
      return () => { alive = false; };
    }
    setTaxAccountStatus("loading");
    DB.fetchJournalLines(Number(selected.entry_id)).then((lines: GLLine[]) => {
      if (!alive) return;
      const tax = Number(selected.tax_amount) || 0;
      const candidates = lines
        .filter((line) => Number(line.credit || 0) > 0.001 && Math.abs(Number(line.credit) - tax) < 0.02)
        .map((line) => postable.find((account: GLAccount) => account.id === Number(line.account_id) && account.type === "liability" && account.is_active !== false))
        .filter(Boolean) as GLAccount[];
      const unique = [...new Map(candidates.map((account) => [account.id, account])).values()];
      if (unique.length === 1) {
        setSourceTaxAccount(unique[0]);
        setTaxAccountStatus("ready");
      } else {
        setTaxAccountStatus(unique.length > 1 ? "ambiguous" : "missing");
      }
    }).catch(() => { if (alive) setTaxAccountStatus("missing"); });
    return () => { alive = false; };
  }, [selected?.id, selected?.entry_id, selected?.tax_amount, postable]);
  useEffect(() => { let a = true; if (!selected?.id) { setPendingQ({}); return; } void pendingReturnedQty("sales", selected.id).then((m) => { if (a) setPendingQ(m); }); return () => { a = false; }; }, [selected?.id, open, rows]);
  const usedByIndex = useMemo(() => {
    const out: Record<number, number> = {};
    rows.filter((r) => r.original_invoice_id === selected?.id && r.status === "posted").forEach((r) => (r.items || []).forEach((it) => { out[it.original_item_index] = (out[it.original_item_index] || 0) + Number(it.qty || 0); }));
    for (const [k, v] of Object.entries(pendingQ)) out[Number(k)] = (out[Number(k)] || 0) + v;
    return out;
  }, [rows, selected?.id, pendingQ]);
  const returnItems = (selected?.items || []).map((it, i) => ({ ...it, index: i, remaining: Math.max(0, Number(it.qty || 0) - (usedByIndex[i] || 0)), qty: Number(qtys[i] || 0) })).filter((it) => it.remaining > 0);
  const picked = returnItems.filter((it) => it.qty > 0).map((it) => ({ original_item_index: it.index, description: it.description, qty: it.qty, unit_price: Number(it.unit_price), line_total: Math.round(it.qty * Number(it.unit_price) * 100) / 100 }));
  const totals = selected ? DB.invoiceTotals(picked, Number(selected.tax_rate) || 0, !!selected.tax_inclusive) : { subtotal: 0, tax: 0, total: 0 };
  const party = selected?.party_id == null ? null : parties.find((p: DB.GLParty) => p.id === selected.party_id);
  const customerAccount = party?.account_id || null;
  const cashOptions = treasuryAccounts.filter((a: GLAccount) => a.is_active !== false);
  const save = async () => {
    if (!selected) { notify("اختر فاتورة المبيعات الأصلية."); return; }
    if (!picked.length) { notify("أدخل كمية مرتجعة واحدة على الأقل."); return; }
    if (!reason.trim()) { notify("اكتب سبب الإرجاع — مطلوب في الإشعار الدائن (متطلب هيئة الزكاة)."); return; }
    if (picked.some((it) => it.qty > Number(selected.items[it.original_item_index]?.qty || 0) - (usedByIndex[it.original_item_index] || 0) + 0.000001)) { notify("الكمية تتجاوز المتاح للإرجاع."); return; }
    if (!autoReturnAccount) {
      notify(returnAccountMatches.length > 1
        ? "يوجد أكثر من حساب مطابق لمردودات المبيعات. احتفظ بحساب واحد مخصص باسم واضح «مردودات المبيعات»."
        : "لم يتم العثور على حساب «مردودات المبيعات». أضف الحساب ضمن مجموعة الإيرادات ثم أعد فتح المرتجع.");
      return;
    }
    // حساب الضريبة: من قيد الفاتورة إن أمكن، وإلا يحدده الخادم من إعدادات المنشأة (قيد وردية نقطة البيع مجمّع)
    if (totals.tax > 0 && taxAccountStatus === "loading") return;
    if (refundMode === "cash" && refundAccount === "") { notify("اختر خزنة/بنك رد المبلغ."); return; }
    if (refundMode === "credit" && !customerAccount) { notify("الفاتورة لا تحتوي على حساب عميل؛ اختر ردًا نقديًا أو اربط العميل بحساب ذمم."); return; }
    const rpcPayload: ReturnRpcPayload = {
      idempotency_key: retKey.current, original_invoice_id: selected.id, date: returnDate, refund_mode: refundMode,
      refund_account_id: refundMode === "cash" ? Number(refundAccount) : null, notes: reason.trim() || null,
      items: picked.map((it) => ({ original_item_index: it.original_item_index, qty: it.qty })),
      return_account_id: Number(autoReturnAccount.id), tax_account_id: taxAccountStatus === "ready" && sourceTaxAccount ? Number(sourceTaxAccount.id) : null,
    };
    const lines: GLLine[] = [
      { account_id: Number(autoReturnAccount.id), debit: totals.subtotal, credit: 0, branch_id: selected.branch_id },
      ...(totals.tax > 0 ? [{ account_id: Number(sourceTaxAccount!.id), debit: totals.tax, credit: 0, branch_id: selected.branch_id } as GLLine] : []),
      refundMode === "cash"
        ? { account_id: Number(refundAccount), debit: 0, credit: totals.total, branch_id: selected.branch_id }
        : { account_id: Number(customerAccount), debit: 0, credit: totals.total, branch_id: selected.branch_id, party_id: selected.party_id },
    ];
    setSaving(true);
    const legacySave = () => DB.createSalesReturn(org.id, { original_invoice: selected, date: returnDate, items: picked, subtotal: totals.subtotal, tax_amount: totals.tax, total: totals.total, notes: reason.trim() || null, refund_mode: refundMode, refund_account_id: refundMode === "cash" ? Number(refundAccount) : null, entry_lines: lines });
    let result: { ok: boolean; error?: string; returnLabel?: string; warning?: string; queued?: boolean };
    const queueIt = async () => { try { await queueReturn("sales", org.id, rpcPayload, totals.total); return { ok: true, queued: true } as const; } catch (e) { return { ok: false, error: e instanceof Error ? e.message : String(e) } as const; } };
    if (!navigator.onLine) result = await queueIt();
    else {
      const r = await postReturnRpc("sales", org.id, rpcPayload);
      if (r.ok) result = { ok: true, returnLabel: `SR-${r.returnYear ?? ""}-${String(r.returnNo ?? 0).padStart(4, "0")}`, warning: r.warning };
      else if (r.missing) {
        result = totals.tax > 0 && taxAccountStatus !== "ready" ? { ok: false, error: "تعذّر تحديد حساب ضريبة المخرجات من قيد الفاتورة الأصلية." } : await legacySave();
      }
      else if (isNetworkError(r.error)) result = await queueIt();
      else result = { ok: false, error: r.error };
    }
    setSaving(false);
    if (!result.ok) { notify("تعذّر إنشاء المرتجع: " + (result.error || "")); return; }
    retKey.current = newOpId();
    if (result.queued) { notify("حُفظ المرتجع بدون إنترنت — سيُرحَّل تلقائيًا عند عودة الاتصال."); setOpen(false); await reload(); return; }
    notify(`تم إنشاء مرتجع ${result.returnLabel} وربطه بالفاتورة ${selected.invoice_no}.` + (result.warning ? `\n\nتنبيه: لم يُعَد المخزون/التكلفة: ${result.warning}` : ""));
    setOpen(false); await reload(); await reloadInvoices?.();
  };
  const [rq, setRq] = useState("");
  const normQ = (v: unknown) => String(v ?? "").toLowerCase().replace(/[\u064B-\u0652\u0640]/g, "").replace(/[أإآ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).trim();
  const posIds = usePosInvoiceIds(org.id, rows);
  const chanRows = useMemo(() => rows.filter((r) => (posIds.has(Number(r.original_invoice_id)) === (channel === "pos"))), [rows, posIds, channel]);
  const shownRows = useMemo(() => {
    const toks = normQ(rq).split(/\s+/).filter(Boolean); if (!toks.length) return chanRows;
    return chanRows.filter((r) => { const hay = normQ([`SR-${r.return_year}-${String(r.return_no).padStart(4, "0")}`, r.return_no, r.date, `${r.original_invoice_no}/${r.original_invoice_year}`, r.customer_name, r.refund_mode === "cash" ? "رد نقدي cash refund" : "اشعار دائن credit note", r.total, r.entry_id].join(" ")); return toks.every((t) => hay.includes(t)); });
  }, [chanRows, rq]);
  const retNo = (r: DB.GLSalesReturn) => `SR-${r.return_year}-${String(r.return_no).padStart(4, "0")}`;
  const retHeads = ren ? ["Return no.", "Date", "Original invoice", "Customer", "Settlement", "Total", "Entry"] : ["رقم المرتجع", "التاريخ", "الفاتورة الأصلية", "العميل", "طريقة التسوية", "الإجمالي", "القيد"];
  const retRows = () => shownRows.map((r) => [retNo(r), r.date, `${r.original_invoice_no}/${r.original_invoice_year}`, r.customer_name || "—", r.refund_mode === "cash" ? (ren ? "Cash refund" : "رد نقدي") : (ren ? "Credit note" : "إشعار دائن"), Number(r.total) || 0, r.entry_id ? String(r.entry_id) : "—"]);
  const retTotal = () => shownRows.reduce((a, r) => a + (Number(r.total) || 0), 0);
  const exportReturns = () => {
    const ws = XLSX.utils.aoa_to_sheet([[ren ? "Sales returns" : "مرتجعات المبيعات", org.name], [], retHeads, ...retRows(), [], [ren ? "Total" : "الإجمالي", "", "", "", "", retTotal(), ""]]);
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "Returns"); XLSX.writeFile(wb, `sales_returns_${today()}.xlsx`);
  };
  const printReturns = () => {
    const ok = openPrint(buildReportHTML({ title: ren ? "Sales returns" : "مرتجعات المبيعات", subtitle: branchName ? String(branchName) : undefined, orgName: shop?.shop_name || org.name, taxNumber: shop?.tax_number, logoUrl: shop?.logo_url, address: shop?.address, dir: ren ? "ltr" : "rtl", lang: ren ? "en" : "ar",
      cols: retHeads.map((h, i) => ({ label: h, mono: i === 0 || i === 1, align: i === 5 ? "end" as const : "start" as const })),
      rows: retRows().map((r) => r.map((v, i) => (i === 5 ? fmt(Number(v)) : v as any))), totals: [ren ? "Total" : "الإجمالي", "", "", "", "", fmt(retTotal()), ""] }));
    if (!ok) notify(ren ? "Allow pop-ups to print." : "اسمح بالنوافذ المنبثقة للطباعة.");
  };
  return <>
    {!open && <div className={`${CARD} overflow-hidden ${returnsMode ? "" : "mt-4"}`} data-testid="returns-list">
      <SectionHead icon={ArrowDownCircle} title={channel === "pos" ? (ren ? "POS returns" : "مرتجعات نقاط البيع") : (ren ? "Sales returns" : "مرتجعات المبيعات")} extra={<div className="flex items-center gap-2"><div className="flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2"><Search size={13} className="shrink-0 text-slate-400" /><input value={rq} onChange={(e) => setRq(e.target.value)} data-testid="returns-search" placeholder={ren ? "Search no., customer, invoice, amount…" : "بحث: رقم، عميل، فاتورة، مبلغ…"} className="w-44 bg-transparent text-xs text-slate-200 outline-none placeholder:text-slate-500 md:w-60" /></div><button onClick={exportReturns} disabled={!shownRows.length} data-testid="returns-excel" className={BTN_GHOST_EM}><Download size={14} /> Excel</button><button onClick={printReturns} disabled={!shownRows.length} data-testid="returns-print" className={BTN_GHOST_EM}><Printer size={14} /> {ren ? "Print" : "طباعة"}</button></div>} />
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="bg-slate-950 text-slate-300 font-bold"><tr>{retHeads.map(h=><th key={h} className="p-3">{h}</th>)}</tr></thead>
          <tbody>{shownRows.map(r=><tr key={r.id} className="border-t border-slate-800 hover:bg-slate-800/40">
            <td className="p-3 text-center"><button type="button" onClick={() => void openReturnDoc(r)} data-testid="return-open" title={ren ? "Open the return document (ready to print)" : "فتح مستند المرتجع جاهزًا للطباعة"} className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 font-mono font-bold text-emerald-400 underline-offset-2 hover:bg-emerald-500/10 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400">{retNo(r)}<Printer size={12} aria-hidden /></button></td>
            <td className="p-3 text-center text-slate-200">{r.date}</td><td className="p-3 text-center text-slate-200">{r.original_invoice_no}/{r.original_invoice_year}</td>
            <td className="p-3 text-slate-200">{r.customer_name||"—"}</td><td className="p-3 text-center text-slate-200">{r.refund_mode==="cash"?(ren?"Cash refund":"رد نقدي"):(ren?"Credit note":"إشعار دائن")}</td>
            <td className="p-3 text-center font-mono font-bold text-emerald-400">{fmt(r.total)}</td><td className="p-3 text-center text-slate-300">{r.entry_id||"—"}</td>
          </tr>)}{!shownRows.length&&<tr><td colSpan={7} className="p-8 text-center text-slate-400">{busy?(ren?"Loading…":"جارٍ التحميل…"):rows.length?(ren?"No matching returns.":"لا توجد نتائج مطابقة."):(ren?"No returns recorded.":"لا توجد مرتجعات مسجلة.")}</td></tr>}</tbody>
        </table>
      </div>
    </div>}

    {preview && <div className="fixed inset-0 z-[110] flex flex-col bg-black/70 p-3 md:p-6" dir={ren ? "ltr" : "rtl"} onKeyDown={(e) => { if (e.key === "Escape") setPreview(null); }}>
      <div className="mx-auto flex h-full w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl">
        <div className="flex items-center justify-between gap-3 border-b border-slate-700 bg-slate-950 px-4 py-3">
          <div className="text-sm font-extrabold text-white">{ren ? "Credit note" : "إشعار دائن"} <span className="font-mono text-emerald-400" dir="ltr">{preview.no}</span></div>
          <div className="flex items-center gap-2">
            <button type="button" data-testid="return-print" autoFocus onClick={() => { try { previewRef.current?.contentWindow?.focus(); previewRef.current?.contentWindow?.print(); } catch { /* ignore */ } }} className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-sm font-bold text-white hover:bg-blue-500"><Printer size={15} />{ren ? "Print / Save PDF" : "طباعة / حفظ PDF"}</button>
            <button type="button" onClick={() => setPreview(null)} className="rounded-xl border border-slate-600 bg-slate-800 px-4 py-2 text-sm font-bold text-slate-200 hover:bg-slate-700">{ren ? "Close" : "إغلاق"}</button>
          </div>
        </div>
        <iframe ref={previewRef} title={preview.no} srcDoc={preview.html} className="w-full flex-1 bg-white" />
      </div>
    </div>}

    {open && <div className="fixed inset-0 z-[100] min-h-screen overflow-y-auto bg-slate-950 text-slate-100" dir="rtl"><div className="min-h-screen w-full bg-slate-900">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-700 bg-slate-950 px-5 py-5">
          <div className="flex items-center gap-3">
            <div className="rounded-xl bg-blue-500/15 p-2.5 text-blue-300"><ArrowDownCircle size={21}/></div>
            <div><div className="text-xs text-sky-300 mb-1">الحسابات　›　المبيعات　›　مرتجع مبيعات</div><h2 className="text-2xl font-extrabold text-white">إنشاء مرتجع مبيعات</h2><p className="mt-1 text-sm text-slate-400">تسجيل مرتجع جزئي أو كلي على فاتورة مبيعات</p></div>
          </div>
          <button onClick={()=>setOpen(false)} className="inline-flex items-center gap-2 rounded-xl border border-slate-600 bg-slate-800 px-4 py-3 text-sm font-bold text-slate-200 hover:bg-slate-700">{returnsMode ? "العودة إلى المرتجعات" : "العودة إلى المبيعات"} <ArrowDownCircle size={16}/></button>
        </div>

        <div className="p-5 md:p-7 space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5 rounded-xl border border-slate-700 bg-slate-950/60 p-5">
            <div className="md:col-span-1"><label className={LABEL}>الفاتورة الأصلية</label>
              <div className="mt-1"><SearchSelect<string> value={invoiceId} onChange={(v) => { setInvoiceId(String(v)); setQtys({}); }} className={`${SELECT} flex items-center justify-between gap-2 text-start`} emptyLabel="— اختر فاتورة —" testId="ret-invoice" options={invoices.map((x: DB.GLSalesInvoice) => ({ value: String(x.id), label: `INV-${x.invoice_year}-${String(x.invoice_no).padStart(4,"0")} · ${x.customer_name || parties.find((p: DB.GLParty) => p.id===x.party_id)?.name || "عميل نقدي"}`, hint: fmt(x.total) }))} /></div>
            </div>
            <div><label className={LABEL}>تاريخ المرتجع</label><DatePicker value={returnDate} onChange={(e)=>setReturnDate(e.target.value)} className={`${DATE} mt-1`}/></div>
            <div><label className={LABEL}>سبب الإرجاع <span className="text-red-400">*</span></label><input value={reason} onChange={(e)=>setReason(e.target.value)} placeholder="اكتب سبب المرتجع (مطلوب)" list="return-reasons" aria-required="true" className={`${INPUT} mt-1`} data-testid="return-reason"/><datalist id="return-reasons"><option value="بضاعة تالفة"/><option value="خطأ في الصنف"/><option value="لا تطابق المواصفات / موديل غير مناسب"/><option value="رغبة العميل بالإلغاء"/><option value="خطأ في الفاتورة"/></datalist></div>
          </div>

          {selected ? <>
            <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
              <div className="rounded-xl border border-slate-700 bg-slate-950/70 p-3"><div className="text-xs text-slate-400">رقم الفاتورة</div><div className="mt-1 font-bold text-white">{selected.invoice_no}/{selected.invoice_year}</div></div>
              <div className="rounded-xl border border-slate-700 bg-slate-950/70 p-3"><div className="text-xs text-slate-400">العميل</div><div className="mt-1 font-bold text-white">{selected.customer_name || party?.name || "عميل نقدي"}</div></div>
              <div className="rounded-xl border border-slate-700 bg-slate-950/70 p-3"><div className="text-xs text-slate-400">إجمالي الفاتورة</div><div className="mt-1 font-bold text-white">{fmt(selected.total)}</div></div>
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3"><div className="text-xs text-emerald-300">إجمالي المرتجع الحالي</div><div className="mt-1 font-bold text-emerald-300">{fmt(totals.total)}</div></div>
            </div>

            <section className="overflow-hidden rounded-xl border border-slate-700">
              <div className="flex items-center justify-between bg-slate-800/80 px-4 py-3"><h3 className="font-bold text-white">أصناف الفاتورة</h3><span className="text-xs text-slate-400">أدخل الكمية في الخانة الزرقاء</span></div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[850px] text-sm">
                  <thead className="bg-slate-950 text-slate-300"><tr>{["الصنف","الكمية المباعة","مرتجع سابق","المتاح للإرجاع","كمية الإرجاع","سعر الوحدة","قيمة المرتجع"].map(h=><th key={h} className="px-3 py-3 text-center font-semibold">{h}</th>)}</tr></thead>
                  <tbody>{(selected.items || []).map((it: DB.SalesItem,i:number)=>{
                    const sold=Number(it.qty)||0, already=usedByIndex[i]||0, remaining=Math.max(0,sold-already), entered=Number(qtys[i])||0;
                    return <tr key={i} className="border-t border-slate-700 hover:bg-slate-800/40">
                      <td className="px-3 py-3 font-medium text-white">{it.description}</td>
                      <td className="px-3 py-3 text-center text-slate-200">{fmt(sold)}</td>
                      <td className="px-3 py-3 text-center"><span className="inline-flex rounded-lg bg-amber-500/15 px-3 py-1 font-bold text-amber-300">{fmt(already)}</span></td>
                      <td className="px-3 py-3 text-center"><span className="inline-flex rounded-lg bg-emerald-500/15 px-3 py-1 font-bold text-emerald-300">{fmt(remaining)}</span></td>
                      <td className="px-3 py-3 text-center"><input aria-label={`كمية إرجاع ${it.description}`} type="number" min="0" max={remaining} step="0.01" disabled={!remaining} value={qtys[i]||""} onChange={(e)=>setQtys(p=>({...p,[i]:e.target.value}))} className="w-28 rounded-lg border-2 border-sky-400 bg-sky-950 px-3 py-2 text-center text-base font-extrabold text-white shadow-inner outline-none placeholder:text-sky-300 focus:border-sky-300 focus:ring-2 focus:ring-sky-400/30 disabled:opacity-40"/></td>
                      <td className="px-3 py-3 text-center text-slate-200">{fmt(it.unit_price)}</td>
                      <td className="px-3 py-3 text-center font-bold text-emerald-300">{fmt(entered*Number(it.unit_price))}</td>
                    </tr>;
                  })}</tbody>
                </table>
              </div>
            </section>

            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 rounded-xl border border-slate-700 bg-slate-950/50 p-5">
              <div className="rounded-xl border border-slate-700 bg-slate-900/70 p-3">
                <label className={LABEL}>حساب مردودات المبيعات — ربط تلقائي</label>
                {autoReturnAccount ? <div className="mt-2 flex items-center gap-2 text-sm font-bold text-emerald-300"><Check size={16}/><span>{autoReturnAccount.code} — {autoReturnAccount.name}</span></div> : <div className="mt-2 text-xs font-bold text-amber-300">{returnAccountMatches.length > 1 ? "توجد حسابات متعددة مطابقة؛ يلزم ترك حساب مخصص واحد." : "لم يُضف الحساب بعد. أضف «مردودات المبيعات» ضمن الإيرادات وسيتم ربطه تلقائيًا."}</div>}
              </div>
              <div className="rounded-xl border border-slate-700 bg-slate-900/70 p-3">
                <label className={LABEL}>ضريبة المخرجات — من قيد الفاتورة الأصلية</label>
                {Number(selected.tax_amount || 0) <= 0.009 ? <div className="mt-2 text-sm font-bold text-slate-400">لا توجد ضريبة على الفاتورة</div> : taxAccountStatus === "loading" ? <div className="mt-2 text-xs text-sky-300">جارٍ تحديد حساب الضريبة من القيد الأصلي…</div> : sourceTaxAccount ? <div className="mt-2 flex items-center gap-2 text-sm font-bold text-emerald-300"><Check size={16}/><span>{sourceTaxAccount.code} — {sourceTaxAccount.name}</span></div> : <div className="mt-2 text-xs font-bold text-amber-300">{taxAccountStatus === "ambiguous" ? "تعذر التحديد: أكثر من حساب ضريبة مطابق في قيد الفاتورة." : "لم يتم العثور على حساب ضريبة التزام في قيد الفاتورة الأصلية."}</div>}
              </div>
              <div><label className={LABEL}>طريقة التسوية</label><select value={refundMode} onChange={e=>setRefundMode(e.target.value as "cash"|"credit")} className={SELECT}><option value="cash">رد نقدي من الخزنة</option><option value="credit">إشعار دائن على حساب العميل</option></select></div>
              {refundMode==="cash" && <div><label className={LABEL}>خزنة/بنك رد المبلغ</label><AccountPicker value={refundAccount} onChange={setRefundAccount} options={cashOptions} placeholder="اختر الخزنة" size="md"/></div>}
            </div>
          </> : <div className="rounded-xl border border-dashed border-slate-600 bg-slate-950/40 p-12 text-center"><div className="text-slate-300 font-semibold">اختر الفاتورة الأصلية للبدء</div><p className="mt-2 text-xs text-slate-500">ستظهر هنا أصناف الفاتورة والكميات المتاحة للإرجاع</p></div>}
        </div>

        <div className="border-t border-slate-700 bg-slate-950 px-5 py-5">
          <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
            <div className="grid grid-cols-3 gap-3 text-center lg:min-w-[420px]">
              <div><div className="text-xs text-slate-400">الصافي</div><div className="mt-1 font-bold text-white">{fmt(totals.subtotal)}</div></div>
              <div><div className="text-xs text-slate-400">الضريبة</div><div className="mt-1 font-bold text-amber-300">{fmt(totals.tax)}</div></div>
              <div><div className="text-xs text-slate-400">إجمالي المرتجع</div><div className="mt-1 text-lg font-extrabold text-emerald-300">{fmt(totals.total)}</div></div>
            </div>
            <div className="flex flex-wrap gap-3"><button onClick={()=>setOpen(false)} className={BTN_SOFT}>إلغاء والعودة</button><button disabled={saving || !selected || !autoReturnAccount || (totals.tax > 0 && taxAccountStatus !== "ready")} onClick={save} className={BTN_SUCCESS}><Save size={14}/>{saving?"جارٍ الحفظ…":"حفظ وترحيل المرتجع"}</button></div>
          </div>
        </div>
      </div>
    </div>}
  </>;
}
