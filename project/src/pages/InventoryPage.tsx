import { checkImportRows, ISSUE_LABEL, type ImportIssue } from './inventory/importCheck';
import { useEffect, useState, useMemo, useRef, useCallback } from "react";
import SearchSelect from "../components/ui/SearchSelect";
import { supabase } from "./lib/supabase";
import * as DB from "./lib/accountingDb";
import { useAuth } from "../context/AuthContext";
import { useLang } from "../context/LanguageContext";
import CategoryField from "./inventory/CategoryField";
import UnitField from "./inventory/UnitField";
import ActionMenu from "../components/ui/ActionMenu";
import { isDuplicateCode, targetShopOf } from "./inventory/productCode";
import {
  Package, Plus, Search, RefreshCw, Trash2,
  Edit2, X, Save, AlertCircle, ChevronLeft,
  ChevronRight, Download, Upload, Copy, Check,
  TrendingDown, Boxes, DollarSign,
  PackageX, PackageCheck, Filter, Globe, Users, Lock,
  ImagePlus, ImageOff, ScanLine, Percent,
  ChevronUp, ChevronDown, ArrowUpDown, SlidersHorizontal,
  Printer, ClipboardCheck, ArrowRightLeft, LineChart, Eye, Tag, LayoutGrid, List,
} from "lucide-react";
import { FormSection, Field, INPUT_CLS } from "./inventory/ProductFormParts";
import { sellingFromMargin, marginFromSelling, profitInfo, sourceOf, type PriceSource } from "./inventory/productPricing";
import { productDraftKey, loadProductDraft, saveProductDraft, clearProductDraft, isMeaningful, nextProductCode, type ProductDraft } from "./inventory/productDraft";

import { curAr } from "./lib/orgConfig";
import { saveCache, loadCache, cacheKey } from "../lib/offline/cache";
import { isNetworkError } from "../lib/offline/queue";
import { smartMatch } from "./lib/smartSearch";
import { confirmAsync } from '../components/ConfirmDialog';
import { notify } from '../components/Toaster';
import BulkEditDialog from './inventory/bulk/BulkEditDialog';
import QtyUpdateDialog from './inventory/qtyUpdate/QtyUpdateDialog';
import { downloadItemTemplate } from './inventory/bulk/itemTemplate';
// ─── Types ──────────────────────────────────────────────────────────────────

type VisibilityScope = 'public' | 'group' | 'specific' | 'private';

type Product = {
  id: number;
  product_code: string;
  product_name: string;
  brand: string;
  model: string;
  quantity: number;
  price: number;
  shop_id: number;
  visibility_scope?: VisibilityScope;
  product_image_url?: string | null;
  barcode?: string | null;
  // موقع الرف (نصي حر مثل A-03-2) — يتطلب هجرة SQL؛ الواجهة تتجاهله إن لم يوجد العمود
  shelf_location?: string | null;
  // ── إدارة المخزون (أعمدة إضافية اختيارية — تتطلب هجرة SQL) ──
  category?: string | null;
  min_quantity?: number | null;
  reorder_level?: number | null;
  max_quantity?: number | null;
  attributes?: Record<string, any> | null;
  warehouse_id?: number | null;
  // Optional per-product margin override (%). When null/undefined, the
  // shop's default_margin_percent applies instead. Cost price (this
  // page) is never affected by margin — margin only changes the price
  // shown to a different-shop ("purchase") viewer in the marketplace.
  margin_percent?: number | null;
  // Optional fixed selling price. When set, this overrides margin_percent
  // and is shown directly as the display_price to buyers from other shops.
  // null → fall back to price × (1 + margin%)
  selling_price?: number | null;
};

type FilterStatus = 'all' | 'in_stock' | 'low_stock' | 'out_of_stock' | 'reorder';
type SortKey = 'default' | 'name' | 'quantity' | 'cost' | 'selling' | 'value';
type ColVis = { shelf: boolean; image: boolean; category: boolean; warehouse: boolean; cost: boolean; selling: boolean; value: boolean; visibility: boolean };
const DEFAULT_COLS: ColVis = { shelf: true, image: true, category: true, warehouse: true, cost: true, selling: true, value: true, visibility: true };
function loadCols(): ColVis {
  try { const s = localStorage.getItem('mihwar_inv_cols'); if (s) return { ...DEFAULT_COLS, ...JSON.parse(s) }; } catch { /* ignore */ }
  return DEFAULT_COLS;
}

type InvView = 'list' | 'grid';
function loadInvView(): InvView {
  try { const v = localStorage.getItem('mihwar_inv_view'); if (v === 'grid' || v === 'list') return v; } catch { /* ignore */ }
  return 'list';
}

type FormState = {
  product_code: string;
  product_name: string;
  brand: string;
  model: string;
  quantity: string;
  price: string;
  visibility_scope: VisibilityScope;
  product_image_url: string;
  // Empty string = "use shop default margin" (maps to null in the DB).
  margin_percent: string;
  // Empty string = "use margin instead". A number here overrides margin.
  selling_price: string;
  category: string;
  min_quantity: string;
  reorder_level: string;
  max_quantity: string;
  warehouse_id: string;
  unit: string;
  shelf_location: string;
};

type ShopOption = {
  id: number;
  name: string;
};

// ── Import summary returned after a completed sync ──────────────────────────
type ImportSummary = {
  totalRows: number;
  validRows: number;
  skippedRows: number;
  inserted: number;
  updated: number;
  totalProcessed: number;
  issues?: ImportIssue[];
};

const EMPTY_FORM: FormState = {
  shelf_location: '',
  product_code: '', product_name: '', brand: '', model: '', quantity: '', price: '',
  visibility_scope: 'public',
  product_image_url: '',
  margin_percent: '',
  selling_price: '',
  category: '',
  min_quantity: '',
  reorder_level: '',
  max_quantity: '',
  warehouse_id: '',
  unit: '',
};

const PAGE_SIZE   = 12;
const BATCH_SIZE  = 200;

// ─── FETCH PAGE SIZE ──────────────────────────────────────────────────────────
const FETCH_CHUNK = 1000;

// ─── Product image upload constraints ────────────────────────────────────────
const PRODUCT_IMAGES_BUCKET = 'product-images';
const ALLOWED_IMAGE_TYPES   = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_IMAGE_BYTES       = 5 * 1024 * 1024; // 5 MB

// ─── Helpers ─────────────────────────────────────────────────────────────────

function getStatus(qty: number): FilterStatus {
  if (qty > 5) return "in_stock";
  if (qty > 0) return "low_stock";
  return "out_of_stock";
}

// يحتاج إعادة طلب: حسب reorder_level لكل صنف إن وُجد، وإلا عتبة افتراضية.
function needsReorder(p: Product): boolean {
  if (p.reorder_level != null) return p.quantity <= p.reorder_level;
  return p.quantity > 0 && p.quantity <= 5;
}

// سعر البيع الفعّال: الثابت إن وُجد، وإلا التكلفة × (1 + الهامش%).
function effectiveSelling(p: Product, defMargin: number): number {
  if (p.selling_price != null) return Number(p.selling_price);
  const m = p.margin_percent != null ? Number(p.margin_percent) : (defMargin || 0);
  return Number(p.price) * (1 + (m || 0) / 100);
}

function safeVisibilityScope(val: string | undefined | null): VisibilityScope {
  if (val === 'public' || val === 'group' || val === 'specific' || val === 'private') return val;
  return 'public';
}

/**
 * Deterministic, unique-enough barcode derived from shop + product code.
 * Used only as a fallback when a product has no stored `barcode` value
 * (e.g. legacy rows, or rows imported from a CSV without a barcode
 * column). Does not write to the DB by itself — callers decide whether
 * to persist it.
 */
function generateBarcode(shopId: number, productCode: string): string {
  const cleanedCode = (productCode || '').replace(/\s+/g, '').toUpperCase();
  return `${shopId}-${cleanedCode}`;
}

function effectiveBarcode(p: Pick<Product, 'shop_id' | 'product_code' | 'barcode'>): string {
  return p.barcode && p.barcode.trim() !== '' ? p.barcode : generateBarcode(p.shop_id, p.product_code);
}

function getFileExtension(file: File): string {
  const fromName = file.name.includes('.') ? file.name.split('.').pop() : '';
  if (fromName) return fromName.toLowerCase();
  if (file.type === 'image/jpeg') return 'jpg';
  if (file.type === 'image/png') return 'png';
  if (file.type === 'image/webp') return 'webp';
  return 'jpg';
}

type ImageValidationResult = { ok: true } | { ok: false; message: string };

function validateImageFile(file: File, t: (en: string, ar: string) => string): ImageValidationResult {
  if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
    return {
      ok: false,
      message: t(
        'Only JPEG, PNG, or WEBP images are allowed.',
        'يُسمح فقط بصور JPEG أو PNG أو WEBP.'
      ),
    };
  }
  if (file.size > MAX_IMAGE_BYTES) {
    return {
      ok: false,
      message: t(
        'Image size must not exceed 5 MB.',
        'يجب ألا يتجاوز حجم الصورة 5 ميجابايت.'
      ),
    };
  }
  return { ok: true };
}

// ─── HTML escaping for the print document ────────────────────────────────────
function escapeHTML(val: string | number | null | undefined): string {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// ─── Production-grade CSV parser ─────────────────────────────────────────────
function parseCSV(text: string): string[][] {
  const rows: string[][] = [];
  const normalised = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  let i = 0;

  while (i < normalised.length) {
    const row: string[] = [];
    while (i < normalised.length && normalised[i] !== '\n') {
      if (normalised[i] === '"') {
        let field = '';
        i++;
        while (i < normalised.length) {
          if (normalised[i] === '"') {
            if (normalised[i + 1] === '"') {
              field += '"';
              i += 2;
            } else {
              i++;
              break;
            }
          } else if (normalised[i] === '\n') {
            field += normalised[i];
            i++;
          } else {
            field += normalised[i];
            i++;
          }
        }
        row.push(field.trim());
        if (normalised[i] === ',') i++;
      } else {
        let field = '';
        while (i < normalised.length && normalised[i] !== ',' && normalised[i] !== '\n') {
          field += normalised[i];
          i++;
        }
        row.push(field.trim());
        if (normalised[i] === ',') i++;
      }
    }
    if (normalised[i] === '\n') i++;
    if (row.length > 0 && row.some(cell => cell !== '')) {
      rows.push(row);
    }
  }

  return rows;
}

// ─── Sub-components ──────────────────────────────────────────────────────────

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const handle = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    navigator.clipboard.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  }, [text]);

  return (
    <button
      onClick={handle}
      className="p-1 rounded hover:bg-slate-700 text-slate-500 transition-colors focus:outline-none focus:ring-1 focus:ring-emerald-500"
      title="Copy"
    >
      {copied ? <Check size={12} className="text-emerald-400" /> : <Copy size={12} />}
    </button>
  );
}

interface StockBadgeProps { quantity: number; t: (en: string, ar: string) => string; }
function StockBadge({ quantity, t }: StockBadgeProps) {
  const status = getStatus(quantity);
  const cfg = status === 'in_stock'
    ? { cls: 'bg-emerald-500/10 border-emerald-500/20 text-emerald-500', label: t('OK', 'متوفر') }
    : status === 'low_stock'
    ? { cls: 'bg-amber-500/10 border-amber-500/20 text-amber-500', label: t('LOW', 'منخفض') }
    : { cls: 'bg-red-500/10 border-red-500/20 text-red-500', label: t('OUT', 'نفد') };

  return (
    <span className={`text-[9px] px-2 py-0.5 rounded-full border font-bold uppercase tracking-tighter ${cfg.cls}`}>
      {cfg.label}
    </span>
  );
}

// ─── Visibility Badge ─────────────────────────────────────────────────────────

interface VisibilityBadgeProps {
  scope: VisibilityScope | undefined;
  t: (en: string, ar: string) => string;
}

function VisibilityBadge({ scope, t }: VisibilityBadgeProps) {
  const safe = safeVisibilityScope(scope);
  const cfg =
    safe === 'public'
      ? { cls: 'bg-emerald-500/10 border-emerald-500/20 text-emerald-400', label: t('Public Marketplace', 'السوق العام'), Icon: Globe }
      : safe === 'group'
      ? { cls: 'bg-amber-500/10 border-amber-500/20 text-amber-400', label: t('Group Only', 'داخل المجموعة'), Icon: Users }
      : safe === 'specific'
      ? { cls: 'bg-violet-500/10 border-violet-500/20 text-violet-400', label: t('Selected Shops', 'فروع محددة'), Icon: Users }
      : { cls: 'bg-blue-500/10 border-blue-500/20 text-blue-400', label: t('Shop Only', 'داخل الفرع'), Icon: Lock };

  return (
    <span className={`inline-flex items-center gap-1 text-[9px] px-2 py-0.5 rounded-full border font-bold uppercase tracking-tighter ${cfg.cls}`}>
      <cfg.Icon size={8} />
      {cfg.label}
    </span>
  );
}

// ─── Product Image Thumbnail (shared placeholder logic) ──────────────────────

interface ProductThumbProps {
  src?: string | null;
  alt: string;
  sizeCls: string;
  iconSize: number;
  roundedCls?: string;
  t: (en: string, ar: string) => string;
}

function ProductThumb({ src, alt, sizeCls, iconSize, roundedCls = 'rounded-lg', t }: ProductThumbProps) {
  const [errored, setErrored] = useState(false);
  const showPlaceholder = !src || errored;

  if (showPlaceholder) {
    return (
      <div
        className={`${sizeCls} ${roundedCls} bg-slate-800 border border-slate-700 flex items-center justify-center shrink-0`}
        aria-label={t('No image', 'لا توجد صورة')}
        title={t('No image', 'لا توجد صورة')}
      >
        <ImageOff size={iconSize} className="text-slate-600" />
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      onError={() => setErrored(true)}
      className={`${sizeCls} ${roundedCls} object-cover border border-slate-700 shrink-0`}
    />
  );
}

// ─── Image Picker (select / drag&drop / preview / replace / remove) ──────────

interface ImagePickerProps {
  value: string;
  onFileSelected: (file: File) => void;
  onRemove: () => void;
  uploading: boolean;
  error: string | null;
  t: (en: string, ar: string) => string;
}

function ImagePicker({ value, onFileSelected, onRemove, uploading, error, t }: ImagePickerProps) {
  const [dragActive, setDragActive] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const openPicker = useCallback(() => {
    if (uploading) return;
    fileInputRef.current?.click();
  }, [uploading]);

  const handleFileChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) onFileSelected(file);
    e.target.value = '';
  }, [onFileSelected]);

  const handleDrop = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (uploading) return;
    const file = e.dataTransfer.files?.[0];
    if (file) onFileSelected(file);
  }, [onFileSelected, uploading]);

  const handleDragOver = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (!uploading) setDragActive(true);
  }, [uploading]);

  const handleDragLeave = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
  }, []);

  return (
    <div className="col-span-2">
      <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-2">
        {t('Product Image', 'صورة المنتج')}
      </label>

      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        onChange={handleFileChange}
        className="hidden"
        aria-hidden="true"
      />

      <div
        onDrop={handleDrop}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        className={`relative flex items-center gap-4 p-4 rounded-2xl border-2 transition-colors ${
          dragActive
            ? 'border-emerald-500 bg-emerald-500/5'
            : 'border-dashed border-slate-700 bg-slate-800/40'
        }`}
      >
        <ProductThumb
          src={value || null}
          alt={t('Product image preview', 'معاينة صورة المنتج')}
          sizeCls="w-20 h-20"
          iconSize={28}
          roundedCls="rounded-xl"
          t={t}
        />

        <div className="flex-1 min-w-0">
          <p className="text-xs text-slate-400 mb-2 leading-snug">
            {t(
              'Drag & drop an image here, or click to select.',
              'اسحب وأسقط صورة هنا، أو اضغط للاختيار.'
            )}
          </p>
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={openPicker}
              disabled={uploading}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-700 text-white text-xs font-bold hover:bg-slate-600 transition-colors disabled:opacity-50"
            >
              <ImagePlus size={13} />
              {uploading
                ? t('Uploading…', 'جاري الرفع…')
                : value
                ? t('Replace Image', 'استبدال الصورة')
                : t('Select Image', 'اختيار صورة')}
            </button>
            {value && !uploading && (
              <button
                type="button"
                onClick={onRemove}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-500/10 text-red-400 text-xs font-bold hover:bg-red-500/20 transition-colors"
              >
                <Trash2 size={13} />
                {t('Remove Image', 'إزالة الصورة')}
              </button>
            )}
          </div>
        </div>

        {uploading && (
          <div className="absolute inset-0 rounded-2xl bg-slate-950/50 flex items-center justify-center">
            <RefreshCw size={20} className="animate-spin text-emerald-400" />
          </div>
        )}
      </div>

      {error && (
        <p className="mt-2 text-[11px] text-red-400 flex items-center gap-1.5" role="alert">
          <AlertCircle size={12} className="shrink-0" /> {error}
        </p>
      )}
    </div>
  );
}

// ─── Mobile Product Card ──────────────────────────────────────────────────────

interface MobileProductCardProps {
  p: Product;
  selected: boolean;
  onToggle: (id: number) => void;
  onEdit: (p: Product) => void;
  onDelete: (id: number) => void;
  t: (en: string, ar: string) => string;
}

function MobileProductCard({ p, selected, onToggle, onEdit, onDelete, t }: MobileProductCardProps) {
  const { readOnly: cardReadOnly } = useAuth() as { readOnly?: boolean };
  const cardRoHide = cardReadOnly ? ({ display: 'none' } as const) : undefined;
  const status = getStatus(p.quantity);
  const qtyColor = status === 'in_stock' ? 'text-emerald-400' : status === 'low_stock' ? 'text-amber-400' : 'text-red-400';

  return (
    <div className={`bg-slate-900 rounded-xl border transition-colors overflow-hidden ${selected ? 'border-emerald-500/50' : 'border-slate-800'}`}>
      <div className="relative w-full aspect-square">
        <ProductThumb
          src={p.product_image_url}
          alt={p.product_name}
          sizeCls="w-full h-full"
          iconSize={36}
          roundedCls="rounded-none"
          t={t}
        />
        <input
          type="checkbox"
          className="absolute top-2 left-2 accent-emerald-500 cursor-pointer w-4 h-4 shrink-0"
          checked={selected}
          onChange={() => onToggle(p.id)}
          aria-label={t(`Select ${p.product_name}`, `تحديد ${p.product_name}`)}
        />
        <div className="absolute top-2 right-2">
          <StockBadge quantity={p.quantity} t={t} />
        </div>
      </div>

      <div className="p-3 pb-2">
        <span className="text-white font-bold text-sm leading-tight block">{p.product_name}</span>
        <div className="flex items-center gap-1.5 mt-1">
          <span className="font-mono text-[10px] text-slate-400 bg-slate-800 px-1.5 py-0.5 rounded leading-none">{p.product_code}</span>
          <CopyButton text={p.product_code} />
          {p.shelf_location && <span className="font-mono text-[10px] text-sky-300 bg-sky-500/10 border border-sky-500/20 px-1.5 py-0.5 rounded leading-none [direction:ltr]" data-testid="inv-card-shelf">{p.shelf_location}</span>}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 px-3 py-2.5 border-t border-slate-800/60">
        <div>
          <div className="text-[9px] text-slate-600 uppercase tracking-wider mb-0.5">{t('Category', 'الصنف')}</div>
          <div className="text-slate-300 text-xs font-medium truncate">{p.brand || '—'}</div>
        </div>
        <div>
          <div className="text-[9px] text-slate-600 uppercase tracking-wider mb-0.5">{t('Details', 'التفاصيل')}</div>
          <div className="text-slate-300 text-xs uppercase truncate">{p.model || '—'}</div>
        </div>
        <div>
          <div className="text-[9px] text-slate-600 uppercase tracking-wider mb-0.5">{t('Quantity', 'الكمية')}</div>
          <div className={`text-sm font-black tabular-nums ${qtyColor}`}>{p.quantity}</div>
        </div>
        <div>
          <div className="text-[9px] text-slate-600 uppercase tracking-wider mb-0.5">{t('Unit Price', 'السعر')}</div>
          <div className="text-slate-100 text-xs font-bold tabular-nums">
            {p.price.toLocaleString(undefined, { minimumFractionDigits: 2 })}{' '}
            <span className="text-[9px] text-slate-500 font-normal">{curAr()}</span>
          </div>
        </div>
        <div className="col-span-2">
          <div className="text-[9px] text-slate-600 uppercase tracking-wider mb-0.5">{t('Visibility', 'نطاق الظهور')}</div>
          <VisibilityBadge scope={p.visibility_scope} t={t} />
        </div>
      </div>

      <div className="flex items-center justify-end gap-1 px-3 py-2 border-t border-slate-800/60">
        <button
          style={cardRoHide}
          onClick={() => onEdit(p)}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-slate-400 hover:text-emerald-400 hover:bg-emerald-500/10 transition-all text-xs font-bold"
          aria-label={t(`Edit ${p.product_name}`, `تعديل ${p.product_name}`)}
        >
          <Edit2 size={13} /> {t('Edit', 'تعديل')}
        </button>
        <button
          style={cardRoHide}
          onClick={() => onDelete(p.id)}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-slate-400 hover:text-red-400 hover:bg-red-500/10 transition-all text-xs font-bold"
          aria-label={t(`Delete ${p.product_name}`, `حذف ${p.product_name}`)}
        >
          <Trash2 size={13} /> {t('Delete', 'حذف')}
        </button>
      </div>
    </div>
  );
}

// ─── Grid card (side-by-side view, like POS) ─────────────────────────────────

