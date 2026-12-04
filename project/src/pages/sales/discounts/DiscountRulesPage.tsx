// =============================================================
// src/pages/sales/discounts/DiscountRulesPage.tsx — إدارة قواعد الخصم التلقائية (كمية / حزمة / فاتورة).
// الكاشير يقترح الخصم ويطبّقه كخصم فاتورة عادي. عربي/إنجليزي، بحث ذكي، وضوح في الوضعين.
// =============================================================
import { useCallback, useEffect, useMemo, useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import DatePicker from "../../../components/ui/DatePicker";
import SearchSelect from "../../../components/ui/SearchSelect";
import { confirmAsync } from "../../../components/ConfirmDialog";
import { notify } from "../../../components/Toaster";
import { useAuth } from "../../../context/AuthContext";
import { useLang } from "../../../context/LanguageContext";
import * as DB from "../../lib/accountingDb";
import { smartMatch } from "../../lib/smartSearch";
import * as API from "./discountApi";
import type { ItemOpt } from "./discountApi";
import { RULE_ERR_TXT, validateRule, type Rule, type RuleKind } from "./discountEngine";

const CARD = "rounded-2xl border border-slate-800 bg-slate-900/60";
const INPUT = "w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100";
const BTN = "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold bg-slate-800 text-slate-100 hover:bg-slate-700 disabled:opacity-40";
const BTN_BLUE = "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold bg-blue-600 text-white hover:bg-blue-500 disabled:opacity-40";
type Form = { id: number | null; name: string; kind: RuleKind; branch: number | null; codes: string[]; minQty: string; minTotal: string; pct: string; amount: string; startsOn: string; endsOn: string; active: boolean };
const EMPTY: Form = { id: null, name: "", kind: "item_qty", branch: null, codes: [], minQty: "1", minTotal: "0", pct: "", amount: "0", startsOn: "", endsOn: "", active: true };

export default function DiscountRulesPage() {
  const { t, lang } = useLang(); const l2 = lang === "en" ? "en" : "ar";
  const auth = useAuth() as unknown as { ownedShopId: number | null; branches?: { id: number; name: string }[] };
  const branches = useMemo(() => auth.branches ?? [], [auth.branches]);
  const bName = useMemo(() => new Map(branches.map((b) => [b.id, b.name])), [branches]);
  const [org, setOrg] = useState<{ id: number; name: string } | null>(null);
  const [rows, setRows] = useState<Rule[]>([]); const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const [items, setItems] = useState<ItemOpt[]>([]);
  const [q, setQ] = useState(""); const [form, setForm] = useState<Form | null>(null); const [formErr, setFormErr] = useState<string | null>(null);
  useEffect(() => { setFormErr(null); }, [lang]);
  const kindLabel: Record<RuleKind, string> = { item_qty: t("Item quantity", "كمية صنف"), bundle: t("Bundle", "حزمة"), invoice_pct: t("Invoice total", "إجمالي الفاتورة") };

  useEffect(() => { let alive = true; (async () => { const o = await DB.getOrgForBranch(auth.ownedShopId ?? branches[0]?.id ?? null); if (alive && o) setOrg(o); })(); return () => { alive = false; }; }, [auth.ownedShopId, branches]);
  useEffect(() => { let alive = true; if (branches.length) void API.fetchItemOptions(branches.map((b) => b.id)).then((r) => { if (alive) setItems(r); }); return () => { alive = false; }; }, [branches]);
  const itemOpts = useMemo(() => items.map((i) => ({ value: i.code, label: `${i.code} — ${i.name}` })), [items]);
  const nameOf = useMemo(() => new Map(items.map((i) => [i.code.toLowerCase(), i.name])), [items]);
  const load = useCallback(async () => { if (!org) return; setBusy(true); const r = await API.fetchRules(org.id); setRows(r.rows); setErr(r.error); setBusy(false); }, [org]);
  useEffect(() => { void load(); }, [load]);

  const shown = useMemo(() => rows.filter((r) => smartMatch(q, r.name, r.codes.join(" "), kindLabel[r.kind])), [rows, q, kindLabel]);
  const errText = err === "MISSING_TABLES" ? t("Discount rules tables are not enabled yet (the proposed SQL has not been applied).", "جداول قواعد الخصم غير مفعّلة بعد (لم يُطبَّق ملف SQL المقترح).") : err;

  const edit = (r: Rule) => { setFormErr(null); setForm({ id: r.id, name: r.name, kind: r.kind, branch: r.branchId, codes: [...r.codes], minQty: String(r.minQty), minTotal: String(r.minTotal), pct: String(r.pct || ""), amount: String(r.amount), startsOn: r.startsOn ?? "", endsOn: r.endsOn ?? "", active: r.active }); };
  const save = async () => {
    if (!org || !form) return;
    const rule = { id: form.id, name: form.name.trim(), kind: form.kind, branchId: form.branch, codes: form.kind === "invoice_pct" ? [] : form.codes,
      minQty: Math.max(0, Number(form.minQty) || 0), minTotal: Math.max(0, Number(form.minTotal) || 0), pct: Number(form.pct) || 0, amount: Number(form.amount) || 0,
      startsOn: form.startsOn || null, endsOn: form.endsOn || null, active: form.active };
    const v = validateRule(rule); if (v) { setFormErr(RULE_ERR_TXT[v][l2]); return; }
    const r = await API.saveRule(org.id, rule);
    if (!r.ok) { setFormErr(r.error === "MISSING_TABLES" ? t("Tables not enabled yet.", "الجداول غير مفعّلة بعد.") : r.error); return; }
    notify.success(t("Saved", "تم الحفظ")); setForm(null); void load();
  };
  const del = async (r: Rule) => {
    if (!org || !(await confirmAsync({ message: t(`Delete rule "${r.name}"?`, `حذف القاعدة «${r.name}»؟`) }))) return;
    const x = await API.deleteRule(org.id, r.id); if (x.ok) { notify.success(t("Deleted", "تم الحذف")); void load(); } else notify.error(x.error ?? "");
  };
  const set = (p: Partial<Form>) => setForm((f) => (f ? { ...f, ...p } : f));

  return (
    <div className="p-4 md:p-6 space-y-4 text-slate-100" dir={l2 === "ar" ? "rtl" : "ltr"} data-testid="dr-page">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-extrabold">{t("Automatic Discount Rules", "قواعد الخصم التلقائية")}</h1>
          <p className="text-xs text-slate-300 mt-1">{t("The POS suggests the matching discount and the cashier applies it as a normal invoice discount. No new journal entries.", "نقطة البيع تقترح الخصم المطابق ويطبّقه الكاشير كخصم فاتورة عادي. لا قيود جديدة.")}</p>
        </div>
        <button className={BTN_BLUE} onClick={() => { setFormErr(null); setForm({ ...EMPTY }); }} data-testid="dr-new"><Plus size={13} />{t("New rule", "قاعدة جديدة")}</button>
      </div>
      {errText && <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200">{errText}</div>}
      <input className={`${INPUT} max-w-xs`} placeholder={t("Search rules…", "بحث في القواعد…")} value={q} onChange={(e) => setQ(e.target.value)} data-testid="dr-search" />

      {form && (
        <div className={`${CARD} p-3 grid gap-2 md:grid-cols-3`} data-testid="dr-form">
          <label className="text-xs text-slate-300 md:col-span-2">{t("Name", "الاسم")}<input className={INPUT} value={form.name} onChange={(e) => set({ name: e.target.value })} /></label>
          <label className="text-xs text-slate-300">{t("Type", "النوع")}
            <select className={INPUT} value={form.kind} onChange={(e) => set({ kind: e.target.value as RuleKind })}>{(["item_qty", "bundle", "invoice_pct"] as RuleKind[]).map((k) => <option key={k} value={k}>{kindLabel[k]}</option>)}</select></label>
          {form.kind !== "invoice_pct" && (
            <div className="text-xs text-slate-300 md:col-span-2" data-testid="dr-items">
              {form.kind === "bundle" ? t("Bundle items (2 or more)", "أصناف الحزمة (2 أو أكثر)") : t("Item", "الصنف")}
              <SearchSelect<string> value={form.kind === "item_qty" ? (form.codes[0] ?? "") : ""} onChange={(v) => { if (v === "") return; set({ codes: form.kind === "item_qty" ? [String(v)] : [...new Set([...form.codes, String(v)])] }); }}
                options={itemOpts.filter((o) => form.kind === "item_qty" || !form.codes.includes(o.value))} emptyLabel={t("— Search item code or name —", "— ابحث بكود الصنف أو اسمه —")} className={INPUT} testId="dr-item-search" />
              {form.kind === "bundle" && form.codes.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">{form.codes.map((c) => (
                  <span key={c} className="inline-flex items-center gap-1 rounded-lg bg-slate-800 px-2 py-1 text-[11px] text-slate-100"><b dir="ltr">{c}</b>{nameOf.get(c.toLowerCase()) ? ` — ${nameOf.get(c.toLowerCase())}` : ""}
                    <button type="button" onClick={() => set({ codes: form.codes.filter((x) => x !== c) })} aria-label={t("Remove", "حذف")} className="text-red-300 hover:text-red-200">×</button></span>))}</div>
              )}
            </div>
          )}
          {form.kind === "item_qty" && <label className="text-xs text-slate-300">{t("Minimum quantity", "الحد الأدنى للكمية")}<input type="number" min={1} className={INPUT} value={form.minQty} onChange={(e) => set({ minQty: e.target.value })} /></label>}
          {form.kind === "invoice_pct" && <label className="text-xs text-slate-300">{t("Minimum invoice total", "الحد الأدنى لإجمالي الفاتورة")}<input type="number" min={0} className={INPUT} value={form.minTotal} onChange={(e) => set({ minTotal: e.target.value })} /></label>}
          <label className="text-xs text-slate-300">{t("Discount %", "نسبة الخصم %")}<input type="number" min={0} max={100} step="0.01" className={INPUT} value={form.pct} onChange={(e) => set({ pct: e.target.value })} /></label>
          {form.kind === "bundle" && <label className="text-xs text-slate-300">{t("Or fixed amount per bundle", "أو مبلغ ثابت لكل حزمة")}<input type="number" min={0} step="0.01" className={INPUT} value={form.amount} onChange={(e) => set({ amount: e.target.value })} /></label>}
          <div className="text-xs text-slate-300">{t("Branch", "الفرع")}<SearchSelect<number> value={form.branch ?? ""} onChange={(v) => set({ branch: v === "" ? null : Number(v) })} options={branches.map((b) => ({ value: b.id, label: b.name }))} emptyLabel={t("All branches", "كل الفروع")} className={INPUT} /></div>
          <label className="text-xs text-slate-300">{t("Starts", "يبدأ")}<DatePicker className={INPUT} value={form.startsOn} onChange={(e) => set({ startsOn: e.target.value })} /></label>
          <label className="text-xs text-slate-300">{t("Ends", "ينتهي")}<DatePicker className={INPUT} value={form.endsOn} onChange={(e) => set({ endsOn: e.target.value })} /></label>
          <label className="text-xs text-slate-300 flex items-center gap-2"><input type="checkbox" checked={form.active} onChange={(e) => set({ active: e.target.checked })} />{t("Active", "فعّالة")}</label>
          {formErr && <div className="md:col-span-3 text-xs text-red-300">{formErr}</div>}
          <div className="md:col-span-3 flex gap-2"><button className={BTN_BLUE} onClick={() => void save()} data-testid="dr-save">{t("Save", "حفظ")}</button><button className={BTN} onClick={() => setForm(null)}>{t("Cancel", "إلغاء")}</button></div>
        </div>
      )}

      <div className={`${CARD} p-3 overflow-x-auto`}>
        <table className="w-full text-sm">
          <thead><tr className="text-xs text-slate-300 border-b border-slate-800">{[t("Name", "الاسم"), t("Type", "النوع"), t("Items", "الأصناف"), t("Discount", "الخصم"), t("Branch", "الفرع"), t("Period", "الفترة"), t("Status", "الحالة"), ""].map((h, i) => <th key={i} className="p-2 text-start font-semibold">{h}</th>)}</tr></thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.id} className="border-b border-slate-800/60">
                <td className="p-2 font-semibold">{r.name}</td><td className="p-2">{kindLabel[r.kind]}</td>
                <td className="p-2 text-xs" dir="ltr">{r.kind === "invoice_pct" ? `≥ ${r.minTotal}` : r.codes.join(", ") + (r.kind === "item_qty" ? ` (≥ ${r.minQty})` : "")}</td>
                <td className="p-2 tabular-nums">{r.kind === "bundle" && r.amount > 0 ? r.amount : `${r.pct}%`}</td>
                <td className="p-2">{r.branchId == null ? t("All", "الكل") : bName.get(r.branchId) ?? `#${r.branchId}`}</td>
                <td className="p-2 text-xs tabular-nums">{r.startsOn ?? "—"} → {r.endsOn ?? "—"}</td>
                <td className="p-2"><span className={`rounded px-2 py-0.5 text-[11px] font-bold ${r.active ? "bg-emerald-500/20 text-emerald-300" : "bg-slate-700 text-slate-300"}`}>{r.active ? t("Active", "فعّالة") : t("Off", "موقوفة")}</span></td>
                <td className="p-2 whitespace-nowrap"><button className={BTN} onClick={() => edit(r)} aria-label={t("Edit", "تعديل")}><Pencil size={13} /></button> <button className={BTN} onClick={() => void del(r)} aria-label={t("Delete", "حذف")}><Trash2 size={13} /></button></td>
              </tr>
            ))}
            {!shown.length && <tr><td colSpan={8} className="p-4 text-center text-slate-300">{busy ? t("Loading…", "جارٍ التحميل…") : t("No rules.", "لا توجد قواعد.")}</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
