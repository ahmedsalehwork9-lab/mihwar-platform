// =============================================================
// src/components/QuickProductDialog.tsx
// إضافة صنف جديد سريعًا من نقطة البيع/فاتورة المبيعات/المشتريات — يعمل بلا إنترنت:
// أونلاين: ينشئ الصنف فورًا؛ بلا إنترنت (أو انقطاع أثناء الحفظ): يُحفظ في الطابور بنفس مفتاح التكرار ويظهر محليًا برقم سالب.
// =============================================================
import { useState } from "react";
import { X, Save } from "lucide-react";
import { useLang } from "../context/LanguageContext";
import { createProductRpc, queueNewProduct, newOpId, newLocalId, type ProductRpcPayload } from "../pages/lib/offlineEntities";
import { isNetworkError } from "../lib/offline/queue";

export type NewProduct = {
  id: number; product_code: string; product_name: string; brand: string | null; model: string | null; barcode: string | null;
  quantity: number; cost: number; selling_price: number | null; warehouse_id: number | null; queued: boolean;
};

type Props = { orgId: number; shopId: number; warehouseId?: number | null; onClose: () => void; onCreated: (p: NewProduct) => void; /** قيم مبدئية (مثل بند مقروء من فاتورة مورد) */ initial?: { code?: string; name?: string; cost?: number } };
const INP = "w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white placeholder:text-slate-500 outline-none focus:border-blue-500";
const LBL = "block text-xs font-semibold text-slate-300 mb-1";
const n = (s: string): number | null => { const v = Number(s); return s.trim() !== "" && Number.isFinite(v) ? v : null; };

export default function QuickProductDialog({ orgId, shopId, warehouseId = null, onClose, onCreated, initial }: Props) {
  const { t, isRTL } = useLang();
  const [code, setCode] = useState(initial?.code ?? ""); const [name, setName] = useState(initial?.name ?? ""); const [barcode, setBarcode] = useState("");
  const [brand, setBrand] = useState(""); const [model, setModel] = useState("");
  const [cost, setCost] = useState(initial?.cost != null ? String(initial.cost) : ""); const [sell, setSell] = useState(""); const [qty, setQty] = useState("0");
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const [key] = useState(() => newOpId());

  const save = async () => {
    if (busy) return; setErr(null);
    if (!code.trim() || !name.trim()) { setErr(t("Enter the item code and name.", "أدخل كود الصنف واسمه.")); return; }
    const c = n(cost), s = n(sell), q = n(qty) ?? 0;
    if (c == null || c < 0) { setErr(t("Enter a valid cost price.", "أدخل سعر تكلفة صحيحًا.")); return; }
    if (s != null && s < 0) { setErr(t("Selling price is invalid.", "سعر البيع غير صحيح.")); return; }
    if (q < 0 || !Number.isFinite(q)) { setErr(t("Quantity is invalid.", "الكمية غير صحيحة.")); return; }
    const payload: ProductRpcPayload = {
      idempotency_key: key, shop_id: shopId, product_code: code.trim(), product_name: name.trim(), brand: brand.trim() || null, model: model.trim() || null,
      barcode: barcode.trim() || null, quantity: q, price: c, selling_price: s, margin_percent: null, category: null, warehouse_id: warehouseId,
    };
    const base = { product_code: payload.product_code, product_name: payload.product_name, brand: payload.brand, model: payload.model, barcode: payload.barcode, quantity: q, cost: c, selling_price: s, warehouse_id: warehouseId };
    setBusy(true);
    const offlineSave = async () => { const id = await queueNewProduct(orgId, payload); onCreated({ ...base, id, queued: true }); };
    try {
      if (!navigator.onLine) { await offlineSave(); return; }
      const r = await createProductRpc(orgId, payload);
      if (r.ok) { onCreated({ ...base, id: r.id, queued: false }); return; }
      if (isNetworkError(r.error)) { await offlineSave(); return; }
      setErr(r.missing ? t("Item creation is not installed on the server yet.", "إنشاء الصنف غير مُركَّب على الخادم بعد.") : r.error);
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };

  return (
    <div className="fixed inset-0 z-[300] flex items-center justify-center bg-black/70 p-4" role="dialog" dir={isRTL ? "rtl" : "ltr"} data-testid="quick-product">
      <div className="w-full max-w-md bg-slate-900 border border-slate-700 rounded-2xl p-5 max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-base font-black text-white">{t("New item", "صنف جديد")}</h3>
          <button onClick={onClose} className="text-slate-400 hover:text-white" aria-label={t("Close", "إغلاق")}><X size={18} /></button>
        </div>
        {!navigator.onLine && <div className="mb-3 text-[11px] rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-300 px-3 py-2">{t("Offline: the item is saved on this device and created on the server when internet returns.", "بدون إنترنت: يُحفظ الصنف على هذا الجهاز ويُنشأ على الخادم عند عودة الاتصال.")}</div>}
        <div className="grid grid-cols-2 gap-3">
          <div><label className={LBL}>{t("Code", "الكود")} *</label><input className={INP} value={code} onChange={(e) => setCode(e.target.value)} autoFocus data-testid="qp-code" /></div>
          <div><label className={LBL}>{t("Barcode", "الباركود")}</label><input className={INP} value={barcode} onChange={(e) => setBarcode(e.target.value)} dir="ltr" /></div>
          <div className="col-span-2"><label className={LBL}>{t("Name", "الاسم")} *</label><input className={INP} value={name} onChange={(e) => setName(e.target.value)} data-testid="qp-name" /></div>
          <div><label className={LBL}>{t("Brand", "العلامة")}</label><input className={INP} value={brand} onChange={(e) => setBrand(e.target.value)} /></div>
          <div><label className={LBL}>{t("Model", "الموديل")}</label><input className={INP} value={model} onChange={(e) => setModel(e.target.value)} /></div>
          <div><label className={LBL}>{t("Cost", "التكلفة")} *</label><input type="number" step="0.01" min="0" className={INP} value={cost} onChange={(e) => setCost(e.target.value)} dir="ltr" data-testid="qp-cost" /></div>
          <div><label className={LBL}>{t("Selling price", "سعر البيع")}</label><input type="number" step="0.01" min="0" className={INP} value={sell} onChange={(e) => setSell(e.target.value)} dir="ltr" data-testid="qp-sell" /></div>
          <div className="col-span-2"><label className={LBL}>{t("Opening quantity", "الكمية الافتتاحية")}</label><input type="number" step="1" min="0" className={INP} value={qty} onChange={(e) => setQty(e.target.value)} dir="ltr" /></div>
        </div>
        {err && <div className="mt-3 text-xs rounded-lg bg-red-500/10 border border-red-500/30 text-red-300 px-3 py-2" role="alert">{err}</div>}
        <div className="mt-4 flex gap-2 justify-end">
          <button onClick={onClose} className="px-4 py-2 rounded-lg bg-slate-800 text-slate-200 text-sm font-bold">{t("Cancel", "إلغاء")}</button>
          <button onClick={save} disabled={busy} className="px-4 py-2 rounded-lg bg-blue-600 text-[#fff] text-sm font-bold flex items-center gap-1.5 disabled:opacity-50" data-testid="qp-save"><Save size={14} /> {t("Save", "حفظ")}</button>
        </div>
      </div>
    </div>
  );
}
export { newLocalId };