function InventoryGridCard({ p, selected, onToggle, onEdit, onDelete, t }: MobileProductCardProps) {
  const { readOnly: ro } = useAuth() as { readOnly?: boolean };
  const status = getStatus(p.quantity);
  const qtyColor = status === 'in_stock' ? 'text-emerald-400' : status === 'low_stock' ? 'text-amber-400' : 'text-red-400';
  return (
    <div data-testid="inv-grid-card" className={`bg-slate-900 border rounded-xl overflow-hidden transition-colors flex flex-col ${selected ? 'border-emerald-500/60' : 'border-slate-800 hover:border-slate-600'}`}>
      <div className="flex">
        <div className="relative w-16 h-16 shrink-0 bg-slate-950">
          <ProductThumb src={p.product_image_url} alt={p.product_name} sizeCls="w-full h-full" iconSize={20} roundedCls="rounded-none" t={t} />
          <input type="checkbox" className="absolute top-1 start-1 accent-emerald-500 cursor-pointer w-3.5 h-3.5" checked={selected} onChange={() => onToggle(p.id)} aria-label={t(`Select ${p.product_name}`, `تحديد ${p.product_name}`)} />
        </div>
        <div className="p-2 min-w-0 flex-1">
          <div className="text-[11px] font-bold text-slate-100 line-clamp-2 leading-tight">{p.product_name}</div>
          <div className="text-[9px] text-slate-500 truncate [direction:ltr] text-start">{p.product_code}{p.brand ? ` · ${p.brand}` : ''}</div>
          {p.shelf_location && <div className="mt-0.5 inline-block font-mono text-[9px] text-sky-300 bg-sky-500/10 border border-sky-500/20 rounded px-1 [direction:ltr]" data-testid="inv-grid-shelf">{p.shelf_location}</div>}
        </div>
      </div>
      <div className="flex items-center justify-between px-2 pb-1.5 mt-auto">
        <span className="text-sm font-black text-slate-100 font-mono [direction:ltr] tabular-nums">{p.price.toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
        <span className={`text-sm font-black tabular-nums ${qtyColor}`}>{p.quantity}</span>
      </div>
      <div className="flex items-center justify-between gap-1 px-2 py-1 border-t border-slate-800/60">
        <StockBadge quantity={p.quantity} t={t} />
        {!ro && (
          <div className="flex items-center gap-0.5">
            <button onClick={() => onEdit(p)} className="p-1.5 rounded-lg text-slate-400 hover:text-emerald-400 hover:bg-emerald-500/10" aria-label={t(`Edit ${p.product_name}`, `تعديل ${p.product_name}`)}><Edit2 size={13} /></button>
            <button onClick={() => onDelete(p.id)} className="p-1.5 rounded-lg text-slate-400 hover:text-red-400 hover:bg-red-500/10" aria-label={t(`Delete ${p.product_name}`, `حذف ${p.product_name}`)}><Trash2 size={13} /></button>
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Main Component ───────────────────────────────────────────────────────────

export default function InventoryPage({ onNavigate }: { onNavigate?: (p: any) => void } = {}) {
  const { ownedShopId, user, branches, branchFilter, readOnly } = (useAuth() as any) ?? {};
  const roHide = readOnly ? ({ display: 'none' } as const) : undefined;
  const [showMovesReport, setShowMovesReport] = useState(false);
  const { t, isRTL }   = useLang();
  const [orgId, setOrgId] = useState<number | null>(null);
  useEffect(() => {
    let alive = true;
    (async () => {
      if (!ownedShopId) { setOrgId(null); return; }
      const o = await DB.getOrgForBranch(Number(ownedShopId));
      if (alive) setOrgId(o?.id ?? null);
    })();
    return () => { alive = false; };
  }, [ownedShopId]);

  // نشاط الشركة (نص حر) لاقتراح التصنيفات؛ فشل القراءة لا يمنع شيئاً (اقتراحات عامة)
  const [activityText, setActivityText] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    if (!orgId) { setActivityText(null); return; }
    (async () => {
      try {
        const { data } = await supabase.from("organizations").select("business_activity").eq("id", orgId).maybeSingle();
        if (alive) setActivityText(((data as { business_activity?: string | null } | null)?.business_activity ?? null) || null);
      } catch { if (alive) setActivityText(null); }
    })();
    return () => { alive = false; };
  }, [orgId]);

  // ── State ──────────────────────────────────────────────────────────────────
  const [products, setProducts]         = useState<Product[]>([]);
  const [loading, setLoading]           = useState(false);
  const [offlineAt, setOfflineAt]       = useState<number | null>(null);
  const [saving, setSaving]             = useState(false);
  const [importing, setImporting]       = useState(false);
  const [importProgress, setImportProgress] = useState<string | null>(null);
  const [error, setError]               = useState<string | null>(null);
  const [successMsg, setSuccessMsg]     = useState<string | null>(null);
  const [importSummary, setImportSummary] = useState<ImportSummary | null>(null);

  const [search, setSearch]             = useState('');
  const [filter, setFilter]             = useState<FilterStatus>('all');
  const [filterCategory, setFilterCategory] = useState<string>('');
  const [filterBrand, setFilterBrand]   = useState<string>('');
  const [filterWarehouse, setFilterWarehouse] = useState<string>('');
  const [filterBranch, setFilterBranch] = useState<string>('');   // عمود/فلتر «الفرع» (shop_id كنص) في وضع كل الفروع
  const [allBranches, setAllBranches]   = useState<boolean>(branchFilter == null && Array.isArray(branches) && branches.length > 1); // الافتراضي: كل الفروع إلا إذا فلتر المستخدم فرعًا        // عرض أصناف كل فروع المجموعة معًا
  const [warehouses, setWarehouses]     = useState<DB.GLWarehouse[]>([]);
  const [showWhModal, setShowWhModal]   = useState(false);
  const reloadWarehouses = useCallback(async () => {
    if (orgId) setWarehouses(await DB.fetchWarehouses(orgId));
  }, [orgId]);
  useEffect(() => { reloadWarehouses(); }, [reloadWarehouses]);
  // المستودع الرئيسي: المُعلَّم افتراضيًا، وإلا الوحيد إن وُجد مستودع واحد.
  const mainWarehouseId = useMemo(() => (warehouses.find(w => w.is_default) ?? (warehouses.length === 1 ? warehouses[0] : undefined))?.id ?? null, [warehouses]);
  const warehouseName = useCallback((id: number | null | undefined) => id == null ? '' : (warehouses.find(w => w.id === id)?.name ?? ''), [warehouses]);
  // كل فروع المجموعة التي يصل إليها المستخدم (للـ «كل الفروع» + عمود الفرع)
  const branchList = useMemo(() => (Array.isArray(branches) ? branches : []) as { id: number; name: string }[], [branches]);
  const branchIds  = useMemo(() => branchList.map(b => b.id), [branchList]);
  const branchName = useCallback((id: number | null | undefined) => {
    if (id == null) return '';
    return branchList.find(b => b.id === id)?.name ?? ('فرع ' + id);
  }, [branchList]);
  const [pageSize, setPageSize]         = useState<number>(PAGE_SIZE);
  const [sortKey, setSortKey]           = useState<SortKey>('default');
  const [sortDir, setSortDir]           = useState<'asc' | 'desc'>('asc');
  const [cols, setCols]                 = useState<ColVis>(loadCols);
  const [colsOpen, setColsOpen]         = useState(false);
  const [invView, setInvView]           = useState<InvView>(loadInvView);
  const chooseView = (v: InvView): void => { setInvView(v); try { localStorage.setItem('mihwar_inv_view', v); } catch { /* ignore */ } };
  const [page, setPage]                 = useState(1);
  const [selected, setSelected]         = useState<Set<number>>(new Set());
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [bulkWh, setBulkWh] = useState<string>('');
  const [bulkMoving, setBulkMoving] = useState(false);
  const [bulkEditOpen, setBulkEditOpen] = useState(false);
  const [qtyUpdateOpen, setQtyUpdateOpen] = useState(false);

  const [showModal, setShowModal]       = useState(false);
  const [editItem, setEditItem]         = useState<Product | null>(null);
  const [detailItem, setDetailItem]     = useState<Product | null>(null);
  const [attrRows, setAttrRows]         = useState<{ key: string; value: string }[]>([]);
  const [form, setForm]                 = useState<FormState>(EMPTY_FORM);
  const [formError, setFormError]       = useState<string | null>(null);
  const [priceSource, setPriceSource]   = useState<PriceSource>(null);
  const [draftBanner, setDraftBanner]   = useState<ProductDraft<FormState, { key: string; value: string }[]> | null>(null);
  const [online, setOnline]             = useState<boolean>(typeof navigator === 'undefined' ? true : navigator.onLine !== false);
  const nameRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const on = () => setOnline(true), off = () => setOnline(false);
    window.addEventListener('online', on); window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);
  const OFFLINE_WRITE = false; // يُفعَّل في حزمة العمل بلا إنترنت للمخزون
  const formOffline = OFFLINE_WRITE && !online;

  const [imageUploading, setImageUploading] = useState(false);
  const [imageError, setImageError]         = useState<string | null>(null);
  const [pendingImageFile, setPendingImageFile] = useState<File | null>(null);
  const [imageRemoved, setImageRemoved]     = useState(false);

  // ── Shop-level default profit margin ──────────────────────────────────────
  // Applied automatically to this shop's products when shown to a
  // different-shop ("purchase") viewer in the public marketplace.
  // Cost prices here in the inventory page are NEVER affected by this —
  // it only changes what a buyer from another shop sees.
  const [showMarginModal, setShowMarginModal] = useState(false);
  const [defaultMarginPercent, setDefaultMarginPercent] = useState<number>(0);
  const [marginInput, setMarginInput]         = useState('');
  const [marginSaving, setMarginSaving]       = useState(false);
  const [marginError, setMarginError]         = useState<string | null>(null);

  // ── Specific-shop product visibility ───────────────────────────────────────
  // When visibility_scope = 'specific', only these shops may see the product.
  const [groupShops, setGroupShops] = useState<ShopOption[]>([]);
  const [groupShopsLoading, setGroupShopsLoading] = useState(false);
  const [allowedShopIds, setAllowedShopIds] = useState<number[]>([]);
  const [allowedShopsLoading, setAllowedShopsLoading] = useState(false);

  const importRef = useRef<HTMLInputElement>(null);
  // يصبح false إن لم يكن عمود shelf_location موجودًا في القاعدة بعد (لا نكسر الشاشة)
  const shelfOkRef = useRef(true);
  const searchRef = useRef<HTMLInputElement>(null);

  const isSearching = search.trim().length > 0;

  // ── Database Actions ───────────────────────────────────────────────────────
  const fetchProducts = useCallback(async () => {
    // نطاق التحميل: فرع واحد (الافتراضي) أو كل فروع المجموعة عند تفعيل «كل الفروع»
    const scopeIds = allBranches && branchIds.length > 0 ? branchIds : null;
    console.log(`[MIHWAR fetchProducts] ▶ called — ownedShopId=${ownedShopId} — allBranches=${allBranches} — scope=${scopeIds ? scopeIds.join(',') : 'single'}`);
    if (!ownedShopId && !scopeIds) {
      console.warn('[MIHWAR fetchProducts] ✖ aborted — no shop scope');
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const countBase = supabase
        .from('products')
        .select('*', { count: 'exact', head: true });
      const { count: dbCount, error: countErr } = await (scopeIds
        ? countBase.in('shop_id', scopeIds)
        : countBase.eq('shop_id', ownedShopId));

      if (countErr) {
        console.error('[MIHWAR fetchProducts] COUNT query failed:', countErr.message, countErr);
      } else {
        console.log(`[MIHWAR fetchProducts] ── DB COUNT (ground truth): ${dbCount} ──`);
      }

      const allProducts: Product[] = [];
      let fetchFailed = false;
      const invCacheKey = cacheKey('inventory', scopeIds ? scopeIds.join(',') : ownedShopId);
      let from = 0;
      let keepFetching = true;
      let chunkIndex = 0;

      while (keepFetching) {
        const to = from + FETCH_CHUNK - 1;
        console.log(`[MIHWAR fetchProducts] chunk ${chunkIndex} — range(${from}, ${to})`);

        const runChunk = (withShelf: boolean) => {
          const selectCols: string = `id, product_code, product_name, brand, model, quantity, price, shop_id, visibility_scope, product_image_url, barcode, margin_percent, selling_price, category, min_quantity, reorder_level, max_quantity, attributes, warehouse_id${withShelf ? ", shelf_location" : ""}`;
          const chunkBase = supabase.from("products").select(selectCols);
          const chunkScoped = scopeIds ? chunkBase.in("shop_id", scopeIds) : chunkBase.eq("shop_id", ownedShopId);
          return chunkScoped.order("created_at", { ascending: false }).range(from, to);
        };
        const first = await runChunk(shelfOkRef.current);
        let chunk = first.data as unknown as Product[] | null;
        let fetchErr = first.error;
        if (fetchErr && shelfOkRef.current && /shelf_location/i.test(fetchErr.message)) {
          shelfOkRef.current = false; // العمود غير موجود بعد: أعد المحاولة بدونه
          const retry = await runChunk(false);
          chunk = retry.data as unknown as Product[] | null; fetchErr = retry.error;
        }

        if (fetchErr) {
          console.error(`[MIHWAR fetchProducts] ✖ chunk ${chunkIndex} error:`, fetchErr.message, fetchErr);
          // بلا إنترنت: اعرض آخر نسخة محفوظة (قراءة فقط) بدل شاشة فارغة
          const cached = await loadCache<Product[]>(invCacheKey);
          if (cached && isNetworkError(fetchErr)) {
            setProducts(cached.data); setPage(1); setOfflineAt(cached.savedAt); fetchFailed = true;
            break;
          }
          setError(fetchErr.message);
          break;
        }

        const chunkLen = chunk?.length ?? 0;
        allProducts.push(...(chunk ?? []));

        console.log(
          `[MIHWAR fetchProducts] chunk ${chunkIndex} received ${chunkLen} rows` +
          ` — running total: ${allProducts.length}` +
          (chunkLen < FETCH_CHUNK ? ' — ✔ last chunk' : ' — fetching next chunk…')
        );

        if (chunkLen < FETCH_CHUNK) {
          keepFetching = false;
        } else {
          from += FETCH_CHUNK;
          chunkIndex++;
        }
      }

      console.log(
        `[MIHWAR fetchProducts] ── FINAL LOADED: ${allProducts.length} rows` +
        ` | DB COUNT was: ${dbCount ?? 'n/a (count query failed)'}` +
        (dbCount !== null && dbCount !== undefined && allProducts.length !== dbCount
          ? ` ← ⚠ MISMATCH — pagination bug or RLS returning different sets`
          : ` ← ✔ match`)
      );

      if (!fetchFailed) {
        setProducts(allProducts);
        setPage(1);
        setOfflineAt(null);
        void saveCache(invCacheKey, allProducts);
      }

      console.log(`[MIHWAR fetchProducts] setProducts(${allProducts.length} items) called`);

    } finally {
      setLoading(false);
    }
  }, [ownedShopId, allBranches, branchIds]);

  useEffect(() => { fetchProducts(); }, [fetchProducts]);

  useEffect(() => {
    console.log(`[MIHWAR STATE] products.length updated → ${products.length}`);
  }, [products]);

  // ── Load shops belonging to the current shop's group ───────────────────────
  // We intentionally read the shop row first and then filter the shop list in
  // memory so this page remains compatible with the existing schema whether
  // the group key is exposed as group_id or organization_group_id.
  const fetchGroupShops = useCallback(async () => {
    if (!ownedShopId) {
      setGroupShops([]);
      return;
    }

    setGroupShopsLoading(true);
    try {
      const { data: currentShop, error: currentShopErr } = await supabase
        .from('shops')
        .select('*')
        .eq('id', ownedShopId)
        .maybeSingle();

      if (currentShopErr) throw currentShopErr;

      const current = (currentShop ?? {}) as Record<string, unknown>;
      const currentGroupId =
        current.group_id ??
        current.organization_group_id ??
        current.groupId ??
        null;
      const currentOrganizationId =
        current.organization_id ??
        current.organizationId ??
        null;

      const { data: shops, error: shopsErr } = await supabase
        .from('shops')
        .select('*')
        .order('id', { ascending: true });

      if (shopsErr) throw shopsErr;

      const visibleShops = (shops ?? [])
        .map(row => row as Record<string, unknown>)
        .filter(shop => {
          const shopId = Number(shop.id);
          if (!Number.isFinite(shopId)) return false;

          const shopGroupId =
            shop.group_id ??
            shop.organization_group_id ??
            shop.groupId ??
            null;

          // If both shops expose a group id, enforce the same group strictly.
          if (currentGroupId != null && shopGroupId != null) {
            return String(shopGroupId) === String(currentGroupId);
          }

          // Backward-compatible fallback for installations where group_id is
          // not populated: organization_id acts as the existing group boundary.
          const shopOrganizationId =
            shop.organization_id ??
            shop.organizationId ??
            null;

          if (currentOrganizationId != null && shopOrganizationId != null) {
            return String(shopOrganizationId) === String(currentOrganizationId);
          }

          // Never expose unrelated shops if neither grouping key is available.
          return shopId === ownedShopId;
        })
        .map(shop => ({
          id: Number(shop.id),
          name: String(
            shop.shop_name ??
            shop.name ??
            shop.title ??
            `Shop ${shop.id}`
          ),
        }));

      setGroupShops(visibleShops);
    } catch (e: any) {
      console.error('[MIHWAR visibility] Failed to load group shops:', e);
      setGroupShops([]);
      setError(
        t(
          'Failed to load group branches.',
          'فشل تحميل فروع المجموعة.'
        )
      );
    } finally {
      setGroupShopsLoading(false);
    }
  }, [ownedShopId, t]);

  useEffect(() => {
    fetchGroupShops();
  }, [fetchGroupShops]);

  // ── Fetch the shop's current default margin percentage ────────────────────
  const fetchDefaultMargin = useCallback(async () => {
    if (!ownedShopId) return;
    const { data, error: fetchErr } = await supabase
      .from('shops')
      .select('default_margin_percent')
      .eq('id', ownedShopId)
      .single();
    if (fetchErr) {
      console.error('[MIHWAR fetchDefaultMargin] error:', fetchErr.message);
      return;
    }
    const val = Number(data?.default_margin_percent ?? 0);
    setDefaultMarginPercent(Number.isFinite(val) ? val : 0);
  }, [ownedShopId]);

  useEffect(() => { fetchDefaultMargin(); }, [fetchDefaultMargin]);

  const openMarginModal = useCallback(() => {
    if (readOnly) return;
    setMarginInput(String(defaultMarginPercent));
    setMarginError(null);
    setShowMarginModal(true);
  }, [defaultMarginPercent]);

  const closeMarginModal = useCallback(() => setShowMarginModal(false), []);

  const handleSaveMargin = useCallback(async () => {
    if (readOnly) return;
    const parsed = Number(marginInput);
    if (marginInput.trim() === '' || !Number.isFinite(parsed) || parsed < 0) {
      setMarginError(t(
        'Enter a valid margin percentage (0 or greater).',
        'أدخل نسبة هامش صحيحة (0 أو أكبر).'
      ));
      return;
    }
    if (!ownedShopId) return;

    setMarginSaving(true);
    setMarginError(null);
    try {
      const { error: updateErr } = await supabase
        .from('shops')
        .update({ default_margin_percent: parsed })
        .eq('id', ownedShopId);
      if (updateErr) throw updateErr;

      setDefaultMarginPercent(parsed);
      setShowMarginModal(false);
      showSuccess(t('Margin updated ✓', 'تم تحديث الهامش ✓'));
    } catch (e: any) {
      setMarginError(e?.message ?? t('Failed to update margin', 'فشل تحديث الهامش'));
    } finally {
      setMarginSaving(false);
    }
  }, [marginInput, ownedShopId, t]);

  // ── Product image upload ──────────────────────────────────────────────────
  // Filename pattern required: shopId-productId-timestamp.ext
  // Because `productId` does not exist yet for a brand-new product until
  // after the initial insert, the upload step always runs AFTER the
  // products-table write that obtains a real id (see handleSave below),
  // then a second lightweight update persists product_image_url onto
  // that same row. This keeps the row write and the image upload as two
  // separate, individually-retriable steps without changing the shape
  // of the existing insert/update payload contract.
  const uploadProductImage = useCallback(async (file: File, shopId: number, productId: number): Promise<string> => {
    const ext      = getFileExtension(file);
    const fileName = `${shopId}-${productId}-${Date.now()}.${ext}`;

    const { error: uploadErr } = await supabase.storage
      .from(PRODUCT_IMAGES_BUCKET)
      .upload(fileName, file, { cacheControl: '3600', upsert: true });

    if (uploadErr) throw uploadErr;

    const { data: publicUrlData } = supabase.storage
      .from(PRODUCT_IMAGES_BUCKET)
      .getPublicUrl(fileName);

    return publicUrlData.publicUrl;
  }, []);

  const handleSave = async (another = false) => {
    if (readOnly) return;
    if (!form.product_code || !form.product_name || !form.quantity) {
      setFormError(t('Required fields missing', 'الحقول المطلوبة ناقصة'));
      return;
    }
    if (dupCode) {
      setFormError(t('This code is already used by another item.', 'هذا الكود مستخدم لصنف آخر.'));
      return;
    }

    let parsedMargin: number | null = null;
    if (form.margin_percent.trim() !== '') {
      const m = Number(form.margin_percent);
      if (!Number.isFinite(m) || m < 0) {
        setFormError(t(
          'Product margin must be a valid percentage (0 or greater).',
          'هامش المنتج يجب أن يكون نسبة صحيحة (0 أو أكبر).'
        ));
        return;
      }
      parsedMargin = m;
    }

    let parsedSellingPrice: number | null = null;
    if (form.selling_price.trim() !== '') {
      const sp = Number(form.selling_price);
      if (!Number.isFinite(sp) || sp < 0) {
        setFormError(t(
          'Selling price must be a valid positive number.',
          'سعر البيع يجب أن يكون رقماً صحيحاً موجباً.'
        ));
        return;
      }
      parsedSellingPrice = sp;
    }

    if (safeVisibilityScope(form.visibility_scope) === 'specific' && allowedShopIds.length === 0) {
      setFormError(t(
        'Select at least one branch for Specific Shops visibility.',
        'اختر فرعًا واحدًا على الأقل عند تحديد الظهور لفروع محددة.'
      ));
      return;
    }

    const validAllowedShopIds = Array.from(
      new Set(
        allowedShopIds
          .map(Number)
          .filter(id => groupShops.some(shop => shop.id === id))
      )
    );

    if (safeVisibilityScope(form.visibility_scope) === 'specific' && validAllowedShopIds.length === 0) {
      setFormError(t(
        'The selected branches are not valid members of this group.',
        'الفروع المحددة ليست فروعًا صالحة داخل هذه المجموعة.'
      ));
      return;
    }

    setSaving(true);
    try {
      const basePayload = {
        product_code:      form.product_code,
        product_name:        form.product_name,
        brand:            form.brand,
        model:            form.model,
        quantity:         Number(form.quantity),
        price:            Number(form.price),
        shop_id:          targetShopOf(editItem?.shop_id, ownedShopId),
        visibility_scope: safeVisibilityScope(form.visibility_scope),
        margin_percent:   parsedMargin,
        selling_price:    parsedSellingPrice,
        category:         form.category.trim() || null,
        min_quantity:     form.min_quantity === '' ? null : Number(form.min_quantity),
        reorder_level:    form.reorder_level === '' ? null : Number(form.reorder_level),
        max_quantity:     form.max_quantity === '' ? null : Number(form.max_quantity),
        attributes:       { ...Object.fromEntries(attrRows.filter(r => r.key.trim() !== '' && r.key.trim() !== 'unit').map(r => [r.key.trim(), r.value])), ...(form.unit.trim() ? { unit: form.unit.trim() } : {}) },
        warehouse_id:     form.warehouse_id === '' ? null : Number(form.warehouse_id),
        ...(shelfOkRef.current ? { shelf_location: form.shelf_location.trim() || null } : {}),
      };

      let productId: number;

      if (editItem) {
        const { error: updateErr } = await supabase.from('products').update(basePayload).eq('id', editItem.id);
        if (updateErr) throw updateErr;
        productId = editItem.id;
        // سجل تغيّر الأسعار اليدوي
        if (orgId) {
          const oldCost = Number(editItem.price) || 0;
          const newCost = Number(form.price) || 0;
          const oldSell = editItem.selling_price != null ? Number(editItem.selling_price) : null;
          try { await DB.logPriceChange(orgId, { product_id: productId, old_cost: oldCost, new_cost: newCost, old_selling: oldSell, new_selling: parsedSellingPrice, source: 'manual', user_id: user?.id ?? null }); } catch (e) { console.error(e); }
        }
      } else {
        const { data: inserted, error: insertErr } = await supabase
          .from('products')
          .insert(basePayload)
          .select('id')
          .single();
        if (insertErr) throw insertErr;
        productId = inserted.id;
      }

      // Resolve final image URL for this product, independent of the
      // row write above: upload a newly-picked file, clear it if the
      // user removed the image, or keep the existing URL untouched.
      let finalImageUrl: string | null = editItem?.product_image_url ?? null;

      if (pendingImageFile && ownedShopId != null) {
        setImageUploading(true);
        try {
          finalImageUrl = await uploadProductImage(pendingImageFile, ownedShopId, productId);
        } finally {
          setImageUploading(false);
        }
      } else if (imageRemoved) {
        finalImageUrl = null;
      }

      if (finalImageUrl !== (editItem?.product_image_url ?? null) || pendingImageFile || imageRemoved) {
        const { error: imgUpdateErr } = await supabase
          .from('products')
          .update({ product_image_url: finalImageUrl })
          .eq('id', productId);
        if (imgUpdateErr) throw imgUpdateErr;
      }

      // Keep the selected-shop relation synchronized with the product scope.
      // Non-specific scopes must not retain stale selected-shop rows.
      const { error: deleteVisibilityErr } = await supabase
        .from('product_visibility_shops')
        .delete()
        .eq('product_id', productId);
      if (deleteVisibilityErr) throw deleteVisibilityErr;

      if (safeVisibilityScope(form.visibility_scope) === 'specific') {
        const visibilityRows = validAllowedShopIds.map(shop_id => ({
          product_id: productId,
          shop_id,
        }));

        const { error: insertVisibilityErr } = await supabase
          .from('product_visibility_shops')
          .insert(visibilityRows);

        if (insertVisibilityErr) throw insertVisibilityErr;
      }

      showSuccess(editItem ? t('Updated ✓', 'تم التعديل ✓') : t('Added ✓', 'تمت الإضافة ✓'));
      if (!editItem) clearProductDraft(localStorage, draftKey);
      if (another && !editItem) {
        // حفظ وإضافة آخر: نُبقي المستودع والتصنيف والظهور والوحدة ونفرّغ الباقي
        setForm({ ...EMPTY_FORM, warehouse_id: form.warehouse_id, category: form.category, visibility_scope: form.visibility_scope, unit: form.unit });
        setAttrRows([]); setPendingImageFile(null); setImageRemoved(false); setPriceSource(null); setFormError(null);
        window.setTimeout(() => nameRef.current?.focus(), 50);
      } else {
        closeModal();
      }
      fetchProducts();
    } catch (e: any) {
      setFormError(e.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: number) => {
    if (readOnly) return;
    if (!await confirmAsync(t('Delete item?', 'حذف المنتج؟'))) return;
    const { error } = await supabase.from('products').delete().eq('id', id);
    if (!error) { fetchProducts(); showSuccess(t('Deleted', 'تم الحذف')); }
  };

  // ── Image picker handlers (modal-scoped, applied on Save) ─────────────────
  const handleBulkAssignWarehouse = async () => {
    const ids = Array.from(selected);
    if (!ids.length || bulkWh === '') return;
    const target = bulkWh === 'none' ? null : Number(bulkWh);
    const nm = target == null ? t('No warehouse', 'بدون مستودع') : (warehouses.find(w => w.id === target)?.name ?? '');
    if (!await confirmAsync(t(`Assign ${ids.length} selected items to "${nm}"? Quantities and costs are not changed.`, `نقل ${ids.length} صنف محدد إلى «${nm}»؟ لا تتغير الكميات ولا التكلفة.`))) return;
    setBulkMoving(true);
    const r = await DB.assignProductsWarehouse(ids, target);
    setBulkMoving(false);
    setSelected(new Set()); setBulkWh('');
    await fetchProducts();
    if (r.failed === 0) { setSuccessMsg(t(`Updated ${r.done} items`, `تم تحديث مستودع ${r.done} صنف ✓`)); setTimeout(() => setSuccessMsg(null), 3000); }
    else setError(t(`Updated ${r.done}, failed ${r.failed}`, `تم ${r.done} وفشل ${r.failed} صنف (قد لا تملك صلاحية تعديلها).`));
  };

  const handleBulkDelete = useCallback(async () => {
    if (readOnly) return;
    const ids = Array.from(selected);
    if (ids.length === 0) return;
    if (!await confirmAsync(t(
      `Delete ${ids.length} selected products? This cannot be undone.`,
      `حذف ${ids.length} منتج محدد؟ لا يمكن التراجع.`
    ))) return;

    setBulkDeleting(true);
    let deleted = 0;
    const failed: number[] = [];
    for (const id of ids) {
      const { error: delErr } = await supabase.from('products').delete().eq('id', id);
      if (delErr) failed.push(id); else deleted++;
    }
    setBulkDeleting(false);
    setSelected(new Set());
    await fetchProducts();

    if (failed.length === 0) {
      setSuccessMsg(t(`Deleted ${deleted} products`, `تم حذف ${deleted} منتج ✓`)); setTimeout(() => setSuccessMsg(null), 3000);
    } else {
      setError(t(
        `Deleted ${deleted}, failed ${failed.length} (used in orders).`,
        `تم حذف ${deleted}، وتعذّر حذف ${failed.length} (مستخدمين في طلبات).`
      ));
    }
  }, [selected, t, fetchProducts]);

  const handleImageFileSelected = useCallback((file: File) => {
    const result = validateImageFile(file, t);
    if (!result.ok) {
      setImageError(result.message);
      return;
    }
    setImageError(null);
    setPendingImageFile(file);
    setImageRemoved(false);
    const previewUrl = URL.createObjectURL(file);
    setForm(f => ({ ...f, product_image_url: previewUrl }));
  }, [t]);

  const handleImageRemove = useCallback(() => {
    setPendingImageFile(null);
    setImageRemoved(true);
    setImageError(null);
    setForm(f => ({ ...f, product_image_url: '' }));
  }, []);

  // ─── PRODUCTION IMPORT HANDLER ────────────────────────────────────────────
  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (readOnly) return;
    const file = e.target.files?.[0];
    if (!file) return;

    setImporting(true);
    setError(null);
    setImportSummary(null);
    setImportProgress(null);

    try {
      console.log(`[MIHWAR Import] ▶ File: "${file.name}"  Size: ${(file.size / 1024).toFixed(1)} KB`);
      // يدعم Excel (.xlsx/.xls) وCSV: الملف الناتج عن «تصدير Excel» يُعاد استيراده كما هو
      let allRows: string[][];
      if (/\.(xlsx|xls)$/i.test(file.name)) {
        const XLSX = await import('xlsx');
        const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
        const ws = wb.Sheets[wb.SheetNames[0]];
        const raw = ws ? (XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '', blankrows: false }) as unknown[][]) : [];
        allRows = raw.map((r) => r.map((c) => String(c ?? '').replace(/,/g, '').trim()));
      } else {
        allRows = parseCSV(await file.text());
      }

      console.log(`[MIHWAR Import] Total rows incl. header: ${allRows.length}`);

      if (allRows.length < 2) {
        throw new Error(t(
          'CSV file is empty or has no data rows.',
          'الملف فارغ أو لا يحتوي على صفوف بيانات.'
        ));
      }

      // Detect header to find optional column indices (visibility_scope,
      // barcode, product_image_url). All three are optional: if absent
      // from the header, import proceeds unaffected (no errors), and
      // those fields are simply left unset for every imported row.
      const headerRow = allRows[0].map(h => h.toLowerCase().trim());
      const visibilityColIndex = headerRow.findIndex(h => h === 'visibility_scope' || h === 'visibility' || h === 'نطاق الظهور');
      const barcodeColIndex    = headerRow.findIndex(h => h === 'barcode' || h === 'الباركود');
      const imageUrlColIndex   = headerRow.findIndex(h => h === 'product_image_url' || h === 'image_url');
      const shelfColIndex      = headerRow.findIndex(h => h === 'shelf_location' || h === 'shelf' || h === 'موقع الرف' || h === 'الرف');

      const dataRows = allRows.slice(1);
      console.log(
        `[MIHWAR Import] Data rows: ${dataRows.length}, visibility col index: ${visibilityColIndex}, ` +
        `barcode col index: ${barcodeColIndex}, image col index: ${imageUrlColIndex}`
      );

      type ValidRow = Omit<Product, 'id'>;
      const chk = checkImportRows(dataRows, { visibility: visibilityColIndex, barcode: barcodeColIndex, image: imageUrlColIndex, shelf: shelfColIndex });
      const validatedRows: ValidRow[] = chk.valid.map((r) => ({
        product_code: r.product_code, product_name: r.product_name, brand: r.brand, model: r.model, quantity: r.quantity, price: r.price,
        shop_id: ownedShopId!, visibility_scope: safeVisibilityScope(r.rawScope || undefined),
        barcode: r.barcode || undefined, product_image_url: r.imageUrl || undefined,
        ...(r.shelf && shelfOkRef.current ? { shelf_location: r.shelf } : {}),
      }));
      const importIssues = chk.issues;
      const skippedRows = importIssues.filter((i) => i.skipped).length;

      const validRows = validatedRows.length;
      console.log(`[MIHWAR Import] Valid: ${validRows}  Skipped: ${skippedRows}`);

      if (validRows === 0) {
        throw new Error(t(
          `No valid rows found. ${skippedRows} rows skipped due to missing or invalid data.`,
          `لم يتم العثور على صفوف صالحة. تم تخطي ${skippedRows} صف.`
        ));
      }

      setImportProgress(t('Loading existing inventory…', 'جاري تحميل المخزون الحالي…'));
      console.log(`[MIHWAR Import] Fetching existing product_codes for shop ${ownedShopId}…`);

      const existingMap = new Map<string, number>();
      const FETCH_PAGE  = 1000;
      let   fetchFrom   = 0;
      let   keepFetching = true;

      while (keepFetching) {
        const { data: chunk, error: fetchErr } = await supabase
          .from('products')
          .select('id, product_code')
          .eq('shop_id', ownedShopId!)
          .range(fetchFrom, fetchFrom + FETCH_PAGE - 1);

        if (fetchErr) {
          console.error('[MIHWAR Import] Failed to fetch existing products:', fetchErr);
          throw new Error(t(
            `Failed to load existing inventory: ${fetchErr.message}`,
            `فشل تحميل المخزون الحالي: ${fetchErr.message}`
          ));
        }

        (chunk ?? []).forEach(row => existingMap.set(row.product_code, row.id));

        if (!chunk || chunk.length < FETCH_PAGE) keepFetching = false;
        else fetchFrom += FETCH_PAGE;
      }

      console.log(`[MIHWAR Import] Existing products loaded: ${existingMap.size}`);

      const toInsert: ValidRow[]                          = [];
      const toUpdate: Array<ValidRow & { id: number }>   = [];

      for (const row of validatedRows) {
        const existingId = existingMap.get(row.product_code);
        if (existingId !== undefined) toUpdate.push({ ...row, id: existingId });
        else                          toInsert.push(row);
      }

      console.log(`[MIHWAR Import] Bucket — INSERT: ${toInsert.length}  UPDATE: ${toUpdate.length}`);

      let totalInserted = 0;
      let totalUpdated  = 0;

      if (toInsert.length > 0) {
        const insertBatches = Math.ceil(toInsert.length / BATCH_SIZE);
        console.log(`[MIHWAR Import] ▶ INSERT phase — ${toInsert.length} rows in ${insertBatches} batch(es)`);

        for (let bi = 0; bi < insertBatches; bi++) {
          const start  = bi * BATCH_SIZE;
          const end    = Math.min(start + BATCH_SIZE, toInsert.length);
          const batch  = toInsert.slice(start, end);
          const label  = `INSERT batch ${bi + 1}/${insertBatches}`;

          setImportProgress(t(
            `Inserting new products… (${bi + 1}/${insertBatches})`,
            `إضافة منتجات جديدة… (${bi + 1} من ${insertBatches})`
          ));
          console.log(`[MIHWAR Import]   ${label} — ${batch.length} rows`);

          const { error: insErr } = await supabase.from('products').insert(batch);

          if (insErr) {
            console.error(`[MIHWAR Import] ✖ ${label} FAILED:`, insErr);
            throw new Error(t(
              `${label} failed: ${insErr.message}`,
              `فشلت دفعة الإضافة ${bi + 1}: ${insErr.message}`
            ));
          }

          totalInserted += batch.length;
          console.log(`[MIHWAR Import]   ${label} ✔  cumulative inserted: ${totalInserted}`);
        }
      }

      if (toUpdate.length > 0) {
        const updateBatches = Math.ceil(toUpdate.length / BATCH_SIZE);
        console.log(`[MIHWAR Import] ▶ UPDATE phase — ${toUpdate.length} rows in ${updateBatches} batch(es)`);

        for (let bi = 0; bi < updateBatches; bi++) {
          const start = bi * BATCH_SIZE;
          const end   = Math.min(start + BATCH_SIZE, toUpdate.length);
          const batch = toUpdate.slice(start, end);
          const label = `UPDATE batch ${bi + 1}/${updateBatches}`;

          setImportProgress(t(
            `Updating existing products… (${bi + 1}/${updateBatches})`,
            `تحديث المنتجات الموجودة… (${bi + 1} من ${updateBatches})`
          ));
          console.log(`[MIHWAR Import]   ${label} — ${batch.length} rows`);

          const results = await Promise.all(
            batch.map(row =>
              supabase
                .from('products')
                .update({
                  product_name:         row.product_name,
                  brand:             row.brand,
                  model:             row.model,
                  quantity:          row.quantity,
                  price:             row.price,
                  visibility_scope:  row.visibility_scope,
                  ...(row.barcode !== undefined ? { barcode: row.barcode } : {}),
                  ...(row.product_image_url !== undefined ? { product_image_url: row.product_image_url } : {}),
                  ...(row.shelf_location ? { shelf_location: row.shelf_location } : {}),
                })
                .eq('id', row.id)
                .eq('shop_id', ownedShopId!)
            )
          );

          const batchErrors = results
            .map((r, i) => r.error ? `Row id=${batch[i].id} (${batch[i].product_code}): ${r.error.message}` : null)
            .filter(Boolean);

          if (batchErrors.length > 0) {
            console.error(`[MIHWAR Import] ✖ ${label} — ${batchErrors.length} error(s):`, batchErrors);
            throw new Error(t(
              `${label} failed with ${batchErrors.length} error(s): ${batchErrors[0]}`,
              `فشلت دفعة التحديث ${bi + 1} بـ ${batchErrors.length} خطأ: ${batchErrors[0]}`
            ));
          }

          totalUpdated += batch.length;
          console.log(`[MIHWAR Import]   ${label} ✔  cumulative updated: ${totalUpdated}`);
        }
      }

      const summary: ImportSummary = {
        totalRows:      dataRows.length,
        validRows,
        skippedRows,
        inserted:       totalInserted,
        updated:        totalUpdated,
        totalProcessed: totalInserted + totalUpdated,
        issues: importIssues,
      };

      console.log('[MIHWAR Import] ✔ Complete. Summary:', summary);

      const { count: postImportCount, error: postCountErr } = await supabase
        .from('products')
        .select('*', { count: 'exact', head: true })
        .eq('shop_id', ownedShopId!);

      if (postCountErr) {
        console.error('[MIHWAR Import] post-import COUNT failed:', postCountErr.message);
      } else {
        console.log(
          `[MIHWAR Import] ── POST-IMPORT DB COUNT: ${postImportCount}` +
          ` | Expected from summary: ${summary.totalProcessed}` +
          (postImportCount === summary.totalProcessed
            ? ' ← ✔ DB matches import summary'
            : ` ← ⚠ MISMATCH — expected ${summary.totalProcessed}, got ${postImportCount}`)
        );
        console.log(
          postImportCount !== null && postImportCount !== undefined
            ? (postImportCount > 1000
              ? `[MIHWAR Import] ⚠ COUNT=${postImportCount} > 1000 — if dashboard shows 1000, the bug is in fetchProducts pagination`
              : `[MIHWAR Import] COUNT=${postImportCount} ≤ 1000 — if this is wrong, check DB writes or RLS SELECT policy`)
            : '[MIHWAR Import] COUNT is null — RLS may be blocking the count query entirely'
        );
      }

      setImportSummary(summary);
      setImportProgress(null);
      fetchProducts();

    } catch (err: any) {
      console.error('[MIHWAR Import] ✖ Fatal:', err);
      setError(err.message || t('Import failed unexpectedly.', 'فشل الاستيراد بشكل غير متوقع.'));
      setImportProgress(null);
    } finally {
      setImporting(false);
      if (importRef.current) importRef.current.value = '';
    }
  };

  // ── Derived Data ──────────────────────────────────────────────────────────
  const { filtered, counts, totals } = useMemo(() => {
    const q = search.toLowerCase().trim();
    let inStock = 0, lowStock = 0, outOfStock = 0, reorder = 0;
    let totalValue = 0, totalQty = 0;

    const allFiltered: Product[] = [];

    for (const p of products) {
      const s = getStatus(p.quantity);
      if (s === 'in_stock') inStock++;
      else if (s === 'low_stock') lowStock++;
      else outOfStock++;
      if (needsReorder(p)) reorder++;
      totalValue += p.quantity * p.price;
      totalQty   += p.quantity;

      const matchesFilter = filter === 'all' || (filter === 'reorder' ? needsReorder(p) : s === filter);
      const matchesCat   = !filterCategory || (p.category || '') === filterCategory;
      const matchesBrand = !filterBrand || (p.brand || '') === filterBrand;
      const matchesWh    = !filterWarehouse || (filterWarehouse === 'none' ? (p.warehouse_id == null) : String(p.warehouse_id ?? '') === filterWarehouse);
      const matchesBranch = !allBranches || !filterBranch || String(p.shop_id) === filterBranch;
      const matchesSearch = !q || smartMatch(q, p.product_code, p.product_name, p.brand, p.barcode, p.category, p.shelf_location);

      if (matchesFilter && matchesCat && matchesBrand && matchesWh && matchesBranch && matchesSearch) allFiltered.push(p);
    }

    return {
      filtered: allFiltered,
      counts: { all: products.length, in_stock: inStock, low_stock: lowStock, out_of_stock: outOfStock, reorder },
      totals: { value: totalValue, qty: totalQty },
    };
  }, [products, filter, search, filterCategory, filterBrand, filterWarehouse, allBranches, filterBranch]);

  // قوائم خيارات الفلاتر (من البيانات)
  const categoryOptions = useMemo(() => [...new Set(products.map(p => (p.category || '').trim()).filter(Boolean))].sort(), [products]);
  const brandOptions = useMemo(() => [...new Set(products.map(p => (p.brand || '').trim()).filter(Boolean))].sort(), [products]);

  const toggleSort = useCallback((key: SortKey) => {
    if (sortKey === key) setSortDir(d => (d === 'asc' ? 'desc' : 'asc'));
    else { setSortKey(key); setSortDir('asc'); }
    setPage(1);
  }, [sortKey]);

  const toggleCol = useCallback((key: keyof ColVis) => {
    setCols(prev => {
      const next = { ...prev, [key]: !prev[key] };
      try { localStorage.setItem('mihwar_inv_cols', JSON.stringify(next)); } catch { /* ignore */ }
      return next;
    });
  }, []);

  const sorted = useMemo(() => {
    if (sortKey === 'default') return filtered;
    const dir = sortDir === 'asc' ? 1 : -1;
    const val = (p: Product): number | string => {
      switch (sortKey) {
        case 'name':     return p.product_name?.toLowerCase() ?? '';
        case 'quantity': return p.quantity;
        case 'cost':     return p.price;
        case 'selling':  return effectiveSelling(p, defaultMarginPercent);
        case 'value':    return p.quantity * p.price;
        default:         return 0;
      }
    };
    return [...filtered].sort((a, b) => {
      const va = val(a), vb = val(b);
      if (typeof va === 'string' && typeof vb === 'string') return va.localeCompare(vb) * dir;
      return ((va as number) - (vb as number)) * dir;
    });
  }, [filtered, sortKey, sortDir, defaultMarginPercent]);

  const totalPages = Math.ceil(sorted.length / pageSize);
  const pageItems  = useMemo(
    () => sorted.slice((page - 1) * pageSize, page * pageSize),
    [sorted, page, pageSize]
  );

  // قيمة المخزون حسب التصنيف (أعلى 6)
  const categoryStats = useMemo(() => {
    const uncat = t('Uncategorized', 'غير مصنّف');
    const map = new Map<string, number>();
    for (const p of products) {
      const key = (p.category || p.brand || uncat).trim() || uncat;
      map.set(key, (map.get(key) || 0) + p.quantity * p.price);
    }
    return [...map.entries()].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value).slice(0, 6);
  }, [products, t]);

  // ── Helpers ────────────────────────────────────────────────────────────────
  const showSuccess = useCallback((msg: string) => {
    setSuccessMsg(msg);
    setTimeout(() => setSuccessMsg(null), 3000);
  }, []);

  // ── قيم مشتقة للنموذج ──
  const draftKey = productDraftKey(ownedShopId);
  const derivedSelling = useMemo(() => sellingFromMargin(form.price, form.margin_percent), [form.price, form.margin_percent]);
  const derivedMargin = useMemo(() => marginFromSelling(form.price, form.selling_price), [form.price, form.selling_price]);
  const profit = useMemo(() => profitInfo(form.price, form.selling_price, form.margin_percent), [form.price, form.selling_price, form.margin_percent]);
  const dupCode = useMemo(() => {
    return isDuplicateCode(products, form.product_code, editItem?.id, targetShopOf(editItem?.shop_id, ownedShopId));
  }, [form.product_code, products, editItem, ownedShopId]);
  // مسودة تلقائية للصنف الجديد أثناء الكتابة
  useEffect(() => {
    if (!showModal || editItem || draftBanner) return;
    if (!isMeaningful(form as unknown as Record<string, string>)) return;
    const h = window.setTimeout(() => { saveProductDraft(localStorage, draftKey, form, attrRows); }, 600);
    return () => window.clearTimeout(h);
  }, [showModal, editItem, form, attrRows, draftKey, draftBanner]);
  const restoreDraft = () => {
    if (!draftBanner) return;
    setForm({ ...EMPTY_FORM, ...draftBanner.form, product_image_url: '' });
    setAttrRows(draftBanner.attrs ?? []);
    setPriceSource(sourceOf(draftBanner.form.selling_price ?? '', draftBanner.form.margin_percent ?? ''));
    setDraftBanner(null);
  };
  const discardDraft = () => { clearProductDraft(localStorage, draftKey); setDraftBanner(null); };

  const openAdd = useCallback(() => {
    if (readOnly) return;
    setEditItem(null);
    setForm({ ...EMPTY_FORM, unit: '', warehouse_id: mainWarehouseId != null ? String(mainWarehouseId) : '' });
    setAttrRows([]);
    setAllowedShopIds([]);
    setFormError(null);
    setImageError(null);
    setPendingImageFile(null);
    setImageRemoved(false);
    setPriceSource(null);
    const d = loadProductDraft<FormState, { key: string; value: string }[]>(localStorage, productDraftKey(ownedShopId));
    setDraftBanner(d && isMeaningful(d.form as unknown as Record<string, string>) ? d : null);
    setShowModal(true);
  }, [mainWarehouseId, ownedShopId]);

  const openEdit = useCallback(async (p: Product) => {
    if (readOnly) return;
    setEditItem(p);
    setAttrRows(p.attributes && typeof p.attributes === 'object' ? Object.entries(p.attributes).filter(([k]) => k !== 'unit').map(([k, v]) => ({ key: k, value: String(v ?? '') })) : []);
    setForm({
      unit:               typeof p.attributes?.unit === 'string' ? p.attributes.unit : '',
      product_code:        p.product_code,
      product_name:          p.product_name,
      brand:              p.brand,
      model:              p.model,
      quantity:           String(p.quantity),
      price:              String(p.price),
      visibility_scope:   safeVisibilityScope(p.visibility_scope),
      product_image_url:  p.product_image_url ?? '',
      margin_percent:     p.margin_percent != null ? String(p.margin_percent) : '',
      selling_price:      p.selling_price != null ? String(p.selling_price) : '',
      category:           p.category ?? '',
      warehouse_id:       p.warehouse_id != null ? String(p.warehouse_id) : '',
      shelf_location:     p.shelf_location ?? '',
      min_quantity:       p.min_quantity != null ? String(p.min_quantity) : '',
      reorder_level:      p.reorder_level != null ? String(p.reorder_level) : '',
      max_quantity:       p.max_quantity != null ? String(p.max_quantity) : '',
    });
    setPriceSource(sourceOf(p.selling_price != null ? String(p.selling_price) : '', p.margin_percent != null ? String(p.margin_percent) : ''));
    setDraftBanner(null);
    setAllowedShopIds([]);
    setAllowedShopsLoading(true);
    setFormError(null);
    setImageError(null);
    setPendingImageFile(null);
    setImageRemoved(false);
    setShowModal(true);

    if (safeVisibilityScope(p.visibility_scope) === 'specific') {
      try {
        const { data, error: visibilityErr } = await supabase
          .from('product_visibility_shops')
          .select('shop_id')
          .eq('product_id', p.id);

        if (visibilityErr) throw visibilityErr;

        setAllowedShopIds(
          (data ?? [])
            .map(row => Number(row.shop_id))
            .filter(id => Number.isFinite(id))
        );
      } catch (e) {
        console.error('[MIHWAR visibility] Failed to load selected shops:', e);
        setFormError(t(
          'Failed to load selected branches.',
          'فشل تحميل الفروع المحددة.'
        ));
      } finally {
        setAllowedShopsLoading(false);
      }
    } else {
      setAllowedShopsLoading(false);
    }
  }, [t]);

  const closeModal = useCallback(() => setShowModal(false), []);

  const handleSearchChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    setSearch(e.target.value);
    setPage(1);
  }, []);

  const handleFilterChange = useCallback((s: FilterStatus) => {
    setFilter(s);
    setPage(1);
  }, []);

  // ── Excel Export — local xlsx package (lazy-loaded) ───────────────────────
  // The previous CDN dynamic import (jsdelivr) failed silently in the Vite
  // production build. The library is now imported from node_modules via a
  // dynamic import, so it stays out of the main bundle (lazy chunk) but is
  // bundled reliably and works offline (PWA). Requires: npm install xlsx
  const handleExportXLSX = useCallback(async () => {
    try {
      setError(null);
      const XLSX = await import('xlsx');

      const headers = [
        'كود المنتج', 'اسم المنتج', 'الصنف', 'التفاصيل',
        'الكمية', 'السعر', 'سعر البيع', 'نطاق الظهور', 'الباركود', 'موقع الرف',
      ];
      const rows = filtered.map(p => [
        p.product_code, p.product_name, p.brand, p.model,
        p.quantity, p.price, p.selling_price ?? '',
        safeVisibilityScope(p.visibility_scope), effectiveBarcode(p), p.shelf_location ?? '',
      ]);

      const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
      ws['!cols'] = [18, 35, 12, 12, 10, 10, 12, 15, 22, 14].map((w: number) => ({ wch: w }));

      const wb = XLSX.utils.book_new();
      // Open the workbook in right-to-left view (column A on the right)
      // so the Arabic sheet reads naturally in Excel.
      wb.Workbook = { Views: [{ RTL: true }] };
      XLSX.utils.book_append_sheet(wb, ws, 'المخزون');
      XLSX.writeFile(wb, `inventory_${new Date().toISOString().slice(0, 10)}.xlsx`);
    } catch (e: any) {
      console.error('[MIHWAR ExportXLSX] ✖ failed:', e);
      setError(t(
        `Excel export failed: ${e?.message ?? 'unknown error'}`,
        `فشل تصدير الإكسيل: ${e?.message ?? 'خطأ غير معروف'}`
      ));
    }
  }, [filtered, t]);

  // ── PDF Export — RTL print window (same approach as buildPrintHTML.ts) ────
  // Builds a complete, self-contained HTML document (RTL, Arabic, white
  // print theme) containing the currently-filtered inventory, opens it in
  // a new window and triggers the browser print dialog. The user picks
  // "Save as PDF" — the browser natively handles Arabic shaping, RTL
  // direction, fonts, repeating table headers and page numbering, so no
  // PDF library (and none of its Arabic-glyph problems) is involved.
  const handleExportPDF = useCallback(() => {
    const ar = isRTL; const dirv = ar ? 'rtl' : 'ltr'; const T = (en: string, a: string): string => (ar ? a : en);
    const visibilityLabelAr = (scope: VisibilityScope): string =>
      scope === 'public' ? T('Public market', 'السوق العام')
      : scope === 'group' ? T('Within the group', 'داخل المجموعة')
      : scope === 'specific' ? T('Specific branches', 'فروع محددة')
      : T('Within the branch', 'داخل الفرع');

    const now      = new Date();
    const dateStr  = now.toLocaleDateString(ar ? 'ar-SA' : 'en-GB', { year: 'numeric', month: 'long', day: 'numeric' });
    const timeStr  = now.toLocaleTimeString(ar ? 'ar-SA' : 'en-GB', { hour: '2-digit', minute: '2-digit' });
    const isoDate  = now.toISOString().slice(0, 10);

    const filteredValue = filtered.reduce((sum, p) => sum + p.quantity * p.price, 0);
    const filteredQty   = filtered.reduce((sum, p) => sum + p.quantity, 0);

    const fmtMoney = (n: number) =>
      n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

    const rowsHTML = filtered.map((p, i) => {
      const status = getStatus(p.quantity);
      const qtyCls = status === 'in_stock' ? 'ok' : status === 'low_stock' ? 'low' : 'out';
      return `
        <tr>
          <td class="c num">${i + 1}</td>
          <td class="mono">${escapeHTML(p.product_code)}</td>
          <td class="name">${escapeHTML(p.product_name)}</td>
          <td>${escapeHTML(p.brand || '—')}</td>
          <td>${escapeHTML(p.model || '—')}</td>
          <td class="c num ${qtyCls}">${p.quantity}</td>
          <td class="c num">${fmtMoney(p.price)}</td>
          <td class="c num">${p.selling_price != null ? fmtMoney(p.selling_price) : '—'}</td>
          <td class="c scope">${visibilityLabelAr(safeVisibilityScope(p.visibility_scope))}</td>
        </tr>`;
    }).join('');

    const html = `<!DOCTYPE html>
<html dir="${dirv}" lang="${ar ? 'ar' : 'en'}">
<head>
<meta charset="UTF-8">
<title>${T('Inventory report', 'تقرير المخزون')} — ${escapeHTML(isoDate)}</title>
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  html, body {
    direction: ${dirv};
    font-family: 'IBM Plex Sans Arabic', 'Segoe UI', Tahoma, Arial, sans-serif;
    background: #ffffff;
    color: #0f172a;
    font-size: 11px;
  }
  @page { size: A4 landscape; margin: 12mm; }

  .doc-header {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    border-bottom: 3px solid #059669;
    padding-bottom: 10px;
    margin-bottom: 12px;
  }
  .brand { display: flex; align-items: center; gap: 10px; }
  .brand-mark {
    width: 38px; height: 38px; border-radius: 9px;
    background: #0f172a; color: #10b981;
    display: flex; align-items: center; justify-content: center;
    font-weight: 900; font-size: 17px;
  }
  .brand-name { font-size: 17px; font-weight: 900; color: #0f172a; }
  .brand-sub  { font-size: 9px;  color: #64748b; letter-spacing: 2px; }
  .doc-title  { text-align: ${ar ? 'left' : 'right'}; }
  .doc-title h1 { font-size: 16px; font-weight: 900; color: #059669; }
  .doc-title .meta { font-size: 10px; color: #64748b; margin-top: 3px; }

  .kpis {
    display: flex; gap: 8px; margin-bottom: 12px;
  }
  .kpi {
    flex: 1;
    border: 1px solid #e2e8f0;
    border-radius: 8px;
    padding: 7px 10px;
    background: #f8fafc;
  }
  .kpi .lbl { font-size: 8.5px; color: #64748b; font-weight: 700; }
  .kpi .val { font-size: 13px; font-weight: 900; color: #0f172a; margin-top: 2px; }
  .kpi .val.green { color: #059669; }

  table {
    width: 100%;
    border-collapse: collapse;
    table-layout: fixed;
  }
  thead { display: table-header-group; }
  th {
    background: #0f172a;
    color: #ffffff;
    font-size: 9.5px;
    font-weight: 800;
    padding: 7px 6px;
    text-align: start;
    border: 1px solid #0f172a;
  }
  th.c { text-align: center; }
  td {
    padding: 5.5px 6px;
    border: 1px solid #e2e8f0;
    font-size: 10px;
    text-align: start;
    vertical-align: middle;
    word-wrap: break-word;
  }
  td.c    { text-align: center; }
  td.num  { font-variant-numeric: tabular-nums; direction: ltr; }
  td.mono { font-family: 'Courier New', monospace; font-size: 9px; direction: ltr; text-align: ${ar ? 'right' : 'left'}; }
  td.name { font-weight: 700; }
  td.scope{ font-size: 9px; color: #475569; }
  td.ok   { color: #059669; font-weight: 800; }
  td.low  { color: #d97706; font-weight: 800; }
  td.out  { color: #dc2626; font-weight: 800; }
  tbody tr:nth-child(even) td { background: #f8fafc; }
  tr { page-break-inside: avoid; }

  .col-idx   { width: 4%;  }
  .col-code  { width: 13%; }
  .col-name  { width: 27%; }
  .col-brand { width: 9%;  }
  .col-model { width: 9%;  }
  .col-qty   { width: 6%;  }
  .col-price { width: 9%;  }
  .col-sell  { width: 9%;  }
  .col-scope { width: 14%; }

  .doc-footer {
    margin-top: 14px;
    padding-top: 8px;
    border-top: 1px solid #e2e8f0;
    display: flex;
    justify-content: space-between;
    font-size: 9px;
    color: #94a3b8;
  }

  @media print {
    .no-print { display: none !important; }
  }
  .print-bar {
    position: sticky; top: 0;
    background: #0f172a; color: #fff;
    padding: 10px 16px; margin-bottom: 14px;
    display: flex; justify-content: space-between; align-items: center;
    border-radius: 8px;
  }
  .print-bar button {
    background: #059669; color: #fff; border: none;
    padding: 8px 22px; border-radius: 7px;
    font-family: inherit; font-size: 12px; font-weight: 800;
    cursor: pointer;
  }
</style>
</head>
<body>
  <div class="print-bar no-print">
    <span>${T('Inventory report preview — choose “Save as PDF” in the print dialog', 'معاينة تقرير المخزون — اختر «حفظ كـ PDF» من نافذة الطباعة')}</span>
    <button onclick="window.print()">🖨️ ${T('Print / Save PDF', 'طباعة / حفظ PDF')}</button>
  </div>

  <div class="doc-header">
    <div class="brand">
      <div class="brand-mark">${T('M', 'م')}</div>
      <div>
        <div class="brand-name">${T('Mihwar', 'محور')}</div>
        <div class="brand-sub">MIHWAR PLATFORM</div>
      </div>
    </div>
    <div class="doc-title">
      <h1>${T('Local inventory report', 'تقرير المخزون المحلي')}</h1>
      <div class="meta">${escapeHTML(dateStr)} — ${escapeHTML(timeStr)}</div>
    </div>
  </div>

  <div class="kpis">
    <div class="kpi"><div class="lbl">${T('Items in report', 'عدد الأصناف في التقرير')}</div><div class="val">${filtered.length.toLocaleString('en-US')}</div></div>
    <div class="kpi"><div class="lbl">${T('Total quantity', 'إجمالي الكمية')}</div><div class="val">${filteredQty.toLocaleString('en-US')}</div></div>
    <div class="kpi"><div class="lbl">${T('Total value (cost price)', 'إجمالي القيمة (سعر التكلفة)')}</div><div class="val green">${fmtMoney(filteredValue)} ${curAr()}</div></div>
  </div>

  <table>
    <colgroup>
      <col class="col-idx"><col class="col-code"><col class="col-name">
      <col class="col-brand"><col class="col-model"><col class="col-qty">
      <col class="col-price"><col class="col-sell"><col class="col-scope">
    </colgroup>
    <thead>
      <tr>
        <th class="c">#</th>
        <th>${T('Product code', 'كود المنتج')}</th>
        <th>${T('Product name', 'اسم المنتج')}</th>
        <th>${T('Brand', 'الصنف')}</th>
        <th>${T('Details', 'التفاصيل')}</th>
        <th class="c">${T('Qty', 'الكمية')}</th>
        <th class="c">${T('Price', 'السعر')} (${curAr()})</th>
        <th class="c">${T('Selling price', 'سعر البيع')} (${curAr()})</th>
        <th class="c">${T('Visibility', 'نطاق الظهور')}</th>
      </tr>
    </thead>
    <tbody>${rowsHTML}</tbody>
  </table>

  <div class="doc-footer">
    <span>${T('Mihwar platform', 'منصة محور')} — MIHWAR B2B Marketplace</span>
    <span>${T('Generated automatically from the local inventory page', 'تم إنشاء هذا التقرير آلياً من صفحة المخزون المحلي')}</span>
  </div>
</body>
</html>`;

    const win = window.open('', '_blank');
    if (!win) {
      setError(t(
        'Popup blocked — please allow popups for this site to export PDF.',
        'تم حظر النافذة المنبثقة — الرجاء السماح بالنوافذ المنبثقة لهذا الموقع لتصدير PDF.'
      ));
      return;
    }
    win.document.open();
    win.document.write(html);
    win.document.close();
    win.focus();
  }, [filtered, t, isRTL]);


  const toggleSelectAll = useCallback(() => {
    setSelected(prev => prev.size === pageItems.length ? new Set() : new Set(pageItems.map(p => p.id)));
  }, [pageItems]);

  const toggleSelectOne = useCallback((id: number) => {
    setSelected(prev => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }, []);

  // ── Visibility scope options ───────────────────────────────────────────────
  const visibilityOptions: { value: VisibilityScope; labelEn: string; labelAr: string; Icon: React.ElementType; cls: string }[] = [
    { value: 'public',   labelEn: 'Public Marketplace', labelAr: 'السوق العام',       Icon: Globe, cls: 'text-emerald-400 border-emerald-500/30 bg-emerald-500/5' },
    { value: 'group',    labelEn: 'Group Only',          labelAr: 'داخل المجموعة',    Icon: Users, cls: 'text-amber-400 border-amber-500/30 bg-amber-500/5' },
    { value: 'specific', labelEn: 'Selected Shops',      labelAr: 'فروع محددة',       Icon: Users, cls: 'text-violet-400 border-violet-500/30 bg-violet-500/5' },
    { value: 'private',  labelEn: 'Shop Only',           labelAr: 'داخل الفرع',       Icon: Lock,  cls: 'text-blue-400 border-blue-500/30 bg-blue-500/5' },
  ];

  // ── Shared pagination UI ──────────────────────────────────────────────────
  const PaginationControls = () => (
    <div className="flex items-center justify-between gap-3 p-4 border-t border-slate-800 bg-slate-950/20 flex-wrap">
      <div className="flex items-center gap-3">
        <span className="text-[11px] text-slate-500 font-medium">
          {t('Showing', 'عرض')} {filtered.length === 0 ? 0 : (page - 1) * pageSize + 1}–{Math.min(page * pageSize, filtered.length)} {t('of', 'من')} {filtered.length}
        </span>
        <select value={pageSize} onChange={e => { setPageSize(Number(e.target.value)); setPage(1); }} className="bg-slate-900 border border-slate-800 rounded-lg px-2 py-1 text-[11px] text-slate-300 focus:border-emerald-500 outline-none">
          {[12, 24, 50, 100].map(n => <option key={n} value={n}>{n} / {t('page', 'صفحة')}</option>)}
        </select>
      </div>
      {totalPages > 1 && (
      <div className="flex items-center gap-1" role="navigation" aria-label={t('Pagination', 'التنقل بين الصفحات')}>
        <button
          onClick={() => setPage(p => Math.max(1, p - 1))}
          disabled={page === 1}
          aria-label={t('Previous page', 'الصفحة السابقة')}
          className="p-1.5 rounded-lg border border-slate-800 text-slate-400 disabled:opacity-30 hover:bg-slate-800 transition-colors active:scale-90"
        >
          {isRTL ? <ChevronRight size={16} /> : <ChevronLeft size={16} />}
        </button>
        {Array.from({ length: Math.min(5, totalPages) }).map((_, i) => {
          const n = i + 1;
          return (
            <button
              key={n}
              onClick={() => setPage(n)}
              aria-label={t(`Page ${n}`, `صفحة ${n}`)}
              aria-current={page === n ? 'page' : undefined}
              className={`w-8 h-8 rounded-lg text-xs font-bold transition-all ${page === n ? 'bg-emerald-600 text-white shadow-lg' : 'text-slate-400 hover:bg-slate-800'}`}
            >
              {n}
            </button>
          );
        })}
        <button
          onClick={() => setPage(p => Math.min(totalPages, p + 1))}
          disabled={page === totalPages}
          aria-label={t('Next page', 'الصفحة التالية')}
          className="p-1.5 rounded-lg border border-slate-800 text-slate-400 disabled:opacity-30 hover:bg-slate-800 transition-colors active:scale-90"
        >
          {isRTL ? <ChevronLeft size={16} /> : <ChevronRight size={16} />}
        </button>
      </div>
      )}
    </div>
  );

  // ─────────────────────────────────────────────────────────────────────────
  return (
    <div className="w-full pb-10 px-4 sm:px-6 lg:px-8 animate-in fade-in duration-500" dir={isRTL ? 'rtl' : 'ltr'}>

      {/* ── Toast ── */}
      {successMsg && (
        <div className="fixed top-6 left-1/2 -translate-x-1/2 z-[100] bg-emerald-600 text-white px-4 py-2 rounded-lg shadow-2xl flex items-center gap-2 text-sm font-medium animate-bounce pointer-events-none">
          <Check size={16} /> {successMsg}
        </div>
      )}

      {/* ── Header ── */}
      <header className="flex items-center justify-between gap-4 py-5">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-black text-white tracking-tight flex items-center gap-2">
            <Package className="text-emerald-500 shrink-0" size={24} />
            <span className="truncate">{allBranches ? t('All Branches Inventory', 'مخزون كل الفروع') : t('Local Inventory', 'المخزون المحلي')}</span>
          </h1>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {branchList.length > 1 && (
            <div className="flex items-center rounded-xl border border-slate-800 bg-slate-900/50 p-0.5 text-xs font-bold">
              <button
                onClick={() => { setAllBranches(false); setFilterBranch(''); setPage(1); }}
                className={`px-3 py-1.5 rounded-lg transition-all ${!allBranches ? 'bg-emerald-600 text-white shadow' : 'text-slate-400 hover:text-white'}`}
              >
                {t('Current Branch', 'الفرع الحالي')}
              </button>
              <button
                onClick={() => { setAllBranches(true); setPage(1); }}
                className={`px-3 py-1.5 rounded-lg transition-all flex items-center gap-1.5 ${allBranches ? 'bg-emerald-600 text-white shadow' : 'text-slate-400 hover:text-white'}`}
              >
                <Boxes size={13} /> {t('All Branches', 'كل الفروع')}
                <span className={`px-1.5 py-0.5 rounded-md text-[10px] ${allBranches ? 'bg-white/20' : 'bg-slate-800'}`}>{branchList.length}</span>
              </button>
            </div>
          )}
          <button
            onClick={fetchProducts}
            className="p-2.5 rounded-xl border border-slate-800 bg-slate-900/50 text-slate-400 hover:text-white transition-all active:scale-95"
            aria-label={t('Refresh', 'تحديث')}
          >
            <RefreshCw size={18} className={loading ? 'animate-spin text-emerald-500' : ''} />
          </button>
        </div>
      </header>

      <div className="flex gap-4 items-start">

        <div className="flex-1 min-w-0">

      {/* ── Search ── */}
      <section className="mb-3 flex items-stretch gap-2">
        <div className="relative flex-1 min-w-0">
        <div className={`absolute inset-y-0 ${isRTL ? 'right-0 pr-4' : 'left-0 pl-4'} flex items-center pointer-events-none text-slate-500`}>
          <Search size={18} />
        </div>
        <input
          ref={searchRef}
          type="text"
          value={search}
          onChange={handleSearchChange}
          placeholder={t('Search by product code, name or category...', 'ابحث بكود المنتج، الاسم أو الصنف...')}
          className={`w-full bg-slate-900 border border-slate-800 rounded-2xl py-3.5 ${isRTL ? 'pr-11 pl-11' : 'pl-11 pr-11'} text-white focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500/50 transition-all placeholder:text-slate-600 shadow-sm text-sm sm:text-base`}
        />
        {search && (
          <button
            onClick={() => { setSearch(''); setPage(1); searchRef.current?.focus(); }}
            className={`absolute inset-y-0 ${isRTL ? 'left-0 pl-4' : 'right-0 pr-4'} flex items-center text-slate-500 hover:text-white transition-colors`}
            aria-label={t('Clear search', 'مسح البحث')}
          >
            <X size={18} />
          </button>
        )}
        </div>
          <div className="inline-flex items-stretch shrink-0 bg-slate-900 border border-slate-800 rounded-xl p-1" role="group" aria-label={t('View mode', 'طريقة العرض')}>
            <button type="button" onClick={() => chooseView('grid')} aria-pressed={invView === 'grid'} title={t('Cards (side by side)', 'بطاقات (جنب بعض)')} data-testid="inv-view-grid" className={`w-9 rounded-lg flex items-center justify-center ${invView === 'grid' ? 'bg-emerald-600 text-white' : 'text-slate-400 hover:text-white'}`}><LayoutGrid size={16} /></button>
            <button type="button" onClick={() => chooseView('list')} aria-pressed={invView === 'list'} title={t('List (stacked)', 'قائمة (تحت بعض)')} data-testid="inv-view-list" className={`w-9 rounded-lg flex items-center justify-center ${invView === 'list' ? 'bg-emerald-600 text-white' : 'text-slate-400 hover:text-white'}`}><List size={16} /></button>
          </div>
          <div className="hidden lg:flex items-stretch gap-1.5 shrink-0">
          <button onClick={openAdd} style={roHide} className="flex items-center gap-2 px-5 rounded-xl bg-emerald-600 text-white text-sm font-black hover:bg-emerald-500 shadow-lg active:scale-95 transition-all">
            <Plus size={17} /> {t('Add Product', 'إضافة صنف')}
          </button>
          <ActionMenu className="px-3" testId="inv-actions" groups={[
            { id: 'io', title: t('Import & Export', 'استيراد وتصدير'), items: [
              { id: 'import', label: t('Import Excel', 'استيراد Excel'), icon: <Upload size={15} />, hidden: readOnly, onSelect: () => importRef.current?.click() },
              { id: 'qty-update', label: t('Update Quantities (Excel)', 'تحديث الكميات (Excel)'), icon: <Upload size={15} />, hidden: readOnly, onSelect: () => setQtyUpdateOpen(true) },
              { id: 'template', label: t('Import Template', 'قالب الاستيراد'), icon: <Download size={15} />, onSelect: () => void downloadItemTemplate(isRTL ? 'ar' : 'en') },
              { id: 'export', label: t('Export Excel', 'تصدير Excel'), icon: <Download size={15} />, onSelect: handleExportXLSX },
              { id: 'print', label: t('Print List', 'طباعة قائمة الأصناف'), icon: <Printer size={15} />, onSelect: handleExportPDF },
            ] },
            { id: 'ops', title: t('Operations', 'عمليات المخزون'), items: [
              { id: 'count', label: t('Stock Count', 'الجرد المخزني'), icon: <ClipboardCheck size={15} />, onSelect: () => onNavigate?.('stock-adjustments') },
              { id: 'adjust', label: t('Adjustments', 'تسويات المخزون'), icon: <SlidersHorizontal size={15} />, onSelect: () => onNavigate?.('stock-adjustments') },
              { id: 'warehouses', label: t('Manage Warehouses', 'إدارة المستودعات'), icon: <Boxes size={15} />, onSelect: () => setShowWhModal(true) },
              { id: 'transfer', label: t('Branch Transfer', 'تحويل بين الفروع'), icon: <ArrowRightLeft size={15} />, onSelect: () => onNavigate?.('branch-transfer') },
            ] },
            { id: 'rep', title: t('Reports & Pricing', 'تقارير وتسعير'), items: [
              { id: 'moves', label: t('Movement Report', 'تقرير حركة المخزون'), icon: <LineChart size={15} />, onSelect: () => setShowMovesReport(true) },
              { id: 'margin', label: t('Profit Margin', 'هامش الربح'), icon: <Percent size={15} />, tone: 'amber', onSelect: openMarginModal },
            ] },
          ]} />
          </div>
      </section>

      {/* ── Filters ── */}
      <section className="flex items-center gap-2 overflow-x-auto pb-4 no-scrollbar" role="group" aria-label={t('Filter inventory', 'تصفية المخزون')}>
        <div className="flex items-center gap-1.5 px-2 py-1 text-slate-500 text-[10px] font-bold border-r border-slate-800 mr-1 uppercase tracking-widest shrink-0">
          <Filter size={12} /> {t('Filter', 'تصفية')}
        </div>
        {(['all', 'in_stock', 'low_stock', 'out_of_stock', 'reorder'] as FilterStatus[]).map(s => (
          <button
            key={s}
            onClick={() => handleFilterChange(s)}
            aria-pressed={filter === s}
            className={`px-4 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-all border ${
              filter === s
                ? 'bg-emerald-600 border-emerald-600 text-white shadow-lg'
                : 'bg-slate-900 border-slate-800 text-slate-400 hover:border-slate-600 hover:text-slate-200'
            }`}
          >
            {t(s.replace('_', ' '), s === 'all' ? 'الكل' : s === 'in_stock' ? 'متوفر' : s === 'low_stock' ? 'منخفض' : s === 'out_of_stock' ? 'نافد' : 'إعادة طلب')}
            <span className={`${isRTL ? 'mr-2' : 'ml-2'} px-1.5 py-0.5 rounded-md text-[10px] ${filter === s ? 'bg-white/20' : 'bg-slate-800'}`}>
              {counts[s]}
            </span>
          </button>
        ))}
        {categoryOptions.length > 0 && (
          <div className="shrink-0 min-w-[150px]"><SearchSelect<string> value={filterCategory} onChange={v => { setFilterCategory(String(v)); setPage(1); }} className="bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-300 flex items-center justify-between gap-2 text-start" emptyLabel={t('All Categories', 'كل التصنيفات')} testId="inv-f-category" options={categoryOptions.map(c => ({ value: c, label: c }))} /></div>
        )}
        {brandOptions.length > 0 && (
          <div className="shrink-0 min-w-[150px]"><SearchSelect<string> value={filterBrand} onChange={v => { setFilterBrand(String(v)); setPage(1); }} className="bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-300 flex items-center justify-between gap-2 text-start" emptyLabel={t('All Brands', 'كل العلامات')} testId="inv-f-brand" options={brandOptions.map(b => ({ value: b, label: b }))} /></div>
        )}
        {warehouses.length > 0 && (
          <div className="shrink-0 min-w-[150px]"><SearchSelect<string> value={filterWarehouse} onChange={v => { setFilterWarehouse(String(v)); setPage(1); }} className="bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-300 flex items-center justify-between gap-2 text-start" emptyLabel={t('All Warehouses', 'جميع المستودعات')} testId="inv-f-warehouse" options={[...warehouses.map(w => ({ value: String(w.id), label: w.name })), { value: 'none', label: t('No warehouse', 'بدون مستودع') }]} /></div>
        )}
        {allBranches && branchList.length > 0 && (
          <div className="shrink-0 min-w-[150px]"><SearchSelect<string> value={filterBranch} onChange={v => { setFilterBranch(String(v)); setPage(1); }} className="bg-slate-900 border border-emerald-800/60 rounded-xl px-3 py-2 text-xs text-emerald-300 flex items-center justify-between gap-2 text-start" emptyLabel={t('All Branches', 'كل الفروع')} testId="inv-f-branch" options={branchList.map(b => ({ value: String(b.id), label: b.name }))} /></div>
        )}
        {(filterCategory || filterBrand || filterWarehouse || filterBranch) && (
          <button onClick={() => { setFilterCategory(''); setFilterBrand(''); setFilterWarehouse(''); setFilterBranch(''); setPage(1); }} className="shrink-0 px-3 py-2 rounded-xl text-xs font-bold text-slate-400 hover:text-white border border-slate-800">{t('Clear', 'مسح')}</button>
        )}
      </section>

      {/* ── KPI Cards ── */}
      <section
        className={`mb-6 ${isSearching ? 'hidden md:block' : 'block'}`}
        aria-label={t('Inventory summary', 'ملخص المخزون')}
        aria-hidden={isSearching}
      >
        {/* Desktop: 6-column grid — الضغط على البطاقة يصفّي الجدول */}
        <div className="hidden md:grid md:grid-cols-6 gap-2.5">
          {[
            { label: t('Total Value', 'قيمة المخزون'), val: `${totals.value.toLocaleString()} ${curAr()}`, icon: DollarSign, color: 'text-emerald-400', fk: 'all' as FilterStatus },
            { label: t('Total Parts', 'إجمالي الأصناف'),  val: counts.all,          icon: Boxes,        color: 'text-blue-400',    fk: 'all' as FilterStatus },
            { label: t('In Stock', 'متوفر'),             val: counts.in_stock,     icon: PackageCheck, color: 'text-emerald-500', fk: 'in_stock' as FilterStatus },
            { label: t('Low Stock', 'منخفض'),            val: counts.low_stock,    icon: TrendingDown, color: 'text-amber-400',   fk: 'low_stock' as FilterStatus },
            { label: t('Out of Stock', 'نافد'),          val: counts.out_of_stock, icon: PackageX,     color: 'text-red-400',     fk: 'out_of_stock' as FilterStatus },
            { label: t('Needs Reorder', 'يحتاج إعادة طلب'), val: counts.reorder,   icon: AlertCircle,  color: 'text-orange-400',  fk: 'reorder' as FilterStatus },
          ].map((kpi, i) => (
            <button
              key={i}
              type="button"
              onClick={() => handleFilterChange(kpi.fk)}
              aria-pressed={filter === kpi.fk}
              className={`p-3 rounded-xl border bg-slate-900 flex flex-col justify-between min-h-[90px] text-right transition-all hover:border-slate-600 active:scale-[0.98] ${filter === kpi.fk ? 'border-emerald-500/60 ring-1 ring-emerald-500/30' : 'border-slate-800/60'}`}
            >
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider truncate mr-2">{kpi.label}</span>
                <kpi.icon size={12} className={`${kpi.color} shrink-0`} />
              </div>
              <div className={`text-xl font-black ${kpi.color} mt-0.5 truncate`}>{kpi.val}</div>
            </button>
          ))}
        </div>

        {/* Mobile: 2-column condensed grid */}
        <div className="grid grid-cols-2 gap-2 md:hidden">
          <div className="col-span-2 p-2.5 rounded-xl border border-slate-800/60 bg-slate-900 flex items-center justify-between min-h-[54px] hover:border-slate-700 transition-colors">
            <div className="flex flex-col">
              <span className="text-[9px] font-bold text-slate-500 uppercase tracking-wider">{t('Total Value', 'إجمالي القيمة')}</span>
              <span className="text-base font-black text-emerald-400 leading-tight">{totals.value.toLocaleString()} <span className="text-[10px] font-normal text-slate-500">{curAr()}</span></span>
            </div>
            <DollarSign size={16} className="text-emerald-400/60 shrink-0" />
          </div>
          <div className="p-2.5 rounded-xl border border-slate-800/60 bg-slate-900 flex flex-col justify-between min-h-[54px] hover:border-slate-700 transition-colors">
            <div className="flex items-center justify-between">
              <span className="text-[9px] font-bold text-slate-500 uppercase tracking-wider">{t('Total Parts', 'إجمالي القطع')}</span>
              <Boxes size={11} className="text-blue-400 shrink-0" />
            </div>
            <span className="text-lg font-black text-blue-400 leading-tight">{counts.all}</span>
          </div>
          <div className="p-2.5 rounded-xl border border-slate-800/60 bg-slate-900 flex flex-col justify-between min-h-[54px] hover:border-slate-700 transition-colors">
            <div className="flex items-center justify-between">
              <span className="text-[9px] font-bold text-slate-500 uppercase tracking-wider">{t('In Stock', 'متوفر')}</span>
              <PackageCheck size={11} className="text-emerald-500 shrink-0" />
            </div>
            <span className="text-lg font-black text-emerald-500 leading-tight">{counts.in_stock}</span>
          </div>
          <div className="p-2.5 rounded-xl border border-slate-800/60 bg-slate-900 flex flex-col justify-between min-h-[54px] hover:border-slate-700 transition-colors">
            <div className="flex items-center justify-between">
              <span className="text-[9px] font-bold text-slate-500 uppercase tracking-wider">{t('Low Stock', 'منخفض')}</span>
              <TrendingDown size={11} className="text-amber-400 shrink-0" />
            </div>
            <span className="text-lg font-black text-amber-400 leading-tight">{counts.low_stock}</span>
          </div>
          <div className="p-2.5 rounded-xl border border-slate-800/60 bg-slate-900 flex flex-col justify-between min-h-[54px] hover:border-slate-700 transition-colors">
            <div className="flex items-center justify-between">
              <span className="text-[9px] font-bold text-slate-500 uppercase tracking-wider">{t('Out of Stock', 'نفد')}</span>
              <PackageX size={11} className="text-red-400 shrink-0" />
            </div>
            <span className="text-lg font-black text-red-400 leading-tight">{counts.out_of_stock}</span>
          </div>
        </div>
      </section>

      {/* ── Visual summary (desktop) ── */}
      <div className="hidden lg:grid grid-cols-3 gap-4 mb-4">
        <div className="col-span-2"><CategoryBars data={categoryStats} t={t} /></div>
        <StatusDonut inStock={counts.in_stock} low={counts.low_stock} out={counts.out_of_stock} t={t} />
      </div>

      {/* ── Table Actions ── */}
      <input ref={importRef} type="file" accept=".xlsx,.xls,.csv" onChange={handleImport} className="hidden" aria-hidden="true" />
      <section
        className={`lg:hidden flex-col sm:flex-row items-center justify-between gap-3 mb-4 ${isSearching ? 'hidden md:flex' : 'flex'}`}
      >
        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <button
            style={roHide}
            onClick={() => importRef.current?.click()}
            disabled={importing}
            className="flex-1 sm:flex-none flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-slate-800 bg-slate-900 text-slate-300 text-xs font-bold hover:bg-slate-800 transition-colors disabled:opacity-50"
          >
            <Upload size={14} /> {importing ? t('Importing…', 'جاري الاستيراد…') : t('Import', 'استيراد')}
          </button>
          <div className="relative flex-1 sm:flex-none">
            <button
              onClick={() => setColsOpen(o => !o)}
              className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-slate-800 bg-slate-900 text-slate-300 text-xs font-bold hover:bg-slate-800 transition-colors"
              title={t('Customize columns', 'تخصيص الأعمدة')}
            >
              <SlidersHorizontal size={14} /> {t('Columns', 'الأعمدة')}
            </button>
            {colsOpen && (
              <>
                <div className="fixed inset-0 z-20" onClick={() => setColsOpen(false)} />
                <div className="absolute z-30 mt-2 left-0 w-48 bg-slate-900 border border-slate-700 rounded-xl shadow-2xl p-2">
                  {([
                    { k: 'image' as keyof ColVis,      label: t('Image', 'الصورة') },
                    { k: 'category' as keyof ColVis,   label: t('Category / Details', 'الصنف / التفاصيل') },
                    { k: 'warehouse' as keyof ColVis,  label: t('Warehouse', 'المستودع') },
                    { k: 'shelf' as keyof ColVis,      label: t('Shelf location', 'موقع الرف') },
                    { k: 'cost' as keyof ColVis,       label: t('Unit Cost', 'التكلفة') },
                    { k: 'selling' as keyof ColVis,    label: t('Selling Price', 'سعر البيع') },
                    { k: 'value' as keyof ColVis,      label: t('Stock Value', 'قيمة المخزون') },
                    { k: 'visibility' as keyof ColVis, label: t('Visibility', 'نطاق الظهور') },
                  ]).map(c => (
                    <label key={c.k} className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-slate-800 cursor-pointer text-xs text-slate-300">
                      <input type="checkbox" className="accent-emerald-500" checked={cols[c.k]} onChange={() => toggleCol(c.k)} />
                      {c.label}
                    </label>
                  ))}
                </div>
              </>
            )}
          </div>
          <ActionMenu className="px-3 py-2.5" testId="inv-actions-m" groups={[
            { id: 'io', title: t('Import & Export', 'استيراد وتصدير'), items: [
              { id: 'qty-update', label: t('Update Quantities (Excel)', 'تحديث الكميات (Excel)'), icon: <Upload size={15} />, hidden: readOnly, onSelect: () => setQtyUpdateOpen(true) },
              { id: 'template', label: t('Import Template', 'قالب الاستيراد'), icon: <Download size={15} />, onSelect: () => void downloadItemTemplate(isRTL ? 'ar' : 'en') },
              { id: 'export', label: t('Export Excel', 'تصدير Excel'), icon: <Download size={15} />, onSelect: handleExportXLSX },
              { id: 'pdf', label: t('Export PDF', 'تصدير PDF'), icon: <Printer size={15} />, onSelect: handleExportPDF },
            ] },
            { id: 'rep', title: t('Pricing', 'التسعير'), items: [
              { id: 'margin', label: t('Profit Margin', 'هامش الربح'), icon: <Percent size={15} />, tone: 'amber', hidden: readOnly, onSelect: openMarginModal },
            ] },
          ]} />
        </div>
        <button
          style={roHide}
          onClick={openAdd}
          className="w-full sm:w-auto flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-emerald-600 text-white text-sm font-black hover:bg-emerald-500 shadow-lg active:scale-95 transition-all"
        >
          <Plus size={18} /> {t('Add Product', 'إضافة منتج')}
        </button>
      </section>

      {/* ── Import Progress Banner ── */}
      {importProgress && (
        <div className="mb-4 p-3 rounded-xl bg-blue-500/10 border border-blue-500/20 text-blue-400 text-xs font-medium flex items-center gap-3" role="status" aria-live="polite">
          <RefreshCw size={14} className="animate-spin shrink-0" />
          {importProgress}
        </div>
      )}

      {/* ── Import Summary Banner ── */}
      {importSummary && (
        <div className="mb-6 p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/20" role="status" aria-live="polite">
          <div className="flex items-center justify-between mb-3">
            <span className="text-emerald-400 text-sm font-black flex items-center gap-2">
              <PackageCheck size={16} />
              {t('Import Complete', 'اكتمل الاستيراد')}
            </span>
            <button
              onClick={() => setImportSummary(null)}
              className="text-slate-500 hover:text-white transition-colors"
              aria-label={t('Dismiss', 'إغلاق')}
            >
              <X size={16} />
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              { label: t('New Products', 'منتجات جديدة'),     val: importSummary.inserted,       color: 'text-emerald-400' },
              { label: t('Updated Products', 'منتجات محدّثة'), val: importSummary.updated,         color: 'text-blue-400' },
              { label: t('Skipped Rows', 'صفوف مُتخطّاة'),    val: importSummary.skippedRows,     color: 'text-amber-400' },
              { label: t('Total Processed', 'إجمالي المعالجة'), val: importSummary.totalProcessed, color: 'text-white' },
            ].map((item, i) => (
              <div key={i} className="flex flex-col">
                <span className="text-[9px] text-slate-500 uppercase tracking-wider font-bold mb-0.5">{item.label}</span>
                <span className={`text-xl font-black tabular-nums ${item.color}`}>{item.val.toLocaleString()}</span>
              </div>
            ))}
          </div>
          {!!importSummary.issues?.length && (
            <details className="mt-3 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3" data-testid="import-issues" open={importSummary.issues.some((i) => i.skipped)}>
              <summary className="cursor-pointer text-sm font-bold text-amber-300">{t('Import check report', 'تقرير فحص الاستيراد')} ({importSummary.issues.length})</summary>
              <div className="mt-2 max-h-64 overflow-auto">
                <table className="w-full text-xs">
                  <thead><tr className="text-slate-400"><th className="text-start px-2 py-1">{t('Line', 'السطر')}</th><th className="text-start px-2 py-1">{t('Code', 'الكود')}</th><th className="text-start px-2 py-1">{t('Issue', 'الملاحظة')}</th></tr></thead>
                  <tbody>
                    {importSummary.issues.slice(0, 300).map((i, k) => (
                      <tr key={k} className="border-t border-slate-800">
                        <td className="px-2 py-1 tabular-nums" dir="ltr">{i.line}</td>
                        <td className="px-2 py-1 font-mono" dir="ltr">{i.code || '—'}</td>
                        <td className={`px-2 py-1 ${i.skipped ? 'text-red-300' : 'text-amber-300'}`}>{t(ISSUE_LABEL[i.kind].en, ISSUE_LABEL[i.kind].ar)}{i.kind === 'dup_code' && i.detail ? ` — ${t('first at line', 'الأول في السطر')} ${i.detail}` : ''}{!i.skipped ? '' : ` · ${t('skipped', 'تم التخطي')}`}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {importSummary.issues.length > 300 && <div className="mt-1 text-[11px] text-slate-500">{t('Showing the first 300 notes.', 'أول 300 ملاحظة فقط.')}</div>}
              </div>
            </details>
          )}
        </div>
      )}

      {/* ── MOBILE: card list ── */}
      <div className={invView === 'grid' ? 'hidden' : 'md:hidden'}>
        {loading ? (
          <div className="flex flex-col items-center justify-center py-16 text-slate-500 gap-3">
            <RefreshCw className="animate-spin" size={22} />
            <span className="text-sm">{t('Loading...', 'جاري التحميل...')}</span>
          </div>
        ) : pageItems.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 text-slate-600 gap-2">
            <Package size={28} className="opacity-40" />
            <span className="text-sm italic">{t('No inventory records found.', 'لا توجد سجلات مخزون.')}</span>
          </div>
        ) : (
          <>
            <div className="flex items-center gap-2 mb-3 px-0.5">
              <input
                type="checkbox"
                className="accent-emerald-500 rounded cursor-pointer"
                checked={selected.size === pageItems.length && pageItems.length > 0}
                onChange={toggleSelectAll}
                aria-label={t('Select all', 'تحديد الكل')}
              />
              <span className="text-[11px] text-slate-500">
                {selected.size > 0
                  ? `${selected.size} ${t('selected', 'محدد')}`
                  : t('Select all', 'تحديد الكل')}
              </span>
            </div>

            <div className="space-y-2">
              {pageItems.map(p => (
                <MobileProductCard
                  key={p.id}
                  p={p}
                  selected={selected.has(p.id)}
                  onToggle={toggleSelectOne}
                  onEdit={openEdit}
                  onDelete={handleDelete}
                  t={t}
                />
              ))}
            </div>

            {totalPages > 1 && (
              <div className="mt-4 rounded-xl border border-slate-800 overflow-hidden">
                <PaginationControls />
              </div>
            )}
          </>
        )}
      </div>

      {/* ── GRID: cards side by side (like POS) ── */}
      {invView === 'grid' && (
        <div data-testid="inv-grid" className="bg-slate-900/40 border border-slate-800 rounded-2xl p-3">
          {loading ? (
            <div className="flex flex-col items-center justify-center py-16 text-slate-500 gap-3">
              <RefreshCw className="animate-spin" size={22} />
              <span className="text-sm">{t('Loading...', 'جاري التحميل...')}</span>
            </div>
          ) : pageItems.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-slate-600 gap-2">
              <Package size={28} className="opacity-40" />
              <span className="text-sm italic">{t('No inventory records found.', 'لا توجد سجلات مخزون.')}</span>
            </div>
          ) : (
            <>
              <div className="flex items-center gap-2 mb-3 px-0.5">
                <input type="checkbox" className="accent-emerald-500 rounded cursor-pointer" checked={selected.size === pageItems.length && pageItems.length > 0} onChange={toggleSelectAll} aria-label={t('Select all', 'تحديد الكل')} />
                <span className="text-[11px] text-slate-500">{selected.size > 0 ? `${selected.size} ${t('selected', 'محدد')}` : t('Select all', 'تحديد الكل')}</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-5 gap-2.5">
                {pageItems.map(p => (
                  <InventoryGridCard key={p.id} p={p} selected={selected.has(p.id)} onToggle={toggleSelectOne} onEdit={openEdit} onDelete={handleDelete} t={t} />
                ))}
              </div>
              {totalPages > 1 && (
                <div className="mt-4 rounded-xl border border-slate-800 overflow-hidden"><PaginationControls /></div>
              )}
            </>
          )}
        </div>
      )}

      {/* ── DESKTOP: original table ── */}
      <div className={invView === 'grid' ? 'hidden' : 'hidden md:block bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-xl'}>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-right border-collapse min-w-[980px]" role="grid">
            <thead>
              <tr className="bg-slate-950/50 border-b border-slate-800">
                <th className="p-4 w-12 text-center" scope="col">
                  <input
                    type="checkbox"
                    className="accent-emerald-500 rounded cursor-pointer"
                    checked={selected.size === pageItems.length && pageItems.length > 0}
                    onChange={toggleSelectAll}
                    aria-label={t('Select all', 'تحديد الكل')}
                  />
                </th>
                {cols.image && <th scope="col" className="p-4 w-[64px] text-slate-500 font-bold uppercase text-[10px] tracking-widest">{t('Image', 'الصورة')}</th>}
                <SortHeader label={t('Product Details', 'تفاصيل المنتج')} k="name" sortKey={sortKey} sortDir={sortDir} onSort={toggleSort} />
                {cols.category && <th scope="col" className="p-4 text-slate-500 font-bold uppercase text-[10px] tracking-widest">{t('Category / Details', 'الصنف / التفاصيل')}</th>}
                {allBranches && <th scope="col" className="p-4 text-emerald-500/80 font-bold uppercase text-[10px] tracking-widest">{t('Branch', 'الفرع')}</th>}
                {cols.warehouse && <th scope="col" className="p-4 text-slate-500 font-bold uppercase text-[10px] tracking-widest">{t('Warehouse', 'المستودع')}</th>}
                {cols.shelf && <th scope="col" className="p-4 text-slate-500 font-bold uppercase text-[10px] tracking-widest">{t('Shelf', 'الرف')}</th>}
                <SortHeader label={t('Stock Level', 'المخزون')} k="quantity" sortKey={sortKey} sortDir={sortDir} onSort={toggleSort} />
                {cols.cost && <SortHeader label={t('Unit Cost', 'التكلفة')} k="cost" sortKey={sortKey} sortDir={sortDir} onSort={toggleSort} />}
                {cols.selling && <SortHeader label={t('Selling Price', 'سعر البيع')} k="selling" sortKey={sortKey} sortDir={sortDir} onSort={toggleSort} />}
                {cols.value && <SortHeader label={t('Stock Value', 'قيمة المخزون')} k="value" sortKey={sortKey} sortDir={sortDir} onSort={toggleSort} />}
                {cols.visibility && <th scope="col" className="p-4 text-slate-500 font-bold uppercase text-[10px] tracking-widest">{t('Visibility', 'نطاق الظهور')}</th>}
                <th scope="col" className="p-4 text-slate-500 font-bold uppercase text-[10px] tracking-widest text-center">{t('Actions', 'إجراء')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/50">
              {loading ? (
                <tr>
                  <td colSpan={10} className="p-20 text-center text-slate-500">
                    <RefreshCw className="animate-spin mx-auto mb-4" />
                    {t('Loading...', 'جاري التحميل...')}
                  </td>
                </tr>
              ) : pageItems.length === 0 ? (
                <tr>
                  <td colSpan={10} className="p-20 text-center text-slate-600 italic">
                    {t('No inventory records found.', 'لا توجد سجلات مخزون.')}
                  </td>
                </tr>
              ) : pageItems.map(p => {
                const status = getStatus(p.quantity);
                const qtyColor = status === 'in_stock' ? 'text-emerald-500' : status === 'low_stock' ? 'text-amber-500' : 'text-red-500';
                return (
                  <tr key={p.id} className="hover:bg-slate-800/30 transition-colors group">
                    <td className="p-4 text-center">
                      <input
                        type="checkbox"
                        className="accent-emerald-500 cursor-pointer"
                        checked={selected.has(p.id)}
                        onChange={() => toggleSelectOne(p.id)}
                        aria-label={t(`Select ${p.product_name}`, `تحديد ${p.product_name}`)}
                      />
                    </td>
                    {cols.image && (
                    <td className="p-4">
                      <ProductThumb
                        src={p.product_image_url}
                        alt={p.product_name}
                        sizeCls="w-12 h-12"
                        iconSize={18}
                        roundedCls="rounded-lg"
                        t={t}
                      />
                    </td>
                    )}
                    <td className="p-4">
                      <div className="flex flex-col">
                        <button type="button" onClick={() => setDetailItem(p)} className="text-white font-bold text-sm mb-1 text-right hover:text-emerald-400 transition-colors">{p.product_name}</button>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-[10px] text-slate-400 bg-slate-800 px-1.5 py-0.5 rounded leading-none">{p.product_code}</span>
                          <CopyButton text={p.product_code} />
                        </div>
                      </div>
                    </td>
                    {cols.category && (
                    <td className="p-4 text-slate-300">
                      <div className="flex flex-col">
                        <span className="font-medium text-xs">{p.category || p.brand || '—'}</span>
                        <span className="text-[10px] text-slate-500 uppercase">{p.model || p.brand || '—'}</span>
                      </div>
                    </td>
                    )}
                    {allBranches && (
                    <td className="p-4">
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-300 bg-emerald-500/10 border border-emerald-500/20 rounded-lg px-2 py-1 whitespace-nowrap">
                        <Boxes size={11} className="shrink-0" /> {branchName(p.shop_id)}
                      </span>
                    </td>
                    )}
                    {cols.warehouse && (
                    <td className="p-4 text-slate-300 text-xs">
                      {warehouseName(p.warehouse_id) || <span className="text-slate-600">—</span>}
                    </td>
                    )}
                    {cols.shelf && (
                    <td className="p-4 text-xs" data-testid="inv-shelf-cell">
                      {p.shelf_location ? <span className="font-mono text-[11px] text-sky-300 bg-sky-500/10 border border-sky-500/20 rounded px-1.5 py-0.5 [direction:ltr] inline-block">{p.shelf_location}</span> : <span className="text-slate-600">—</span>}
                    </td>
                    )}
                    <td className="p-4">
                      <div className="flex items-center gap-3">
                        <span className={`text-base font-black w-8 ${qtyColor}`}>{p.quantity}</span>
                        <StockBadge quantity={p.quantity} t={t} />
                      </div>
                    </td>
                    {cols.cost && (
                    <td className="p-4 font-bold text-slate-100">
                      {p.price.toLocaleString(undefined, { minimumFractionDigits: 2 })} <span className="text-[10px] text-slate-500 font-normal">{curAr()}</span>
                    </td>
                    )}
                    {cols.selling && (
                    <td className="p-4 text-slate-300">
                      {effectiveSelling(p, defaultMarginPercent).toLocaleString(undefined, { minimumFractionDigits: 2 })} <span className="text-[10px] text-slate-500 font-normal">{curAr()}</span>
                    </td>
                    )}
                    {cols.value && (
                    <td className="p-4 font-bold text-emerald-400">
                      {(p.quantity * p.price).toLocaleString(undefined, { minimumFractionDigits: 2 })} <span className="text-[10px] text-slate-500 font-normal">{curAr()}</span>
                    </td>
                    )}
                    {cols.visibility && (
                    <td className="p-4">
                      <VisibilityBadge scope={p.visibility_scope} t={t} />
                    </td>
                    )}
                    <td className="p-4">
                      <div className="flex items-center justify-center gap-2">
                        <button
                          onClick={() => setDetailItem(p)}
                          className="p-2 text-slate-400 hover:text-sky-400 hover:bg-sky-500/10 rounded-lg transition-all"
                          title={t('View item card', 'بطاقة الصنف / الحركة')}
                          aria-label={t(`View ${p.product_name}`, `عرض ${p.product_name}`)}
                        >
                          <Eye size={16} />
                        </button>
                        <button
                          style={roHide}
                          onClick={() => openEdit(p)}
                          className="p-2 text-slate-400 hover:text-emerald-400 hover:bg-emerald-500/10 rounded-lg transition-all"
                          title={t('Edit', 'تعديل')}
                          aria-label={t(`Edit ${p.product_name}`, `تعديل ${p.product_name}`)}
                        >
                          <Edit2 size={16} />
                        </button>
                        <button
                          style={roHide}
                          onClick={() => handleDelete(p.id)}
                          className="p-2 text-slate-400 hover:text-red-400 hover:bg-red-500/10 rounded-lg transition-all"
                          title={t('Delete', 'حذف')}
                          aria-label={t(`Delete ${p.product_name}`, `حذف ${p.product_name}`)}
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <PaginationControls />
      </div>

        </div>{/* /flex-1 content */}
      </div>{/* /flex rail+content */}

      {/* ── Add / Edit Modal (v2: أقسام + معاينة حية + مسودة تلقائية + حفظ وإضافة آخر) ── */}
      {showModal && (
        <div
          className="fixed inset-0 z-[110] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-950/80 backdrop-blur-sm animate-in fade-in duration-200"
          role="dialog"
          aria-modal="true"
          aria-label={editItem ? t('Edit Product', 'تعديل منتج') : t('New Inventory Item', 'إضافة منتج جديد')}
          onKeyDown={(e) => {
            if (e.key === 'Escape') { e.stopPropagation(); closeModal(); }
            else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void handleSave(false); }
          }}
        >
          <div className="bg-slate-900 border border-slate-800 rounded-t-3xl sm:rounded-3xl w-full max-w-5xl shadow-2xl overflow-hidden flex flex-col max-h-[94vh] animate-in slide-in-from-bottom-10 sm:slide-in-from-bottom-0">
            <div className="p-4 sm:p-5 border-b border-slate-800 flex items-center gap-3 bg-slate-900/50">
              <h2 className="text-lg font-black text-white">
                {editItem ? t('Edit Product', 'تعديل منتج') : t('New Inventory Item', 'إضافة منتج جديد')}
              </h2>
              <span className={`text-[11px] font-bold px-2.5 py-1 rounded-full ${formOffline ? 'bg-amber-500/15 text-amber-300' : 'bg-emerald-500/15 text-emerald-300'}`}>
                {formOffline ? t('Offline', 'بلا إنترنت') : t('Online', 'متصل')}
              </span>
              <button onClick={closeModal} className="ms-auto p-2 text-slate-500 hover:text-white transition-colors" aria-label={t('Close', 'إغلاق')}>
                <X size={20} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
              {formOffline && (
                <div data-testid="inv-form-offline" className="rounded-xl border border-amber-500/40 bg-amber-500/10 text-amber-300 px-3 py-2.5 text-xs font-bold">
                  {t('Offline — the item is saved on this device and uploads automatically when you are back online.', 'بلا إنترنت — سيُحفظ الصنف على هذا الجهاز ويُرفع تلقائيًا عند عودة الاتصال.')}
                </div>
              )}
              {draftBanner && !editItem && (
                <div data-testid="inv-draft-banner" className="rounded-xl border border-blue-500/30 bg-blue-500/10 text-blue-200 px-3 py-2.5 text-xs font-bold flex items-center gap-3 flex-wrap">
                  <span className="flex-1 min-w-0">{t('A saved draft was found', 'وُجدت مسودة محفوظة')} ({new Date(draftBanner.savedAt).toLocaleString(isRTL ? 'ar-EG-u-nu-latn' : 'en-GB')})</span>
                  <button type="button" onClick={restoreDraft} className="px-3 py-1.5 rounded-lg bg-blue-600 text-white">{t('Restore', 'استعادة')}</button>
                  <button type="button" onClick={discardDraft} className="px-3 py-1.5 rounded-lg bg-slate-800 text-slate-300">{t('Discard', 'تجاهل')}</button>
                </div>
              )}

              <div className="flex flex-col lg:flex-row gap-4 lg:items-start">
                <div className="flex-1 min-w-0 space-y-4">

                  <FormSection icon={Tag} title={t('Item identity', 'هوية الصنف')}>
                    <Field label={t('Item name', 'اسم الصنف')} required span2>
                      <input ref={nameRef} className={INPUT_CLS} value={form.product_name} onChange={e => setForm(f => ({ ...f, product_name: e.target.value }))} />
                    </Field>
                    <Field label={t('Code', 'الكود')} required
                      hint={dupCode ? t('This code is already used by another item', 'هذا الكود مستخدم لصنف آخر') : (form.product_code.trim() ? (formOffline ? t('Duplicate check runs again on upload', 'يُتحقق من تكرار الكود نهائيًا عند الرفع') : t('✓ Not used by any saved item', '✓ غير مكرر في الأصناف المحفوظة')) : undefined)}
                      hintTone={dupCode ? 'err' : formOffline ? 'mute' : 'ok'}>
                      <div className="flex gap-2">
                        <input className={`${INPUT_CLS} font-mono ${dupCode ? 'border-red-500' : ''}`} dir="ltr" value={form.product_code} onChange={e => setForm(f => ({ ...f, product_code: e.target.value }))} />
                        {!editItem && <button type="button" onClick={() => setForm(f => ({ ...f, product_code: nextProductCode(products.map(p => p.product_code)) }))} className="shrink-0 px-3 rounded-xl bg-slate-800 border border-slate-700 text-xs font-bold text-slate-200 hover:bg-slate-700">{t('Auto', 'توليد')}</button>}
                      </div>
                    </Field>
                    <Field label={t('Brand', 'الماركة')}>
                      <input className={INPUT_CLS} value={form.brand} onChange={e => setForm(f => ({ ...f, brand: e.target.value }))} />
                    </Field>
                    <Field label={t('Model / details', 'الموديل / التفاصيل')}>
                      <input className={INPUT_CLS} value={form.model} onChange={e => setForm(f => ({ ...f, model: e.target.value }))} />
                    </Field>
                    <Field label={t('Category', 'التصنيف')}>
                      <CategoryField
                        value={form.category}
                        onChange={v => setForm(f => ({ ...f, category: v }))}
                        activityText={activityText}
                        used={categoryOptions}
                        orgKey={orgId}
                        lang={isRTL ? 'ar' : 'en'}
                        t={t}
                        inputClass={INPUT_CLS}
                        placeholder=""
                      />
                    </Field>
                  </FormSection>

                  <FormSection icon={DollarSign} title={t('Pricing', 'التسعير')} hint={t('Enter margin OR selling price — the other is calculated', 'أدخل الهامش أو سعر البيع — والآخر يُحسب تلقائيًا')}>
                    <Field label={t('Unit cost', 'التكلفة')} required>
                      <input type="number" min={0} step="0.01" className={INPUT_CLS} dir="ltr" value={form.price} onChange={e => setForm(f => ({ ...f, price: e.target.value }))} />
                    </Field>
                    <Field label={t('Margin %', 'هامش الربح %')} hint={priceSource === 'selling' && derivedMargin != null ? `${t('Calculated', 'محسوب')}: ${derivedMargin}%` : (priceSource == null ? t(`Empty = company default (${defaultMarginPercent}%)`, `فارغ = هامش الشركة (${defaultMarginPercent}%)`) : undefined)}>
                      <input type="number" min={0} step="0.1" className={INPUT_CLS} dir="ltr" value={form.margin_percent}
                        placeholder={priceSource === 'selling' && derivedMargin != null ? String(derivedMargin) : ''}
                        onChange={e => { const v = e.target.value; setForm(f => ({ ...f, margin_percent: v, selling_price: v.trim() !== '' ? '' : f.selling_price })); setPriceSource(v.trim() !== '' ? 'margin' : (form.selling_price.trim() !== '' ? 'selling' : null)); }} />
                    </Field>
                    <Field label={t('Selling price', 'سعر البيع')} hint={priceSource === 'margin' && derivedSelling != null ? `${t('Calculated', 'محسوب')}: ${derivedSelling.toFixed(2)}` : undefined}>
                      <input type="number" min={0} step="0.01" className={INPUT_CLS} dir="ltr" value={form.selling_price}
                        placeholder={priceSource === 'margin' && derivedSelling != null ? derivedSelling.toFixed(2) : ''}
                        onChange={e => { const v = e.target.value; setForm(f => ({ ...f, selling_price: v, margin_percent: v.trim() !== '' ? '' : f.margin_percent })); setPriceSource(v.trim() !== '' ? 'selling' : (form.margin_percent.trim() !== '' ? 'margin' : null)); }} />
                    </Field>
                    <div className="flex items-end">
                      <div data-testid="inv-profit" className={`w-full h-[42px] rounded-xl px-3.5 flex items-center justify-between text-xs font-black ${profit && profit.profit < 0 ? 'bg-red-500/10 text-red-300' : 'bg-emerald-500/10 text-emerald-300'}`}>
                        <span>{t('Unit profit', 'ربح الوحدة')}</span>
                        <span dir="ltr">{profit ? `${profit.profit.toFixed(2)}${profit.marginPct != null ? ` · ${profit.marginPct}%` : ''}` : '—'}</span>
                      </div>
                    </div>
                  </FormSection>

                  <FormSection icon={Boxes} title={t('Stock', 'المخزون')}>
                    <Field label={t('Warehouse', 'المستودع')}>
                      <SearchSelect<string> className={`${INPUT_CLS} flex items-center justify-between gap-2 text-start`} value={form.warehouse_id} onChange={v => setForm(f => ({ ...f, warehouse_id: String(v) }))} emptyLabel={t('— None —', '— بدون —')} testId="inv-form-warehouse" options={warehouses.map(w => ({ value: String(w.id), label: w.name }))} />
                    </Field>
                    <Field label={t('Shelf location', 'موقع الرف')}>
                      <input type="text" maxLength={40} dir="ltr" className={INPUT_CLS} value={form.shelf_location} onChange={e => setForm(f => ({ ...f, shelf_location: e.target.value }))} placeholder="A-03-2" data-testid="inv-form-shelf" />
                    </Field>
                    <Field label={t('Unit of measure', 'وحدة القياس')}>
                      <UnitField value={form.unit} onChange={v => setForm(f => ({ ...f, unit: v }))} lang={isRTL ? 'ar' : 'en'} t={t} inputClass={INPUT_CLS} />
                    </Field>
                    <Field label={editItem ? t('Quantity', 'الكمية') : t('Opening quantity', 'الكمية الافتتاحية')} required>
                      <input type="number" min={0} className={INPUT_CLS} dir="ltr" value={form.quantity} onChange={e => setForm(f => ({ ...f, quantity: e.target.value }))} />
                    </Field>
                    <Field label={t('Reorder level', 'حد إعادة الطلب')}>
                      <input type="number" className={INPUT_CLS} dir="ltr" value={form.reorder_level} placeholder={t('Alert when ≤', 'تنبيه عند ≤')} onChange={e => setForm(f => ({ ...f, reorder_level: e.target.value }))} />
                    </Field>
                    <Field label={t('Min qty', 'الحد الأدنى')}>
                      <input type="number" className={INPUT_CLS} dir="ltr" value={form.min_quantity} onChange={e => setForm(f => ({ ...f, min_quantity: e.target.value }))} />
                    </Field>
                    <Field label={t('Max qty', 'الحد الأقصى')}>
                      <input type="number" className={INPUT_CLS} dir="ltr" value={form.max_quantity} onChange={e => setForm(f => ({ ...f, max_quantity: e.target.value }))} />
                    </Field>
                  </FormSection>

                  <FormSection icon={Eye} title={t('Store visibility', 'الظهور في المتجر')} cols={1}>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {visibilityOptions.map(opt => {
                        const isActive = form.visibility_scope === opt.value;
                        return (
                          <button key={opt.value} type="button" aria-pressed={isActive}
                            onClick={() => setForm(f => ({ ...f, visibility_scope: opt.value }))}
                            className={`flex flex-col items-center gap-1.5 px-2 py-3 rounded-xl border text-center transition-all ${isActive ? `${opt.cls} border-current shadow-md` : 'border-slate-700 bg-slate-800 text-slate-500 hover:border-slate-600 hover:text-slate-300'}`}>
                            <opt.Icon size={16} className={isActive ? '' : 'opacity-50'} />
                            <span className="text-[11px] font-bold leading-tight">{t(opt.labelEn, opt.labelAr)}</span>
                          </button>
                        );
                      })}
                    </div>
                    {form.visibility_scope === 'specific' && (
                    <div className="mt-3 rounded-2xl border border-violet-500/20 bg-violet-500/5 p-4">
                      <div className="flex items-center justify-between gap-3 mb-3">
                        <div>
                          <p className="text-xs font-black text-violet-300">
                            {t('Visible to selected branches', 'يظهر للفروع المحددة')}
                          </p>
                          <p className="text-[10px] text-slate-500 mt-1">
                            {t(
                              'Only branches in the same group can be selected.',
                              'يمكن اختيار الفروع الموجودة داخل نفس المجموعة فقط.'
                            )}
                          </p>
                        </div>
                        <span className="text-[10px] font-bold text-violet-300 bg-violet-500/10 px-2 py-1 rounded-full">
                          {allowedShopIds.length}
                        </span>
                      </div>

                      {groupShopsLoading || allowedShopsLoading ? (
                        <div className="flex items-center justify-center gap-2 py-5 text-xs text-slate-500">
                          <RefreshCw size={14} className="animate-spin text-violet-400" />
                          {t('Loading branches…', 'جاري تحميل الفروع…')}
                        </div>
                      ) : groupShops.length === 0 ? (
                        <div className="text-xs text-amber-400 bg-amber-500/10 border border-amber-500/20 rounded-xl p-3">
                          {t(
                            'No branches were found in the current group.',
                            'لم يتم العثور على فروع داخل المجموعة الحالية.'
                          )}
                        </div>
                      ) : (
                        <div className="space-y-2 max-h-44 overflow-y-auto pr-1">
                          {groupShops.map(shop => {
                            const checked = allowedShopIds.includes(shop.id);
                            const isOwner = shop.id === ownedShopId;

                            return (
                              <label
                                key={shop.id}
                                className={`flex items-center gap-3 p-3 rounded-xl border cursor-pointer transition-all ${
                                  checked
                                    ? 'border-violet-500/40 bg-violet-500/10'
                                    : 'border-slate-700 bg-slate-800/50 hover:border-slate-600'
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => {
                                    setAllowedShopIds(prev =>
                                      prev.includes(shop.id)
                                        ? prev.filter(id => id !== shop.id)
                                        : [...prev, shop.id]
                                    );
                                  }}
                                  className="accent-violet-500 w-4 h-4 shrink-0"
                                />
                                <span className="flex-1 min-w-0">
                                  <span className="block text-xs font-bold text-slate-200 truncate">
                                    {shop.name}
                                  </span>
                                  <span className="block text-[9px] text-slate-500 mt-0.5">
                                    {isOwner
                                      ? t('Product owner', 'صاحب المنتج')
                                      : t('Same group', 'داخل نفس المجموعة')}
                                  </span>
                                </span>
                                {checked && <Check size={15} className="text-violet-400 shrink-0" />}
                              </label>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                  </FormSection>

                  <details className="rounded-2xl border border-dashed border-slate-700 bg-slate-950/20 p-4" open={attrRows.length > 0}>
                    <summary className="cursor-pointer text-sm font-bold text-slate-300">{t('Extra attributes (optional)', 'خصائص إضافية (اختياري)')}</summary>
                    <div className="mt-3 space-y-2">
                      {attrRows.map((row, i) => (
                        <div key={i} className="flex items-center gap-2">
                          <input className="w-1/3 bg-slate-800 border border-slate-700 rounded-xl px-3 py-2.5 text-white text-sm focus:border-emerald-500 focus:outline-none" placeholder={t('Property', 'الخاصية')} value={row.key}
                            onChange={e => setAttrRows(rs => rs.map((r, idx) => idx === i ? { ...r, key: e.target.value } : r))} />
                          <input className="flex-1 bg-slate-800 border border-slate-700 rounded-xl px-3 py-2.5 text-white text-sm focus:border-emerald-500 focus:outline-none" placeholder={t('Value', 'القيمة')} value={row.value}
                            onChange={e => setAttrRows(rs => rs.map((r, idx) => idx === i ? { ...r, value: e.target.value } : r))} />
                          <button type="button" aria-label={t('Remove', 'إزالة')} onClick={() => setAttrRows(rs => rs.filter((_, idx) => idx !== i))} className="p-2 text-slate-500 hover:text-red-400 shrink-0"><X size={16} /></button>
                        </div>
                      ))}
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        <button type="button" onClick={() => setAttrRows(rs => [...rs, { key: '', value: '' }])} className="text-xs px-3 py-1.5 rounded-lg bg-emerald-600/15 text-emerald-400 font-bold hover:bg-emerald-600/25">
                          <Plus size={12} className="inline" /> {t('Add', 'إضافة')}
                        </button>
                        {['توافق المركبة', 'رقم القطعة', 'الصلاحية', 'الدفعة', 'المقاس', 'اللون'].map(k => (
                          <button key={k} type="button" onClick={() => setAttrRows(rs => rs.some(r => r.key === k) ? rs : [...rs, { key: k, value: '' }])} className="text-xs px-2.5 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-slate-300 hover:bg-slate-700">{k}</button>
                        ))}
                      </div>
                    </div>
                  </details>
                </div>

                {/* ── المعاينة الحية ── */}
                <aside className="lg:w-72 shrink-0 space-y-4 lg:sticky lg:top-0">
                  <div className="rounded-2xl border border-dashed border-slate-700 bg-slate-950/30 p-4">
                    <ImagePicker value={form.product_image_url} onFileSelected={handleImageFileSelected} onRemove={handleImageRemove} uploading={imageUploading} error={imageError} t={t} />
                    {formOffline && <p className="mt-2 text-[11px] text-slate-500">{t('The image uploads when you are back online', 'ستُرفع الصورة عند عودة الاتصال')}</p>}
                  </div>
                  <div data-testid="inv-preview" className="rounded-2xl border border-slate-800 bg-slate-950/30 p-4 space-y-2.5">
                    <div className="text-[11px] font-bold text-slate-500">{t('Live preview', 'معاينة الصنف')}</div>
                    <div className="text-base font-black text-white break-words">{form.product_name.trim() || t('Item name', 'اسم الصنف')}</div>
                    <div className="flex gap-1.5 flex-wrap">
                      {Number(form.quantity) > 0
                        ? <span className="px-2 py-1 rounded-full bg-emerald-500/15 text-emerald-300 text-[11px] font-bold">{t('In stock', 'متوفر')} {Number(form.quantity)}</span>
                        : <span className="px-2 py-1 rounded-full bg-slate-800 text-slate-400 text-[11px] font-bold">{t('No stock', 'بلا رصيد')}</span>}
                      {form.product_code.trim() && <span className="px-2 py-1 rounded-full bg-slate-800 text-slate-200 text-[11px] font-bold font-mono" dir="ltr">{form.product_code.trim()}</span>}
                    </div>
                    <div className="text-2xl font-black text-white" dir="ltr">{profit ? profit.selling.toFixed(2) : '—'}</div>
                    <div className="flex items-center gap-2 rounded-lg border border-slate-800 px-3 py-2 text-xs font-mono text-slate-300" dir="ltr">
                      <ScanLine size={14} className="text-slate-500 shrink-0" />
                      <span className="truncate flex-1">{editItem ? effectiveBarcode(editItem) : (form.product_code ? generateBarcode(ownedShopId ?? 0, form.product_code) : t('Generated after saving', 'يُنشأ بعد الحفظ'))}</span>
                      {editItem && <CopyButton text={effectiveBarcode(editItem)} />}
                    </div>
                  </div>
                </aside>
              </div>

              {formError && (
                <div className="text-red-400 text-xs bg-red-500/10 p-3 rounded-xl border border-red-500/20 flex items-center gap-2" role="alert">
                  <AlertCircle size={14} /> {formError}
                </div>
              )}
            </div>

            <div className="p-4 sm:p-5 bg-slate-950/30 flex items-center gap-2 flex-wrap border-t border-slate-800">
              <button
                data-testid="inv-save"
                onClick={() => void handleSave(false)}
                disabled={saving}
                className={`px-6 py-2.5 rounded-xl text-sm font-black transition-all disabled:opacity-50 flex items-center gap-2 active:scale-95 shadow-lg ${formOffline ? 'bg-amber-500 text-slate-950 hover:bg-amber-400' : 'bg-emerald-600 text-white hover:bg-emerald-500'}`}
              >
                {saving ? <RefreshCw className="animate-spin" size={16} /> : <Save size={16} />}
                {editItem ? t('Save changes', 'حفظ التعديلات') : formOffline ? t('Save on device', 'حفظ على الجهاز') : t('Save item', 'حفظ الصنف')}
                <kbd className="text-[10px] px-1.5 py-0.5 rounded bg-black/25 font-mono" dir="ltr">Ctrl+Enter</kbd>
              </button>
              {!editItem && (
                <button data-testid="inv-save-another" onClick={() => void handleSave(true)} disabled={saving} className="px-4 py-2.5 rounded-xl bg-slate-800 border border-slate-700 text-slate-200 text-sm font-bold hover:bg-slate-700 disabled:opacity-50 flex items-center gap-2">
                  <Plus size={15} /> {t('Save & add another', 'حفظ وإضافة آخر')}
                </button>
              )}
              <button onClick={closeModal} className="px-4 py-2.5 rounded-xl text-slate-400 text-sm font-bold hover:text-white transition-colors">
                {t('Cancel', 'إلغاء')} <kbd className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 font-mono">Esc</kbd>
              </button>
              {!editItem && <span className="ms-auto text-[11px] text-slate-500">{t('A draft autosaves while you type', 'تُحفظ مسودة تلقائيًا أثناء الكتابة')}</span>}
            </div>
          </div>
        </div>
      )}

      {/* ── Shop-level Profit Margin Modal ──
           Sets shops.default_margin_percent. This value is applied to
           this shop's products only when shown to a buyer from a
           DIFFERENT shop in the public marketplace ("purchase"
           relationship). Same-group/org transfer requests, and this
           inventory page itself, always show the raw cost price —
           never the marked-up price. ── */}
      {showMarginModal && (
        <div
          className="fixed inset-0 z-[110] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-950/80 backdrop-blur-sm animate-in fade-in duration-200"
          role="dialog"
          aria-modal="true"
          aria-label={t('Profit Margin', 'هامش الربح')}
        >
          <div className="bg-slate-900 border border-slate-800 rounded-t-3xl sm:rounded-3xl w-full max-w-md shadow-2xl overflow-hidden animate-in slide-in-from-bottom-10 sm:slide-in-from-bottom-0">
            <div className="p-5 border-b border-slate-800 flex justify-between items-center bg-slate-900/50">
              <h2 className="text-lg font-black text-white flex items-center gap-2">
                <Percent size={18} className="text-amber-400" />
                {t('Profit Margin', 'هامش الربح')}
              </h2>
              <button onClick={closeMarginModal} className="p-2 text-slate-500 hover:text-white transition-colors" aria-label={t('Close', 'إغلاق')}>
                <X size={20} />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <p className="text-xs text-slate-400 leading-relaxed">
                {t(
                  'This percentage is added on top of your cost price when your products appear to buyers from other shops in the public marketplace. Your own inventory price always stays the cost price, and transfers between branches of the same group are never marked up.',
                  'تُضاف هذي النسبة على سعر التكلفة عندما تظهر منتجاتك للمشترين من محلات أخرى في السوق العام. سعر منتجاتك في المخزون يبقى دائماً سعر التكلفة، والتحويلات بين فروع نفس المجموعة لا تُضاف عليها أي نسبة.'
                )}
              </p>

              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-1.5">
                  {t('Default Margin (%)', 'الهامش العام (%)')}
                </label>
                <div className="relative">
                  <input
                    type="number"
                    min={0}
                    step="0.1"
                    autoFocus
                    className="w-full bg-slate-800 border border-slate-700 rounded-xl px-4 py-3 text-white focus:border-emerald-500 focus:outline-none transition-colors text-sm"
                    value={marginInput}
                    onChange={e => setMarginInput(e.target.value)}
                  />
                  <Percent size={14} className="absolute top-1/2 -translate-y-1/2 right-4 text-slate-500" />
                </div>
              </div>

              {marginError && (
                <div className="text-red-400 text-xs bg-red-500/10 p-3 rounded-xl border border-red-500/20 flex items-center gap-2" role="alert">
                  <AlertCircle size={14} /> {marginError}
                </div>
              )}
            </div>

            <div className="p-5 bg-slate-950/30 flex items-center justify-end gap-3 border-t border-slate-800">
              <button onClick={closeMarginModal} className="px-5 py-2.5 rounded-xl text-slate-400 text-sm font-bold hover:text-white transition-colors">
                {t('Cancel', 'إلغاء')}
              </button>
              <button
                onClick={handleSaveMargin}
                disabled={marginSaving}
                className="px-8 py-2.5 rounded-xl bg-amber-600 text-white text-sm font-black hover:bg-amber-500 transition-all disabled:opacity-50 flex items-center gap-2 active:scale-95 shadow-lg"
              >
                {marginSaving ? <RefreshCw className="animate-spin" size={16} /> : <Save size={16} />}
                {t('Save', 'حفظ')}
              </button>
            </div>
          </div>
        </div>
      )}

      {qtyUpdateOpen && (
        <QtyUpdateDialog
          items={products.filter(p => !filterBranch || String(p.shop_id) === filterBranch).map(p => ({ id: p.id, shop_id: p.shop_id, code: p.product_code || '', name: p.product_name, qty: Number(p.quantity) || 0, cost: Number(p.price) || 0 }))}
          branchLabel={branchName((products.find(p => !filterBranch || String(p.shop_id) === filterBranch) ?? products[0])?.shop_id) || ''}
          onClose={() => setQtyUpdateOpen(false)}
          onDone={() => { setQtyUpdateOpen(false); void fetchProducts(); }}
        />
      )}

      {bulkEditOpen && (
        <BulkEditDialog
          items={products.filter(p => selected.has(p.id)).map(p => ({ id: p.id, code: p.product_code, name: p.product_name, brand: p.brand || '', category: p.category || '', cost: Number(p.price) || 0, selling: p.selling_price != null ? Number(p.selling_price) : null, shelf: p.shelf_location ?? null, reorder: p.reorder_level ?? null, min: p.min_quantity ?? null, max: p.max_quantity ?? null }))}
          categories={categoryOptions}
          onClose={() => setBulkEditOpen(false)}
          onDone={() => { setBulkEditOpen(false); setSelected(new Set()); void fetchProducts(); }}
        />
      )}

      {/* ── Bulk delete floating bar ── */}
      {selected.size > 0 && (
        <div className="fixed bottom-24 sm:bottom-6 left-1/2 -translate-x-1/2 z-[90] flex items-center gap-3 bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl px-4 py-3">
          <span className="text-sm font-bold text-white whitespace-nowrap">{selected.size} {t('selected', 'محدد')}</span>
          {filtered.length > selected.size && (
            <button onClick={() => setSelected(new Set(filtered.map(p => p.id)))} className="text-xs font-bold text-emerald-400 hover:text-emerald-300 whitespace-nowrap">
              {t(`Select all ${filtered.length}`, `حدّد الكل (${filtered.length})`)}
            </button>
          )}
          <button onClick={() => setSelected(new Set())} className="text-xs font-bold text-slate-400 hover:text-white whitespace-nowrap">
            {t('Clear', 'إلغاء')}
          </button>
          {warehouses.length > 0 && (
            <>
              <div className="w-[10rem]"><SearchSelect<string> value={bulkWh} onChange={v => setBulkWh(String(v))} testId="bulk-wh" className="bg-slate-800 border border-slate-700 rounded-xl px-2 py-2 text-xs text-white flex items-center justify-between gap-2 text-start" emptyLabel={t('Move to warehouse…', 'نقل إلى مستودع…')} options={[...warehouses.map(w => ({ value: String(w.id), label: w.name })), { value: 'none', label: t('No warehouse', 'بدون مستودع') }]} /></div>
              <button onClick={handleBulkAssignWarehouse} disabled={bulkMoving || bulkWh === ''} data-testid="bulk-wh-go" className="px-3 py-2 rounded-xl bg-emerald-600 text-white text-xs font-black hover:bg-emerald-500 disabled:opacity-40 whitespace-nowrap">
                {bulkMoving ? '…' : t('Apply', 'تطبيق')}
              </button>
            </>
          )}
          <button style={roHide} onClick={() => setBulkEditOpen(true)} data-testid="bulk-edit-open" className="px-3 py-2 rounded-xl bg-blue-600 text-white text-xs font-black hover:bg-blue-500 whitespace-nowrap">{t('Bulk Edit', 'تعديل جماعي')}</button>
          <button style={roHide} onClick={handleBulkDelete} disabled={bulkDeleting} className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-red-600 text-white text-xs font-black hover:bg-red-500 transition-all active:scale-95 disabled:opacity-50 whitespace-nowrap">
            {bulkDeleting ? <RefreshCw size={14} className="animate-spin" /> : <Trash2 size={14} />}
            {t('Delete Selected', 'حذف المحدد')}
          </button>
        </div>
      )}

      {offlineAt && (
        <div data-testid="inv-offline" className="mt-4 p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs font-bold" role="status">
          {t('Offline — showing the last saved inventory (read-only). Saved:', 'غير متصل — تُعرض آخر نسخة محفوظة من المخزون (للقراءة فقط). وقت الحفظ:')} {new Date(offlineAt).toLocaleString(isRTL ? 'ar-EG-u-nu-latn' : 'en-GB')}
        </div>
      )}

      {/* ── Error Banner ── */}
      {error && (
        <div className="mt-4 p-4 rounded-xl bg-red-500/10 border border-red-500/20 text-red-400 text-sm flex items-center gap-3" role="alert">
          <AlertCircle size={20} className="shrink-0" />
          <p className="flex-1">{error}</p>
          <button onClick={() => setError(null)} className="underline font-bold text-xs shrink-0">{t('Dismiss', 'إغلاق')}</button>
        </div>
      )}

      {/* ── Product Details Drawer ── */}
      {detailItem && (
        <ProductDetailDrawer
          p={detailItem}
          orgId={orgId}
          defMargin={defaultMarginPercent}
          t={t}
          isRTL={isRTL}
          onClose={() => setDetailItem(null)}
          onEdit={() => { const it = detailItem; setDetailItem(null); openEdit(it); }}
        />
      )}

      {/* ── Stock Movement Report ── */}
      {showMovesReport && (
        <MovesReportModal orgId={orgId} branchId={ownedShopId ? Number(ownedShopId) : null} products={products} t={t} isRTL={isRTL} onClose={() => setShowMovesReport(false)} />
      )}

      {/* ── Manage Warehouses ── */}
      {showWhModal && (
        <WarehousesModal orgId={orgId} branchId={ownedShopId ? Number(ownedShopId) : null} warehouses={warehouses} t={t} isRTL={isRTL} onClose={() => setShowWhModal(false)} onChanged={reloadWarehouses} />
      )}
    </div>
  );
}

// ─── Warehouses management modal ─────────────────────────────────────────────
function WarehousesModal({ orgId, branchId, warehouses, t, isRTL, onClose, onChanged }: {
  orgId: number | null; branchId: number | null; warehouses: DB.GLWarehouse[]; t: (en: string, ar: string) => string; isRTL: boolean; onClose: () => void; onChanged: () => void;
}) {
  const [newName, setNewName] = useState('');
  const [editId, setEditId] = useState<number | null>(null);
  const [editName, setEditName] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const add = async () => {
    if (!orgId || !newName.trim()) return;
    setBusy(true); setErr(null);
    const res = await DB.addWarehouse(orgId, { name: newName, branch_id: branchId });
    setBusy(false);
    if (!res.ok) { setErr(res.error || 'تعذّر الإضافة'); return; }
    setNewName(''); onChanged();
  };
  const saveEdit = async (id: number) => {
    if (!editName.trim()) return;
    setBusy(true); setErr(null);
    const res = await DB.updateWarehouse(id, { name: editName });
    setBusy(false);
    if (!res.ok) { setErr(res.error || 'تعذّر التعديل'); return; }
    setEditId(null); onChanged();
  };
  const linkHere = async (id: number) => {
    if (!branchId) return;
    setBusy(true); setErr(null);
    const res = await DB.assignWarehouseBranch(id, branchId);
    setBusy(false);
    if (!res.ok) { setErr(res.error || 'تعذّر الربط'); return; }
    onChanged();
  };
  const makeMain = async (id: number) => {
    if (!orgId) return;
    setBusy(true); setErr(null);
    const res = await DB.setDefaultWarehouse(orgId, id);
    setBusy(false);
    if (!res.ok) { setErr(res.error || 'تعذّر التعيين'); return; }
    onChanged();
  };
  const del = async (id: number) => {
    if (!orgId) return;
    if (!await confirmAsync(t('Delete this warehouse? Items will be unassigned.', 'حذف المستودع؟ ستُفصل أصنافه (بدون مستودع).'))) return;
    setBusy(true); setErr(null);
    const res = await DB.deleteWarehouse(orgId, id);
    setBusy(false);
    if (!res.ok) { setErr(res.error || 'تعذّر الحذف'); return; }
    onChanged();
  };

  return (
    <div className="fixed inset-0 z-[95] bg-black/60 flex items-center justify-center p-3" dir={isRTL ? 'rtl' : 'ltr'} onClick={onClose}>
      <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-md max-h-[85vh] flex flex-col" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-800">
          <h2 className="text-white font-black flex items-center gap-2"><Boxes size={18} className="text-emerald-500" /> {t('Manage Warehouses', 'إدارة المستودعات')}</h2>
          <button onClick={onClose} className="text-slate-500 hover:text-white"><X size={20} /></button>
        </div>
        <div className="p-5 space-y-3 overflow-y-auto">
          {err && <div className="bg-red-500/10 border border-red-500/20 text-red-400 rounded-xl px-4 py-2.5 text-sm">{err}</div>}
          <div className="flex items-center gap-2">
            <input value={newName} onChange={e => setNewName(e.target.value)} onKeyDown={e => e.key === 'Enter' && add()} placeholder={t('New warehouse name', 'اسم مستودع جديد')} className="flex-1 bg-slate-800 border border-slate-700 rounded-xl px-3 py-2.5 text-sm text-white outline-none focus:border-emerald-500" />
            <button onClick={add} disabled={busy || !newName.trim()} className="flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-sm font-bold px-4 py-2.5 rounded-xl"><Plus size={16} /> {t('Add', 'إضافة')}</button>
          </div>
          <div className="divide-y divide-slate-800">
            {warehouses.length === 0 && <div className="text-center text-slate-600 py-6 text-sm">{t('No warehouses yet.', 'لا توجد مستودعات بعد.')}</div>}
            {warehouses.map(w => (
              <div key={w.id} className="flex items-center gap-2 py-2.5">
                {editId === w.id ? (
                  <>
                    <input value={editName} onChange={e => setEditName(e.target.value)} onKeyDown={e => e.key === 'Enter' && saveEdit(w.id)} className="flex-1 bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white outline-none focus:border-emerald-500" autoFocus />
                    <button onClick={() => saveEdit(w.id)} className="p-2 text-emerald-400 hover:bg-emerald-500/10 rounded-lg"><Check size={16} /></button>
                    <button onClick={() => setEditId(null)} className="p-2 text-slate-500 hover:text-white"><X size={16} /></button>
                  </>
                ) : (
                  <>
                    <span className="flex-1 text-sm text-white">{w.name}{w.is_default && <span className="ms-2 text-[10px] font-bold text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 rounded-full px-2 py-0.5">{t('Main', 'رئيسي')}</span>}</span>
                    {branchId != null && w.branch_id !== branchId && <button onClick={() => linkHere(w.id)} disabled={busy} data-testid={`wh-link-${w.id}`} className="text-[10px] font-bold text-sky-300 hover:text-sky-200 px-2 py-1 rounded-lg hover:bg-sky-500/10">{t('Link to my branch', 'ربط بفرعي')}</button>}
                    {!w.is_default && <button onClick={() => makeMain(w.id)} disabled={busy} data-testid={`wh-main-${w.id}`} className="text-[10px] font-bold text-slate-400 hover:text-emerald-400 px-2 py-1 rounded-lg hover:bg-emerald-500/10">{t('Set as main', 'تعيين كرئيسي')}</button>}
                    <button onClick={() => { setEditId(w.id); setEditName(w.name); }} className="p-2 text-slate-400 hover:text-emerald-400 hover:bg-emerald-500/10 rounded-lg"><Edit2 size={15} /></button>
                    <button onClick={() => del(w.id)} className="p-2 text-slate-400 hover:text-red-400 hover:bg-red-500/10 rounded-lg"><Trash2 size={15} /></button>
                  </>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── Inventory visuals (inline SVG, no deps) ─────────────────────────────────
function StatusDonut({ inStock, low, out, t }: { inStock: number; low: number; out: number; t: (en: string, ar: string) => string }) {
  const total = inStock + low + out;
  const segs = [
    { v: inStock, c: '#10b981', label: t('In Stock', 'متوفر') },
    { v: low, c: '#f59e0b', label: t('Low', 'منخفض') },
    { v: out, c: '#ef4444', label: t('Out', 'نافد') },
  ];
  const R = 52, C = 2 * Math.PI * R;
  let offset = 0;
  return (
    <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-4 h-full">
      <h3 className="text-sm font-bold text-slate-200 mb-3">{t('Items by Status', 'توزيع الأصناف حسب الحالة')}</h3>
      <div className="flex items-center gap-4">
        <svg viewBox="0 0 140 140" className="w-32 h-32 shrink-0">
          <g transform="rotate(-90 70 70)">
            <circle cx="70" cy="70" r={R} fill="none" stroke="#1e293b" strokeWidth="16" />
            {segs.map((s, i) => {
              const len = total > 0 ? C * (s.v / total) : 0;
              const el = <circle key={i} cx="70" cy="70" r={R} fill="none" stroke={s.c} strokeWidth="16" strokeDasharray={`${len} ${C - len}`} strokeDashoffset={-offset} strokeLinecap="butt" />;
              offset += len;
              return el;
            })}
          </g>
          <text x="70" y="66" textAnchor="middle" fill="#fff" fontSize="20" fontWeight="800">{total}</text>
          <text x="70" y="84" textAnchor="middle" fill="#64748b" fontSize="10">{t('items', 'صنف')}</text>
        </svg>
        <div className="space-y-1.5 text-xs flex-1">
          {segs.map((s, i) => (
            <div key={i} className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: s.c }} />
              <span className="text-slate-400">{s.label}</span>
              <span className="text-white font-bold mr-auto">{s.v} <span className="text-slate-500">({total > 0 ? ((s.v / total) * 100).toFixed(0) : 0}%)</span></span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function CategoryBars({ data, t }: { data: { name: string; value: number }[]; t: (en: string, ar: string) => string }) {
  const max = Math.max(...data.map(d => d.value), 1);
  return (
    <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-4 h-full">
      <h3 className="text-sm font-bold text-slate-200 mb-3">{t('Stock Value by Category', 'قيمة المخزون حسب التصنيف')}</h3>
      <div className="space-y-2.5">
        {data.length === 0 && <div className="text-slate-600 text-xs py-6 text-center">—</div>}
        {data.map((d, i) => (
          <div key={i}>
            <div className="flex justify-between text-xs mb-1 gap-2">
              <span className="text-slate-300 truncate">{d.name}</span>
              <span className="text-emerald-400 font-bold shrink-0">{d.value.toLocaleString(undefined, { maximumFractionDigits: 0 })} <span className="text-slate-500 font-normal">{curAr()}</span></span>
            </div>
            <div className="h-2.5 rounded-full bg-slate-800 overflow-hidden">
              <div className="h-full rounded-full bg-gradient-to-l from-emerald-500 to-emerald-400" style={{ width: `${(d.value / max) * 100}%` }} />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ─── Print helper (shared) ───────────────────────────────────────────────────
function printDoc(title: string, bodyHtml: string, ar: boolean) {
  const T = (en: string, a: string): string => (ar ? a : en);
  const win = window.open('', '_blank');
  if (!win) { notify(T('Please allow pop-ups to print.', 'من فضلك اسمح بالنوافذ المنبثقة للطباعة.')); return; }
  const now = new Date();
  const html = `<!doctype html><html dir="${ar ? 'rtl' : 'ltr'}" lang="${ar ? 'ar' : 'en'}"><head><meta charset="utf-8"><title>${title}</title>
  <style>
    *{box-sizing:border-box} body{font-family:'Segoe UI',Tahoma,Arial,sans-serif;margin:0;padding:20px;color:#0f172a;background:#fff}
    .print-bar{position:sticky;top:0;background:#0f172a;color:#fff;padding:10px 16px;margin-bottom:14px;display:flex;justify-content:space-between;align-items:center;border-radius:8px}
    .print-bar button{background:#059669;color:#fff;border:none;padding:8px 22px;border-radius:7px;font:inherit;font-weight:800;cursor:pointer}
    h1{font-size:18px;margin:0 0 4px} .sub{color:#64748b;font-size:12px;margin-bottom:14px}
    table{width:100%;border-collapse:collapse;font-size:12px;margin-top:6px} th,td{border:1px solid #e2e8f0;padding:6px 8px;text-align:start} th{background:#f1f5f9}
    td.num{text-align:left;font-variant-numeric:tabular-nums} .pos{color:#059669;font-weight:700}.neg{color:#dc2626;font-weight:700}
    .kv{display:flex;gap:18px;flex-wrap:wrap;margin:8px 0 12px} .kv div{font-size:12px;color:#64748b} .kv b{color:#0f172a}
    h3{font-size:13px;margin:16px 0 4px;color:#0f172a}
    @media print{.no-print{display:none!important}}
  </style></head><body>
  <div class="print-bar no-print"><span>${T('Preview — choose “Save as PDF” in the print dialog', 'معاينة — اختر «حفظ كـ PDF» من نافذة الطباعة')}</span><button onclick="window.print()">🖨️ ${T('Print / Save PDF', 'طباعة / حفظ PDF')}</button></div>
  ${bodyHtml}
  <div style="margin-top:16px;color:#94a3b8;font-size:10px">${T('Printed', 'طُبع')}: ${now.toLocaleString(ar ? 'ar-SA' : 'en-GB')}</div>
  </body></html>`;
  win.document.write(html); win.document.close();
}
const pmoney = (n: number | null | undefined) => (Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// ─── Actions Rail Button ─────────────────────────────────────────────────────
// ─── Stock Movement Report Modal ─────────────────────────────────────────────
type AnyMove = { id: number; created_at: string; move_type: string; qty: number; unit_cost: number | null; product_id: number; notes: string | null };
function MovesReportModal({ orgId, branchId, products, t, isRTL, onClose }: {
  orgId: number | null; branchId: number | null; products: Product[]; t: (en: string, ar: string) => string; isRTL: boolean; onClose: () => void;
}) {
  const [rows, setRows] = useState<AnyMove[]>([]);
  const [loading, setLoading] = useState(true);
  const nameOf = useCallback((id: number) => products.find(p => p.id === id)?.product_name ?? `#${id}`, [products]);
  const label = (m: string) => m === 'purchase_in' ? t('Purchase In', 'وارد شراء') : m === 'purchase_return' ? t('Purchase Return', 'مرتجع شراء') : m === 'adjust' ? t('Adjustment', 'تسوية') : m === 'sale_out' ? t('Sale Out', 'صادر بيع') : m;
  useEffect(() => {
    let alive = true;
    (async () => {
      setLoading(true);
      if (!orgId) { setRows([]); setLoading(false); return; }
      let q = supabase.from('gl_stock_moves').select('id, created_at, move_type, qty, unit_cost, product_id, notes').eq('organization_id', orgId).order('created_at', { ascending: false }).limit(300);
      if (branchId != null) q = q.eq('branch_id', branchId);
      const { data } = await q;
      if (!alive) return;
      setRows((data as AnyMove[]) || []);
      setLoading(false);
    })();
    return () => { alive = false; };
  }, [orgId, branchId]);
  return (
    <div className="fixed inset-0 z-[95] bg-black/60 flex items-center justify-center p-3" dir={isRTL ? 'rtl' : 'ltr'} onClick={onClose}>
      <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-3xl max-h-[85vh] flex flex-col" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-800">
          <h2 className="text-white font-black flex items-center gap-2"><LineChart size={18} className="text-emerald-500" /> {t('Stock Movement Report', 'تقرير حركة المخزون')}</h2>
          <div className="flex items-center gap-2">
            <button
              onClick={() => {
                const body = `<h1>${t('Stock Movement Report', 'تقرير حركة المخزون')}</h1><div class="sub">${t('Movements', 'عدد الحركات')}: ${rows.length}</div>
                  <table><thead><tr><th>${t('Date', 'التاريخ')}</th><th>${t('Item', 'الصنف')}</th><th>${t('Type', 'النوع')}</th><th>${t('Qty', 'الكمية')}</th><th>${t('Cost', 'التكلفة')}</th></tr></thead><tbody>
                  ${rows.map(m => `<tr><td>${(m.created_at || '').slice(0, 10)}</td><td>${nameOf(m.product_id)}</td><td>${label(m.move_type)}</td><td class="num ${m.qty >= 0 ? 'pos' : 'neg'}">${m.qty >= 0 ? '+' : ''}${m.qty}</td><td class="num">${m.unit_cost != null ? pmoney(m.unit_cost) : '—'}</td></tr>`).join('')}
                  </tbody></table>`;
                printDoc(t('Stock Movement Report', 'تقرير حركة المخزون'), body, isRTL);
              }}
              disabled={rows.length === 0}
              className="flex items-center gap-1.5 text-xs font-bold text-emerald-400 hover:text-emerald-300 disabled:opacity-40 px-2 py-1"
            >
              <Printer size={15} /> {t('Print', 'طباعة')}
            </button>
            <button onClick={onClose} className="text-slate-500 hover:text-white"><X size={20} /></button>
          </div>
        </div>
        <div className="overflow-y-auto">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-slate-900">
              <tr className="text-slate-400 text-xs border-b border-slate-800">
                <th className="text-right font-semibold px-3 py-2.5">{t('Date', 'التاريخ')}</th>
                <th className="text-right font-semibold px-3 py-2.5">{t('Item', 'الصنف')}</th>
                <th className="text-right font-semibold px-3 py-2.5">{t('Type', 'النوع')}</th>
                <th className="text-center font-semibold px-3 py-2.5">{t('Qty', 'الكمية')}</th>
                <th className="text-left font-semibold px-3 py-2.5">{t('Cost', 'التكلفة')}</th>
              </tr>
            </thead>
            <tbody>
              {loading && <tr><td colSpan={5} className="text-center text-slate-500 py-10">{t('Loading…', 'جارٍ التحميل…')}</td></tr>}
              {!loading && rows.length === 0 && <tr><td colSpan={5} className="text-center text-slate-600 py-10">{t('No movements recorded (purchases/returns/adjustments log here).', 'لا توجد حركات مسجّلة (الشراء/المرتجعات/التسويات تُسجَّل هنا).')}</td></tr>}
              {rows.map(m => (
                <tr key={m.id} className="border-b border-slate-800/60 hover:bg-slate-800/30">
                  <td className="px-3 py-2 text-slate-400">{(m.created_at || '').slice(0, 10)}</td>
                  <td className="px-3 py-2 text-white truncate max-w-[220px]">{nameOf(m.product_id)}</td>
                  <td className="px-3 py-2 text-slate-400">{label(m.move_type)}</td>
                  <td className={`px-3 py-2 text-center font-bold font-mono ${m.qty >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>{m.qty >= 0 ? '+' : ''}{m.qty}</td>
                  <td className="px-3 py-2 text-left text-slate-300">{m.unit_cost != null ? Number(m.unit_cost).toLocaleString(undefined, { minimumFractionDigits: 2 }) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// ─── Product Details Drawer ──────────────────────────────────────────────────
type StockMove = { id: number; created_at: string; move_type: string; qty: number; unit_cost: number | null; ref_type: string | null; ref_id: number | null; notes: string | null };

function ProductDetailDrawer({ p, orgId, defMargin, t, isRTL, onClose, onEdit }: {
  p: Product; orgId: number | null; defMargin: number; t: (en: string, ar: string) => string; isRTL: boolean;
  onClose: () => void; onEdit: () => void;
}) {
  const [moves, setMoves] = useState<StockMove[]>([]);
  const [loadingMoves, setLoadingMoves] = useState(true);
  const [purchases, setPurchases] = useState<DB.ProductPurchaseLink[]>([]);
  const [priceHist, setPriceHist] = useState<DB.GLPriceChange[]>([]);
  const money = (n: number) => (Number(n) || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  useEffect(() => {
    let alive = true;
    (async () => {
      setLoadingMoves(true);
      const { data } = await supabase
        .from("gl_stock_moves")
        .select("id, created_at, move_type, qty, unit_cost, ref_type, ref_id, notes")
        .eq("product_id", p.id)
        .order("created_at", { ascending: false })
        .limit(50);
      if (!alive) return;
      setMoves((data as StockMove[]) || []);
      setLoadingMoves(false);
      const [ph, pur] = await Promise.all([
        DB.fetchPriceHistory(p.id),
        orgId ? DB.fetchProductPurchases(orgId, p.id) : Promise.resolve([] as DB.ProductPurchaseLink[]),
      ]);
      if (!alive) return;
      setPriceHist(ph); setPurchases(pur);
    })();
    return () => { alive = false; };
  }, [p.id, orgId]);

  const sell = effectiveSelling(p, defMargin);
  const margin = p.price > 0 ? ((sell - p.price) / p.price) * 100 : 0;
  const status = getStatus(p.quantity);
  const statusLabel = status === 'in_stock' ? t('In Stock', 'متوفر') : status === 'low_stock' ? t('Low Stock', 'منخفض') : t('Out of Stock', 'نافد');
  const statusColor = status === 'in_stock' ? 'text-emerald-400' : status === 'low_stock' ? 'text-amber-400' : 'text-red-400';
  const moveLabel = (m: string) => m === 'purchase_in' ? t('Purchase In', 'وارد شراء') : m === 'purchase_return' ? t('Purchase Return', 'مرتجع شراء') : m === 'adjust' ? t('Adjustment', 'تسوية') : m === 'sale_out' ? t('Sale Out', 'صادر بيع') : m;

  return (
    <div className="fixed inset-0 z-[90] bg-black/60 flex justify-start" dir={isRTL ? 'rtl' : 'ltr'} onClick={onClose}>
      <div className={`h-full w-full max-w-lg bg-slate-900 border-slate-800 overflow-y-auto ${isRTL ? 'border-l mr-auto' : 'border-r ml-auto'}`} onClick={(e) => e.stopPropagation()}>
        <div className="sticky top-0 bg-slate-900 border-b border-slate-800 px-5 py-3.5 flex items-center justify-between z-10">
          <h2 className="text-white font-black text-base flex items-center gap-2"><Package size={18} className="text-emerald-500" /> {t('Product Details', 'بطاقة الصنف')}</h2>
          <div className="flex items-center gap-2">
            <button
              onClick={() => {
                const head = `<h1>${t('Product Details', 'بطاقة الصنف')} — ${p.product_name}</h1><div class="sub">${p.product_code || ''}${p.barcode ? ' · ' + p.barcode : ''}</div>
                  <div class="kv"><div>${t('Group', 'المجموعة')}: <b>${[p.brand, p.model, p.category].filter(Boolean).join(' · ') || '—'}</b></div><div>${t('Cost', 'التكلفة')}: <b>${money(p.price)}</b></div><div>${t('Selling price', 'سعر البيع')}: <b>${money(sell)}</b></div><div>${t('Balance', 'الرصيد')}: <b>${p.quantity}</b></div><div>${t('Stock value', 'قيمة المخزون')}: <b>${money(p.quantity * p.price)}</b></div></div>`;
                const movesT = `<h3>${t('Stock movements', 'حركات المخزون')}</h3><table><thead><tr><th>${t('Date', 'التاريخ')}</th><th>${t('Type', 'النوع')}</th><th>${t('Qty', 'الكمية')}</th><th>${t('Cost', 'التكلفة')}</th></tr></thead><tbody>${moves.length ? moves.map(m => `<tr><td>${(m.created_at || '').slice(0, 10)}</td><td>${moveLabel(m.move_type)}</td><td class="num ${m.qty >= 0 ? 'pos' : 'neg'}">${m.qty >= 0 ? '+' : ''}${m.qty}</td><td class="num">${m.unit_cost != null ? money(m.unit_cost) : '—'}</td></tr>`).join('') : `<tr><td colspan="4">${t('No movements', 'لا توجد حركات')}</td></tr>`}</tbody></table>`;
                const purT = purchases.length ? `<h3>${t('Linked purchases', 'المشتريات المرتبطة')}</h3><table><thead><tr><th>${t('Date', 'التاريخ')}</th><th>${t('Supplier', 'المورد')}</th><th>${t('Invoice', 'الفاتورة')}</th><th>${t('Qty', 'الكمية')}</th><th>${t('Cost', 'التكلفة')}</th></tr></thead><tbody>${purchases.map(pu => `<tr><td>${pu.date}</td><td>${pu.supplier_name || '—'}</td><td>${pu.invoice_no}/${pu.invoice_year}</td><td class="num pos">+${pu.qty}</td><td class="num">${money(pu.unit_cost)}</td></tr>`).join('')}</tbody></table>` : '';
                printDoc(`${t('Product Details', 'بطاقة الصنف')} — ${p.product_name}`, head + movesT + purT, isRTL);
              }}
              className="flex items-center gap-1.5 text-xs font-bold text-sky-400 hover:text-sky-300 px-2 py-1"
            ><Printer size={14} /> {t('Print', 'طباعة')}</button>
            <button onClick={onEdit} className="flex items-center gap-1.5 text-xs font-bold text-emerald-400 hover:text-emerald-300 px-2 py-1"><Edit2 size={14} /> {t('Edit', 'تعديل')}</button>
            <button onClick={onClose} className="text-slate-500 hover:text-white"><X size={20} /></button>
          </div>
        </div>

        <div className="p-5 space-y-4">
          {/* basic */}
          <div className="flex items-start gap-3">
            <ProductThumb src={p.product_image_url} alt={p.product_name} sizeCls="w-16 h-16" iconSize={22} roundedCls="rounded-xl" t={t} />
            <div className="min-w-0">
              <div className="text-white font-black text-lg leading-tight">{p.product_name}</div>
              <div className="text-xs text-slate-500 font-mono mt-1">{p.product_code}{p.barcode ? ` · ${p.barcode}` : ''}</div>
              <div className="text-xs text-slate-400 mt-1">{[p.brand, p.model, p.category].filter(Boolean).join(' · ') || '—'}</div>
            </div>
          </div>

          {/* money */}
          <div className="grid grid-cols-3 gap-2">
            <Stat label={t('Unit Cost', 'التكلفة')} value={money(p.price)} />
            <Stat label={t('Selling Price', 'سعر البيع')} value={money(sell)} />
            <Stat label={t('Margin', 'الهامش')} value={`${margin.toFixed(1)}%`} tone="emerald" />
          </div>

          {/* stock */}
          <div className="grid grid-cols-2 gap-2">
            <Stat label={t('On Hand', 'الرصيد')} value={String(p.quantity)} tone={status === 'out_of_stock' ? 'red' : status === 'low_stock' ? 'amber' : 'emerald'} />
            <Stat label={t('Stock Value', 'قيمة المخزون')} value={money(p.quantity * p.price)} tone="emerald" />
            <Stat label={t('Reorder Level', 'حد إعادة الطلب')} value={p.reorder_level != null ? String(p.reorder_level) : '—'} />
            <Stat label={t('Min / Max', 'الأدنى / الأقصى')} value={`${p.min_quantity ?? '—'} / ${p.max_quantity ?? '—'}`} />
          </div>
          <div className={`text-sm font-bold ${statusColor}`}>{t('Status', 'الحالة')}: {statusLabel}{needsReorder(p) ? ` · ${t('Needs reorder', 'يحتاج إعادة طلب')}` : ''}</div>

          {/* extra attributes */}
          {p.attributes && typeof p.attributes === 'object' && Object.keys(p.attributes).length > 0 && (
            <div>
              <div className="text-xs font-bold text-slate-400 mb-2">{t('Attributes', 'خصائص إضافية')}</div>
              <div className="grid grid-cols-2 gap-2">
                {Object.entries(p.attributes).map(([k, v]) => (
                  <div key={k} className="bg-slate-800/40 rounded-lg px-3 py-2">
                    <div className="text-[10px] text-slate-500">{k}</div>
                    <div className="text-sm font-bold text-white mt-0.5 break-words">{String(v ?? '—') || '—'}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* movements */}
          <div>
            <div className="text-xs font-bold text-slate-400 mb-2">{t('Stock Movements', 'حركات المخزون')}</div>
            {loadingMoves ? (
              <div className="text-slate-600 text-xs py-3">{t('Loading…', 'جارٍ التحميل…')}</div>
            ) : moves.length === 0 ? (
              <div className="text-slate-600 text-xs py-3 bg-slate-800/40 rounded-lg px-3">{t('No recorded movements yet (purchases/returns log here).', 'لا توجد حركات مسجّلة بعد (المشتريات/المرتجعات تُسجَّل هنا).')}</div>
            ) : (
              <div className="space-y-1.5 max-h-72 overflow-y-auto">
                {moves.map((m) => (
                  <div key={m.id} className="flex items-center justify-between bg-slate-800/40 rounded-lg px-3 py-2 text-xs">
                    <div className="min-w-0">
                      <div className="text-slate-300">{moveLabel(m.move_type)}</div>
                      <div className="text-slate-600">{(m.created_at || '').slice(0, 10)}{m.unit_cost != null ? ` · ${money(m.unit_cost)}` : ''}</div>
                    </div>
                    <div className={`font-bold font-mono ${m.qty >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>{m.qty >= 0 ? '+' : ''}{m.qty}</div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* linked purchases */}
          <div>
            <div className="text-xs font-bold text-slate-400 mb-2">{t('Linked Purchases', 'المشتريات المرتبطة')}</div>
            {purchases.length === 0 ? (
              <div className="text-slate-600 text-xs py-3 bg-slate-800/40 rounded-lg px-3">{t('No purchases recorded for this item.', 'لا توجد مشتريات مسجّلة لهذا الصنف.')}</div>
            ) : (
              <div className="space-y-1.5 max-h-56 overflow-y-auto">
                {purchases.map((pu, i) => (
                  <div key={i} className="flex items-center justify-between bg-slate-800/40 rounded-lg px-3 py-2 text-xs">
                    <div className="min-w-0">
                      <div className="text-slate-300 truncate">{pu.supplier_name || '—'} <span className="font-mono text-slate-600">#{pu.invoice_no}/{pu.invoice_year}</span></div>
                      <div className="text-slate-600">{pu.date} · {t('cost', 'تكلفة')} {money(pu.unit_cost)}</div>
                    </div>
                    <div className="font-bold font-mono text-emerald-400">+{pu.qty}</div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* price history */}
          <div>
            <div className="text-xs font-bold text-slate-400 mb-2">{t('Price Change Log', 'سجل تغيّر الأسعار')}</div>
            {priceHist.length === 0 ? (
              <div className="text-slate-600 text-xs py-3 bg-slate-800/40 rounded-lg px-3">{t('No price changes recorded yet.', 'لا توجد تغييرات أسعار مسجّلة بعد.')}</div>
            ) : (
              <div className="space-y-1.5 max-h-56 overflow-y-auto">
                {priceHist.map((h) => (
                  <div key={h.id} className="bg-slate-800/40 rounded-lg px-3 py-2 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-500">{(h.created_at || '').slice(0, 10)}</span>
                      <span className={`text-[10px] px-1.5 py-0.5 rounded ${h.source === 'purchase' ? 'bg-blue-500/15 text-blue-400' : 'bg-slate-700 text-slate-300'}`}>{h.source === 'purchase' ? t('Purchase', 'شراء') : t('Manual', 'يدوي')}</span>
                    </div>
                    {h.new_cost != null && (h.old_cost ?? null) !== h.new_cost && (
                      <div className="text-slate-400 mt-0.5">{t('Cost', 'التكلفة')}: <span className="text-slate-500">{money(h.old_cost ?? 0)}</span> ← <span className="text-white font-bold">{money(h.new_cost)}</span></div>
                    )}
                    {h.new_selling != null && (h.old_selling ?? null) !== h.new_selling && (
                      <div className="text-slate-400 mt-0.5">{t('Selling', 'البيع')}: <span className="text-slate-500">{money(h.old_selling ?? 0)}</span> ← <span className="text-white font-bold">{money(h.new_selling)}</span></div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: 'emerald' | 'amber' | 'red' }) {
  const c = tone === 'emerald' ? 'text-emerald-400' : tone === 'amber' ? 'text-amber-400' : tone === 'red' ? 'text-red-400' : 'text-white';
  return (
    <div className="bg-slate-800/40 rounded-lg px-3 py-2">
      <div className="text-[10px] text-slate-500">{label}</div>
      <div className={`text-sm font-black ${c} mt-0.5`}>{value}</div>
    </div>
  );
}

// رأس عمود قابل للفرز
function SortHeader({ label, k, sortKey, sortDir, onSort }: {
  label: string; k: SortKey; sortKey: SortKey; sortDir: 'asc' | 'desc'; onSort: (k: SortKey) => void;
}) {
  const active = sortKey === k;
  return (
    <th scope="col" onClick={() => onSort(k)} className="p-4 text-slate-500 font-bold uppercase text-[10px] tracking-widest cursor-pointer select-none hover:text-slate-300 transition-colors">
      <span className="inline-flex items-center gap-1">
        {label}
        {active ? (sortDir === 'asc' ? <ChevronUp size={11} className="text-emerald-400" /> : <ChevronDown size={11} className="text-emerald-400" />) : <ArrowUpDown size={10} className="opacity-30" />}
      </span>
    </th>
  );
}
