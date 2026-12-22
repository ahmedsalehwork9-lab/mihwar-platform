// =============================================================
// src/pages/inventory/alternates/ItemAlternatesPage.tsx — البدائل المؤكَّدة يدويًا بين الأصناف (قطع غيار).
// لا يُعامَل أي صنف كبديل إلا بتأكيدك؛ اقتراحات رقم القطعة للمراجعة فقط. عربي/إنجليزي، بحث ذكي، فاتح/داكن.
// =============================================================
import { useCallback, useEffect, useMemo, useState } from "react";
import { CheckCircle2, Link2, Loader2, Plus, RefreshCw, Search, Trash2 } from "lucide-react";
import { useAuth } from "../../../context/AuthContext";
import { useLang } from "../../../context/LanguageContext";
import { smartMatch } from "../../lib/smartSearch";
import { fetchQualityItems } from "../quality/qualityApi";
import { resolveOrgBranches } from "../quality/orgScope";
import { addLink, fetchLinks, removeLink } from "./altApi";
import { alternateCounts, alternatesOf, groupByCode, suggestFromCore, type AltLink, type CodeGroup } from "./altLogic";

const CARD = "rounded-2xl border border-slate-800 bg-slate-900/60";
const INPUT = "rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100";
const BTN = "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold bg-slate-800 text-slate-100 hover:bg-slate-700 disabled:opacity-40";
const q3 = (n: number): string => (Math.round(n * 1000) / 1000).toLocaleString("en-US", { maximumFractionDigits: 3 });

export default function ItemAlternatesPage() {
  const { t, lang } = useLang(); const ar = lang !== "en";
  const auth = useAuth() as unknown as { ownedShopId: number | null; can: (p: string, a: "edit") => boolean; readOnly?: boolean };
  const [branches, setBranches] = useState<{ id: number; name: string }[]>([]);
  const canEdit = !auth.readOnly && auth.can("inventory", "edit");
  const [orgId, setOrgId] = useState(0); const [groups, setGroups] = useState<Map<string, CodeGroup>>(new Map()); const [links, setLinks] = useState<AltLink[]>([]);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(""); const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [q, setQ] = useState(""); const [sel, setSel] = useState<string | null>(null); const [onlyLinked, setOnlyLinked] = useState(false);
  const [aq, setAq] = useState(""); const [pick, setPick] = useState<string | null>(null); const [note, setNote] = useState(""); const [saving, setSaving] = useState(false); const [delId, setDelId] = useState<number | null>(null);

  const load = useCallback(async () => {
    setBusy(true); setErr("");
    const sc = await resolveOrgBranches(auth.ownedShopId); const oid = sc.orgId; setOrgId(oid);
    if (sc.error) { setBranches([]); setGroups(new Map()); setLinks([]); setErr(sc.error === "no_active_branch" || sc.error === "no_org" ? t("Pick an active branch of your company first.", "اختر أولًا فرعًا نشطًا من منشأتك.") : sc.error); setBusy(false); return; }
    setBranches(sc.branches);
    const [it, lk] = await Promise.all([fetchQualityItems(sc.branches.map((b) => b.id)), fetchLinks(oid)]);
    if (it.error) setErr(it.error); else if (lk.error) setErr(lk.error);
    setGroups(groupByCode(it.items.map((i) => ({ id: i.id, branchId: i.branchId, code: i.code, name: i.name, qty: i.qty })))); setLinks(lk.links); setBusy(false);
  }, [auth.ownedShopId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void load(); }, [load]);

  const counts = useMemo(() => alternateCounts(links), [links]);
  const list = useMemo(() => {
    const all = [...groups.values()].filter((g) => !onlyLinked || counts.has(g.key));
    return (q.trim() ? all.filter((g) => smartMatch(q, g.code, g.name)) : all).sort((a, b) => (counts.get(b.key) ?? 0) - (counts.get(a.key) ?? 0) || a.code.localeCompare(b.code)).slice(0, 100);
  }, [groups, q, onlyLinked, counts]);
  const cur = sel ? groups.get(sel) ?? null : null;
  const alts = useMemo(() => (cur ? alternatesOf(cur.code, links) : []), [cur, links]);
  const sugg = useMemo(() => (cur ? suggestFromCore(cur.code, groups, links) : []), [cur, groups, links]);
  const pickList = useMemo(() => {
    if (!cur || !aq.trim()) return [] as CodeGroup[];
    const taken = new Set([cur.key, ...alts.map((a) => a.key)]);
    return [...groups.values()].filter((g) => !taken.has(g.key) && smartMatch(aq, g.code, g.name)).slice(0, 8);
  }, [cur, aq, groups, alts]);

  const stockLine = (g: CodeGroup) => branches.map((b) => `${b.name}: ${q3(g.byBranch.get(b.id) ?? 0)}`).join(" · ");
  const add = async (altKey: string, n: string) => {
    if (!cur || !orgId) return; const g = groups.get(altKey); if (!g) return;
    setSaving(true); setMsg(null); const r = await addLink(orgId, cur.code, g.code, n); setSaving(false);
    if (r.error) { setMsg({ ok: false, text: r.error }); return; }
    setMsg({ ok: true, text: r.created ? t("Alternative confirmed.", "تم تأكيد البديل.") : t("Already linked.", "مرتبط مسبقًا.") }); setAq(""); setPick(null); setNote(""); const lk = await fetchLinks(orgId); if (!lk.error) setLinks(lk.links);
  };
  const del = async (id: number) => {
    if (!orgId) return; setSaving(true); setMsg(null); const r = await removeLink(orgId, id); setSaving(false); setDelId(null);
    if (r.error) { setMsg({ ok: false, text: r.error }); return; }
    setMsg({ ok: true, text: t("Link removed.", "أُزيل الرابط.") }); const lk = await fetchLinks(orgId); if (!lk.error) setLinks(lk.links);
  };

  return (
    <div className="space-y-4 p-4" dir={ar ? "rtl" : "ltr"} data-testid="item-alternates">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex-1 min-w-[220px]"><h1 className="text-lg font-black text-slate-100 flex items-center gap-2"><Link2 size={18} className="text-blue-400" />{t("Item alternatives", "بدائل الأصناف")}</h1><p className="text-xs text-slate-400">{t("An item is an alternative only when you confirm it. The link is two-way and applies to all branches.", "لا يُعدّ الصنف بديلًا إلا بتأكيدك. الرابط في الاتجاهين ويشمل كل الفروع.")}</p></div>
        <button type="button" className={BTN} onClick={() => void load()} disabled={busy} data-testid="alt-reload">{busy ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />}{t("Refresh", "تحديث")}</button>
      </div>
      {err && <p className="text-sm text-red-300" data-testid="alt-err">{t("Could not load data", "تعذّر تحميل البيانات")}: {err}</p>}
      {msg && <p className={`text-xs flex items-center gap-1 ${msg.ok ? "text-emerald-300" : "text-red-300"}`} data-testid="alt-msg">{msg.ok && <CheckCircle2 size={13} />}{msg.text}</p>}

      <div className="grid md:grid-cols-[minmax(260px,1fr)_2fr] gap-4">
        <div className={`${CARD} p-3 space-y-2`}>
          <div className="relative"><Search size={14} className="absolute top-2.5 start-3 text-slate-500" /><input className={`${INPUT} w-full ps-8`} placeholder={t("Smart search: code or name…", "بحث ذكي: كود أو اسم…")} value={q} onChange={(e) => setQ(e.target.value)} data-testid="alt-search" /></div>
          <label className="flex items-center gap-2 text-xs text-slate-300"><input type="checkbox" checked={onlyLinked} onChange={(e) => setOnlyLinked(e.target.checked)} data-testid="alt-only-linked" />{t("Only items with confirmed alternatives", "الأصناف ذات البدائل المؤكدة فقط")}</label>
          <div className="max-h-[480px] overflow-y-auto divide-y divide-slate-800 rounded-xl border border-slate-800">
            {list.length === 0 && <p className="px-3 py-6 text-center text-xs text-slate-400" data-testid="alt-empty">{busy ? t("Loading…", "جارٍ التحميل…") : t("No items.", "لا أصناف.")}</p>}
            {list.map((g) => (
              <button key={g.key} type="button" onClick={() => { setSel(g.key); setMsg(null); setAq(""); setPick(null); setDelId(null); }} data-testid="alt-item" className={`w-full text-start px-3 py-2 text-xs hover:bg-slate-800/50 ${sel === g.key ? "bg-blue-500/10" : ""}`}>
                <div className="flex items-center gap-2"><span className="font-mono text-slate-200" dir="ltr">{g.code}</span>{(counts.get(g.key) ?? 0) > 0 && <span className="rounded-full bg-emerald-500/20 text-emerald-300 px-2 text-[10px] font-bold">{counts.get(g.key)}</span>}<span className="ms-auto font-mono text-slate-400" dir="ltr">{q3(g.total)}</span></div>
                <div className="text-slate-300 truncate">{g.name}</div>
              </button>))}
          </div>
          <p className="text-[11px] text-slate-500">{t("Showing up to 100 items; refine the search.", "يُعرض حتى 100 صنف؛ ضيّق البحث.")}</p>
        </div>

        <div className={`${CARD} p-4 space-y-4`}>
          {!cur ? <p className="text-sm text-slate-400" data-testid="alt-pick-hint">{t("Select an item from the list.", "اختر صنفًا من القائمة.")}</p> : (<>
            <div><div className="font-mono text-slate-100 font-bold" dir="ltr" data-testid="alt-cur-code">{cur.code}</div><div className="text-sm text-slate-200">{cur.name}</div><div className="text-[11px] text-slate-400">{stockLine(cur)}</div></div>

            <div className="space-y-2">
              <h2 className="text-sm font-black text-slate-100">{t("Confirmed alternatives", "البدائل المؤكدة")} ({alts.length})</h2>
              {alts.length === 0 && <p className="text-xs text-slate-400" data-testid="alt-none">{t("None yet.", "لا بدائل بعد.")}</p>}
              {alts.map((a) => { const g = groups.get(a.key); return (
                <div key={a.linkId} className="rounded-xl border border-slate-800 bg-slate-900/70 px-3 py-2 text-xs flex flex-wrap items-center gap-2" data-testid="alt-link">
                  <div className="flex-1 min-w-[200px]"><div className="font-mono text-slate-100" dir="ltr">{g?.code ?? a.key}</div><div className="text-slate-300">{g?.name ?? t("(item not in your branches)", "(صنف خارج فروعك)")}</div>{g && <div className="text-[11px] text-slate-400">{stockLine(g)}</div>}{a.note && <div className="text-[11px] text-amber-200">{a.note}</div>}</div>
                  {canEdit && (delId === a.linkId
                    ? <><button type="button" className={`${BTN} !bg-red-600 hover:!bg-red-500`} disabled={saving} onClick={() => void del(a.linkId)} data-testid="alt-del-confirm">{t("Confirm removal", "تأكيد الإزالة")}</button><button type="button" className={BTN} onClick={() => setDelId(null)}>{t("Cancel", "إلغاء")}</button></>
                    : <button type="button" className={BTN} onClick={() => setDelId(a.linkId)} data-testid="alt-del"><Trash2 size={13} />{t("Remove", "إزالة")}</button>)}
                </div>); })}
            </div>

            {canEdit ? (
              <div className="space-y-2" data-testid="alt-add">
                <h2 className="text-sm font-black text-slate-100">{t("Add an alternative", "إضافة بديل")}</h2>
                <div className="relative"><Search size={14} className="absolute top-2.5 start-3 text-slate-500" /><input className={`${INPUT} w-full ps-8`} placeholder={t("Search the alternative by code or name…", "ابحث عن البديل بالكود أو الاسم…")} value={aq} onChange={(e) => { setAq(e.target.value); setPick(null); }} data-testid="alt-add-search" /></div>
                {pickList.length > 0 && <div className="rounded-xl border border-slate-800 divide-y divide-slate-800">{pickList.map((g) => (
                  <button key={g.key} type="button" onClick={() => { setPick(g.key); setAq(g.code); }} data-testid="alt-add-option" className={`w-full text-start px-3 py-1.5 text-xs hover:bg-slate-800/50 ${pick === g.key ? "bg-blue-500/10" : ""}`}><span className="font-mono text-slate-200" dir="ltr">{g.code}</span> <span className="text-slate-300">{g.name}</span> <span className="font-mono text-slate-500" dir="ltr">({q3(g.total)})</span></button>))}</div>}
                <input className={`${INPUT} w-full`} placeholder={t("Note (optional): e.g. original ← commercial", "ملاحظة (اختيارية): مثل أصلي ← تجاري")} value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} data-testid="alt-note" />
                <button type="button" className={`${BTN} !bg-blue-600 hover:!bg-blue-500`} disabled={!pick || saving} onClick={() => pick && void add(pick, note)} data-testid="alt-add-btn">{saving ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />}{t("Confirm as alternative", "تأكيد كبديل")}</button>
              </div>) : <p className="text-xs text-slate-400">{t("You do not have permission to edit items.", "لا تملك صلاحية تعديل الأصناف.")}</p>}

            {sugg.length > 0 && (
              <div className="space-y-2" data-testid="alt-suggestions">
                <h2 className="text-sm font-black text-slate-100">{t("Same part number — needs your confirmation", "نفس رقم القطعة — يحتاج تأكيدك")}</h2>
                <p className="text-[11px] text-slate-400">{t("Suggested only because the part number inside the code matches. Not treated as an alternative until you confirm.", "مقترحة فقط لتطابق رقم القطعة داخل الكود. لا تُعدّ بديلًا قبل تأكيدك.")}</p>
                {sugg.map((s) => (
                  <div key={s.key} className="rounded-xl border border-dashed border-slate-700 px-3 py-2 text-xs flex flex-wrap items-center gap-2" data-testid="alt-sugg">
                    <div className="flex-1 min-w-[200px]"><span className="font-mono text-slate-100" dir="ltr">{s.code}</span> <span className="text-slate-300">{s.name}</span> <span className="font-mono text-slate-500" dir="ltr">({q3(s.total)})</span></div>
                    {canEdit && <button type="button" className={BTN} disabled={saving} onClick={() => void add(s.key, "")} data-testid="alt-sugg-confirm"><CheckCircle2 size={13} />{t("Confirm", "تأكيد")}</button>}
                  </div>))}
              </div>)}
          </>)}
        </div>
      </div>
    </div>
  );
}
