import { ConfirmHost } from './ConfirmDialog';
import { prefetchRemotePrefs } from '../pages/branchSettings/printPrefsApi';
import { Fragment, useEffect, useState, useMemo, useRef } from 'react';
import { BrandLogo } from './brand/BrandLogo';
import { useTheme } from '../context/ThemeContext';
import {
  LayoutDashboard,
  MonitorSmartphone,
  Trash2,
  Package,
  Search,
  LogOut,
  Menu,
  Globe,
  Sparkles,
  Shield,
  ShoppingCart,
  ShoppingBag,
  Landmark,
  Bell,
  Store,
  Users,
  KeyRound,
  Settings,
  TrendingUp,
  ChevronRight,
  MoreHorizontal,
  User,
  Info,
  HeadphonesIcon,
  Lock,
  X,
  Building2,
  QrCode,
  FileBarChart,
  FolderOpen,
  Calculator,
  Inbox,
  Briefcase,
  Download,
  ArrowLeft, ArrowRight,
} from 'lucide-react';

import { supabase } from '../pages/lib/supabase';
import NotificationBell from '../context/NotificationBell';
import PrayerChip from './prayer/PrayerChip';
import { useOrgConfig } from '../context/OrgConfigContext';
import { zatcaAvailable } from '../pages/lib/zatcaScope';
import { featureVisible } from '../pages/lib/orgFeatures';
import OfflineBadge from './OfflineBadge';
import { countNew } from './landing/subscriptionApi';
import { useAuth } from '../context/AuthContext';
import { useLang } from '../context/LanguageContext';
import { buildLabel } from '../pwa/versionCheck';
import { ThemeToggle } from './ThemeToggle';
import { InspirationSettingsHost, openInspirationSettings } from './InspirationSettings';
import BranchSwitcher from './BranchSwitcher';
import TrialBanner from './TrialBanner';
import OrgReadinessBanner from './OrgReadinessBanner';
import InstallAppButton from '../pwa/InstallAppButton';
import { registerNavPages, type NavPageInput } from '../pages/lib/permModel';
import { smartMatch } from "../pages/lib/smartSearch";
import { startZatcaAutoSweep } from "../pages/lib/zatcaAutoSweep";
import ReturnChip from "./ReturnChip";
import { useNavHistory } from "./useNavHistory";
import { familyOf, hubActive, hubTarget, hubVisible, isFolded, isHiddenTab, navKey, toggleFold, visibleTabs } from "./navTabs";
import { tabIcon } from "./navTabIcons";

// ══════════════════════════════════════════════════════════════════════
// PAGE TYPE
// ══════════════════════════════════════════════════════════════════════

export type Page =
  | 'dashboard'
  | 'search'
  | 'inventory'
  | 'stock-adjustments'
  | 'branch-transfer'
  | 'goods-issue'
  | 'stock-in'
  | 'shelf-labels'
  | 'abc-analysis'
  | 'vehicle-fitment'
  | 'goods-receipts'
  | 'pre-close'
  | 'reorder'
  | 'item-quality'
  | 'item-alternates'
  | 'bank-reconciliation'
  | 'sales-targets'
  | 'sales-reps'
  | 'discount-rules'
  | 'receipt-allocation'
  | 'debit-note'
  | 'loyalty'
  | 'office'
  | 'profitability'
  | 'cash-forecast'
  | 'data-export'
  | 'zatca'
  | 'party-import'
  | 'installments'
  | 'item-movement'
  | 'inventory-analytics'
  | 'orders'
  | 'reports'
  | 'sales'
  | 'pos'
  | 'sales-invoice'
  | 'sales-reconciliation'
  | 'end-customers'
  | 'quotation'
  | 'quotation-followup'
  | 'price-lists'
  | 'delivery-notes'
  | 'purchases'
  | 'purchase-invoices'
  | 'purchase-orders'
  | 'purchase-reconciliation'
  | 'purchase-returns'
  | 'landed-cost'
  | 'supplier-payments'
  | 'fixed-expenses'
  | 'financial-report'
  | 'reports-center'
  | 'business-analytics'
  | 'monthly-financial'
  | 'manager-dashboard'
  | 'report-builder'
  | 'accounting'
  | 'alerts'
  | 'shop-settings'       // ← إعدادات الشركة والفروع
  | 'admin'
  | 'shops'
  | 'create-shop'
  | 'users'
  | 'permissions'
  | 'system-settings'
  | 'organizations'
  | 'subscription-requests'
  | 'branch-requests'
  | 'owner-devices'
  | 'trial-reset'
  | 'ai-read-quota'
  | 'account-status';

// ══════════════════════════════════════════════════════════════════════
// PAGE TITLES — عناوين الصفحات بالعربي والإنجليزي
// ══════════════════════════════════════════════════════════════════════

const pageTitles: Record<Page, { en: string; ar: string }> = {
  'dashboard':       { en: 'Dashboard',       ar: 'الرئيسية'        },
  'search':          { en: 'Store',         ar: 'المتجر'        },
  'inventory':       { en: 'Inventory',        ar: 'المخزون'         },
  'stock-adjustments': { en: 'Stock Adjustments', ar: 'الجرد والتسويات' },
  'branch-transfer': { en: 'Branch Stock Transfer', ar: 'التحويل المخزني بين الفروع' },
  'goods-issue': { en: 'Goods Issue Vouchers', ar: 'سندات إخراج البضاعة' },
  'stock-in': { en: 'Stock In Vouchers', ar: 'سندات إدخال البضاعة' },
  'shelf-labels': { en: 'Shelf Labels', ar: 'ملصقات الرف والباركود' },
  'abc-analysis': { en: 'ABC Analysis', ar: 'تحليل ABC للأصناف' },
  'vehicle-fitment': { en: 'Vehicle Fitment', ar: 'توافق المركبات' },
  'goods-receipts': { en: 'Goods Receipts', ar: 'سندات استلام البضاعة' },
  'pre-close': { en: 'Pre-close Check', ar: 'مراجعة ما قبل الإقفال' },
  'reorder': { en: 'Reorder Suggestions', ar: 'اقتراحات إعادة الطلب' },
  'item-quality': { en: 'Item Data Quality', ar: 'جودة بيانات الأصناف' },
  'item-alternates': { en: 'Item Alternatives', ar: 'بدائل الأصناف' },
  'bank-reconciliation': { en: 'Bank Reconciliation', ar: 'التسوية البنكية' },
  'discount-rules': { en: 'Discount Rules', ar: 'قواعد الخصم' },
  'receipt-allocation': { en: 'Link Receipts', ar: 'ربط السندات بالفواتير' },
  'debit-note': { en: 'Debit Notes', ar: 'إشعارات المدين' },
  'loyalty': { en: 'Loyalty Points', ar: 'نقاط الولاء' },
  'office': { en: 'Office Center', ar: 'مركز المكتب' },
  'profitability': { en: 'Sales Profitability', ar: 'ربحية المبيعات' },
  'cash-forecast': { en: 'Cash Flow Forecast', ar: 'توقع التدفق النقدي' },
  'data-export': { en: 'Data Export / Backup', ar: 'تصدير البيانات / نسخة احتياطية' },
  'zatca': { en: 'E-invoicing (ZATCA)', ar: 'الفوترة الإلكترونية (الزكاة)' },
  'party-import': { en: 'Import Customers & Suppliers', ar: 'استيراد العملاء والموردين' },
  'sales-targets': { en: 'Sales Targets & Commissions', ar: 'أهداف المبيعات والعمولات' },
  'sales-reps': { en: 'Salespeople', ar: 'المناديب' },
  'installments': { en: 'Installments', ar: 'الأقساط' },
  'item-movement':   { en: 'Item Movement',    ar: 'حركة الصنف'      },
  'inventory-analytics': { en: 'Inventory & Products Analytics', ar: 'مركز تقارير المخزون والأصناف' },
  'orders':          { en: 'Orders',           ar: 'الطلبات'         },
  'reports':         { en: 'Reports',          ar: 'التقارير'        },
  'sales':           { en: 'Sales',            ar: 'المبيعات'        },
  'pos':             { en: 'POS',              ar: 'نقاط البيع'      },
  'sales-invoice':   { en: 'New Sales Invoice', ar: 'فاتورة مبيعات جديدة' },
  'sales-reconciliation': { en: 'Sales Reconciliation', ar: 'تسوية المبيعات' },
  'end-customers': { en: 'Service-center customers', ar: 'عملاء مراكز الصيانة' },
  'quotation':       { en: 'Quotation',        ar: 'عرض سعر'         },
  'quotation-followup': { en: 'Quotation Follow-up', ar: 'متابعة عروض الأسعار' },
  'price-lists': { en: 'Price Lists', ar: 'قوائم الأسعار' },
  'delivery-notes':  { en: 'Delivery Notes',   ar: 'مذكرات التسليم'  },
  purchases: { en: 'Purchases', ar: 'المشتريات' },
  'purchase-invoices': { en: 'Purchase Invoices', ar: 'فواتير المشتريات' },
  'purchase-orders': { en: 'Purchase Orders',  ar: 'أوامر الشراء'    },
  'purchase-reconciliation': { en: 'Purchase Reconciliation', ar: 'تسوية المشتريات' },
  'purchase-returns':{ en: 'Purchase Returns',  ar: 'مرتجعات المشتريات' },
  'landed-cost': { en: 'Landed Cost', ar: 'تكلفة الاستيراد' },
  'supplier-payments': { en: 'Supplier Payments', ar: 'سداد الموردين' },
  'fixed-expenses': { en: 'Fixed Expenses', ar: 'المصروفات الثابتة' },
  'financial-report': { en: 'Financial Report', ar: 'التقرير المالي' },
  'reports-center':  { en: 'Reports Center',   ar: 'مركز التقارير'   },
  'business-analytics': { en: 'Business Analytics', ar: 'تحليلات الأعمال' },
  'monthly-financial': { en: 'Monthly Financial', ar: 'التقرير المالي الشهري' },
  'manager-dashboard': { en: 'Manager Dashboard', ar: 'لوحة المدير' },
  'report-builder': { en: 'Report Builder', ar: 'مُنشئ التقارير' },
  'accounting':      { en: 'Accounting',       ar: 'الحسابات'        },
  'alerts':          { en: 'Alerts',           ar: 'التنبيهات'       },
  'shop-settings':   { en: 'Company & Branch Settings', ar: 'إعدادات الشركة والفروع' },
  'admin':           { en: 'Platform Management',  ar: 'إدارة المنصة'     },
  'shops':           { en: 'Shops',            ar: 'المنشآت'         },
  'create-shop':     { en: 'Create Shop',      ar: 'إضافة منشأة'       },
  'users':           { en: 'Users',            ar: 'المستخدمون'      },
  'permissions':     { en: 'Permissions',      ar: 'إدارة الصلاحيات' },
  'system-settings': { en: 'Platform Settings',  ar: 'إعدادات المنصة'  },
  'organizations':   { en: 'Organizations',    ar: 'المجموعات'       },
  'subscription-requests': { en: 'Subscription Requests', ar: 'طلبات الاشتراك' },
  'branch-requests': { en: 'Branch Requests', ar: 'طلبات الفروع' },
  'owner-devices': { en: 'Device Tracking', ar: 'تتبع الأجهزة' },
  'trial-reset': { en: 'Reset Trial Data', ar: 'تصفير بيانات التجربة' },
  'ai-read-quota': { en: 'AI Invoice Reading', ar: 'قراءة الفواتير بالذكاء الاصطناعي' },
  'account-status': { en: 'Accounts & Trial', ar: 'حالة الحسابات والتجربة' },
};

// ══════════════════════════════════════════════════════════════════════
// TYPES
// ══════════════════════════════════════════════════════════════════════

type Notification = {
  id: string;
  shop_id: number;
  title: string;
  message: string;
  type: string;
  is_read: boolean;
  created_at: string;
};

type LayoutProps = {
  page: Page;
  setPage: (p: Page) => void;
  accSection?: string;                       // القسم النشط داخل الحسابات
  setAccSection?: (s: string) => void;
  children: React.ReactNode;
};

type NavItem = {
  id: Page;
  icon: React.ReactNode;
  label: string;
  labelAr: string;
  adminOnly: boolean;
};

type NavSection = {
  titleEn: string;
  titleAr: string;
  adminOnly: boolean;
  items: NavItem[];
};

// ══════════════════════════════════════════════════════════════════════
// NAV SECTIONS
// ══════════════════════════════════════════════════════════════════════

const navSections: NavSection[] = [
  {
    titleEn: 'Platform',
    titleAr: 'المنصة',
    adminOnly: true,
    items: [
      { id: 'admin',             icon: <Shield size={17} />,       label: 'Platform Management',  labelAr: 'إدارة المنصة',     adminOnly: true },
      { id: 'subscription-requests', icon: <Inbox size={17} />,    label: 'Subscription Requests', labelAr: 'طلبات الاشتراك', adminOnly: true },
      { id: 'branch-requests',     icon: <Inbox size={17} />,        label: 'Branch Requests',      labelAr: 'طلبات الفروع',     adminOnly: true },
    ],
  },
  {
    titleEn: 'Tenants',
    titleAr: 'العملاء والمنشآت',
    adminOnly: true,
    items: [
      { id: 'organizations',     icon: <Building2 size={17} />,    label: 'Organizations',    labelAr: 'المجموعات',       adminOnly: true },
      { id: 'shops',             icon: <Store size={17} />,        label: 'Shops',            labelAr: 'المنشآت',         adminOnly: true },
      { id: 'create-shop',       icon: <Store size={17} />,        label: 'Create Shop',      labelAr: 'إضافة منشأة',       adminOnly: true },
    ],
  },
  {
    titleEn: 'Access',
    titleAr: 'المستخدمون والصلاحيات',
    adminOnly: true,
    items: [
      { id: 'users',             icon: <Users size={17} />,        label: 'Users',            labelAr: 'المستخدمون',      adminOnly: true },
      { id: 'permissions',       icon: <KeyRound size={17} />,     label: 'Permissions',      labelAr: 'إدارة الصلاحيات', adminOnly: true },
    ],
  },
  {
    titleEn: 'System',
    titleAr: 'النظام',
    adminOnly: true,
    items: [
      { id: 'system-settings',   icon: <Settings size={17} />,     label: 'Platform Settings',  labelAr: 'إعدادات المنصة',  adminOnly: true },
      { id: 'owner-devices',     icon: <MonitorSmartphone size={17} />, label: 'Device Tracking', labelAr: 'تتبع الأجهزة', adminOnly: true },
      { id: 'trial-reset',       icon: <Trash2 size={17} />,       label: 'Reset Trial Data', labelAr: 'تصفير بيانات التجربة', adminOnly: true },
      { id: 'ai-read-quota',     icon: <Sparkles size={17} />,     label: 'AI Invoice Reading', labelAr: 'قراءة الفواتير بالذكاء الاصطناعي', adminOnly: true },
      { id: 'account-status',    icon: <Shield size={17} />,       label: 'Accounts & Trial', labelAr: 'حالة الحسابات والتجربة', adminOnly: true },
    ],
  },
  {
    titleEn: 'Operations',
    titleAr: 'العمليات',
    adminOnly: false,
    items: [
      { id: 'dashboard',     icon: <LayoutDashboard size={17} />, label: 'Dashboard',      labelAr: 'الرئيسية',       adminOnly: false },
      { id: 'search',        icon: <Search size={17} />,          label: 'Store',       labelAr: 'المتجر',       adminOnly: false },
      { id: 'inventory',     icon: <Package size={17} />,         label: 'Inventory',      labelAr: 'المخزون',        adminOnly: false },
      { id: 'orders',        icon: <ShoppingCart size={17} />,    label: 'Orders',         labelAr: 'الطلبات',        adminOnly: false },
      { id: 'reports',       icon: <TrendingUp size={17} />,      label: 'Reports',        labelAr: 'التقارير',       adminOnly: false },
      { id: 'sales-reconciliation', icon: <TrendingUp size={17} />, label: 'Sales Reconciliation', labelAr: 'تسوية المبيعات', adminOnly: false },
      { id: 'purchases', icon: <ShoppingBag size={17} />, label: 'Purchases', labelAr: 'المشتريات', adminOnly: false },
      { id: 'fixed-expenses', icon: <Landmark size={17} />, label: 'Fixed Expenses', labelAr: 'المصروفات الثابتة', adminOnly: false },
      { id: 'financial-report', icon: <FileBarChart size={17} />, label: 'Financial Report', labelAr: 'التقرير المالي', adminOnly: false },
      { id: 'reports-center', icon: <FolderOpen size={17} />, label: 'Reports Center', labelAr: 'مركز التقارير', adminOnly: false },
      { id: 'accounting', icon: <Calculator size={17} />, label: 'Accounting', labelAr: 'الحسابات', adminOnly: false },
      { id: 'alerts',        icon: <Bell size={17} />,            label: 'Alerts',         labelAr: 'التنبيهات',      adminOnly: false },
      { id: 'shop-settings', icon: <QrCode size={17} />,          label: 'Company & Branch Settings',  labelAr: 'إعدادات الشركة والفروع',  adminOnly: false },
      { id: 'branch-requests', icon: <Inbox size={17} />,           label: 'Branch Requests',            labelAr: 'طلبات الفروع',            adminOnly: false },
    ],
  },
];

// ══════════════════════════════════════════════════════════════════════
// OPERATIONS NAV (مجموعات قابلة للتوسّع لغير الأدمن)
// ══════════════════════════════════════════════════════════════════════
type OpChild = { labelEn: string; labelAr: string; page?: Page; section?: string; placeholder?: boolean; /** معرّف صلاحية مستقل لقسم داخل الحسابات (يظهر في نافذة الصلاحيات) */ perm?: string; /** اسم مختلف في القائمة الجانبية فقط (للمحاور التي تجمع عدة صفحات)؛ البحث يبقى بالاسم الأصلي */ navEn?: string; navAr?: string };
type OpEntry =
  | { type: 'item'; id: Page; icon: React.ReactNode; labelEn: string; labelAr: string }
  | { type: 'group'; key: string; icon: React.ReactNode; labelEn: string; labelAr: string; homePage?: Page; homeSection?: string; children: OpChild[] };

const OPERATIONS: OpEntry[] = [
  { type: 'item', id: 'dashboard', icon: <LayoutDashboard size={17} />, labelEn: 'Dashboard', labelAr: 'الرئيسية' },
  { type: 'group', key: 'sales', icon: <TrendingUp size={17} />, labelEn: 'Sales', labelAr: 'المبيعات', homePage: 'sales-invoice', children: [
    { labelEn: 'Sales',                labelAr: 'المبيعات',       page: 'sales-invoice', navEn: 'Sales Invoices', navAr: 'فواتير المبيعات' },
    { labelEn: 'POS',                  labelAr: 'نقاط البيع',     page: 'pos' },
    { labelEn: 'Quotation',            labelAr: 'عرض سعر',        page: 'quotation', navEn: 'Quotations', navAr: 'عروض الأسعار' },
    { labelEn: 'Quotation Follow-up',  labelAr: 'متابعة عروض الأسعار', page: 'quotation-followup' },
    { labelEn: 'Price Lists',          labelAr: 'قوائم الأسعار',    page: 'price-lists' },
    { labelEn: 'Delivery Notes',       labelAr: 'مذكرات التسليم', page: 'delivery-notes' },
    { labelEn: 'Sales Returns',        labelAr: 'مرتجعات المبيعات', section: 'sales-returns', perm: 'sales-returns' },
    { labelEn: 'Debit Notes', labelAr: 'إشعارات المدين', page: 'debit-note' },
    { labelEn: 'Installments', labelAr: 'الأقساط', page: 'installments' },
    { labelEn: 'Link Receipts', labelAr: 'ربط السندات بالفواتير', page: 'receipt-allocation' },
    { labelEn: 'Service-center customers', labelAr: 'عملاء مراكز الصيانة', page: 'end-customers' },
    { labelEn: 'Salespeople', labelAr: 'المناديب', page: 'sales-reps', navEn: 'Reps & Customers', navAr: 'المناديب والعملاء' },
    { labelEn: 'Targets & Commissions', labelAr: 'الأهداف والعمولات', page: 'sales-targets' },
    { labelEn: 'Discount Rules', labelAr: 'قواعد الخصم', page: 'discount-rules' },
    { labelEn: 'Loyalty Points', labelAr: 'نقاط الولاء', page: 'loyalty' },
    { labelEn: 'Sales by Items', labelAr: 'المبيعات بالأصناف', section: 'sales-items', perm: 'sales-items' },
    { labelEn: 'POS Ledger',           labelAr: 'دفتر نقاط البيع', section: 'pos-ledger', perm: 'pos-ledger' },
  ] },
  { type: 'group', key: 'purchases', icon: <ShoppingBag size={17} />, labelEn: 'Purchases', labelAr: 'المشتريات', homePage: 'purchase-invoices', children: [
    { labelEn: 'Purchase Orders',         labelAr: 'أوامر الشراء',    page: 'purchase-orders' },
    { labelEn: 'Goods Receipts',          labelAr: 'استلام البضاعة',  page: 'goods-receipts' },
    { labelEn: 'Purchase Invoices',       labelAr: 'فواتير المشتريات', page: 'purchase-invoices' },
    { labelEn: 'Purchase Returns',        labelAr: 'مرتجعات المشتريات', page: 'purchase-returns' },
    { labelEn: 'Landed Cost',             labelAr: 'تكلفة الاستيراد',  page: 'landed-cost' },
    { labelEn: 'Supplier Payments',       labelAr: 'سداد الموردين',     page: 'supplier-payments' },
    { labelEn: 'Marketplace',             labelAr: 'سوق التوريد',      page: 'purchases' },
    { labelEn: 'Purchase Reconciliation', labelAr: 'تسوية المشتريات', page: 'purchase-reconciliation', placeholder: true },
  ] },
  { type: 'group', key: 'inventory', icon: <Package size={17} />, labelEn: 'Inventory', labelAr: 'المخزون', homePage: 'inventory', children: [
    { labelEn: 'Inventory',           labelAr: 'المخزون',          page: 'inventory', navEn: 'Items', navAr: 'الأصناف' },
    { labelEn: 'Item Movement',       labelAr: 'حركة الصنف',       page: 'item-movement' },
    { labelEn: 'Stock Count',         labelAr: 'الجرد والتسويات',  page: 'stock-adjustments' },
    { labelEn: 'Branch Transfer',     labelAr: 'تحويل بين الفروع', page: 'branch-transfer' },
    { labelEn: 'Goods Issue',         labelAr: 'إخراج بضاعة',      page: 'goods-issue' },
    { labelEn: 'Stock In',            labelAr: 'إدخال بضاعة',      page: 'stock-in' },
    { labelEn: 'Shelf Labels',        labelAr: 'ملصقات الرف',      page: 'shelf-labels' },
    { labelEn: 'Reorder Suggestions', labelAr: 'اقتراحات إعادة الطلب', page: 'reorder' },
    { labelEn: 'Item Data Quality',   labelAr: 'جودة الأصناف',      page: 'item-quality' },
    { labelEn: 'Item Alternatives',   labelAr: 'بدائل الأصناف',     page: 'item-alternates' },
    { labelEn: 'Inventory Reports',   labelAr: 'تقارير المخزون',   page: 'inventory-analytics' },
    { labelEn: 'ABC Analysis',        labelAr: 'تحليل ABC',        page: 'abc-analysis' },
    { labelEn: 'Vehicle Fitment',     labelAr: 'توافق المركبات',   page: 'vehicle-fitment' },
  ] },
  { type: 'item', id: 'search',    icon: <Search size={17} />,          labelEn: 'Store',     labelAr: 'المتجر' },
  { type: 'item', id: 'orders',    icon: <ShoppingCart size={17} />,    labelEn: 'Orders',    labelAr: 'الطلبات' },
  { type: 'group', key: 'accounting', icon: <Calculator size={17} />, labelEn: 'Accounting', labelAr: 'الحسابات', homePage: 'accounting', homeSection: 'dashboard', children: [
    { labelEn: 'Dashboard',      labelAr: 'لوحة التحكم',      section: 'dashboard' },
    { labelEn: 'Journal',        labelAr: 'القيود اليومية',   section: 'journal' },
    { labelEn: 'Parties',        labelAr: 'العملاء والموردين', section: 'parties' },
    { labelEn: 'Import Parties', labelAr: 'استيراد العملاء والموردين', page: 'party-import' },
    { labelEn: 'Treasury',       labelAr: 'الخزن والبنوك',    section: 'treasury' },
    { labelEn: 'Bank Reconciliation', labelAr: 'التسوية البنكية', page: 'bank-reconciliation' },
    { labelEn: 'Sales Reconciliation', labelAr: 'تسوية المبيعات', page: 'sales-reconciliation' },
    { labelEn: 'Ledger',         labelAr: 'كشف حساب',         section: 'ledger', navEn: 'Accounting Reports', navAr: 'التقارير المحاسبية' },
    { labelEn: 'Trial Balance',  labelAr: 'ميزان المراجعة',   section: 'trial' },
    { labelEn: 'Statements',     labelAr: 'القوائم المالية',   section: 'statements' },
    { labelEn: 'VAT Return',     labelAr: 'إقرار الضريبة',    section: 'vat' },
    { labelEn: 'Assets',         labelAr: 'الأصول',           section: 'assets', navEn: 'Assets & Expenses', navAr: 'الأصول والمصروفات' },
    { labelEn: 'Prepaid Expenses', labelAr: 'المصروفات المقدمة', section: 'prepaid' },
    { labelEn: 'Fixed Expenses', labelAr: 'المصروفات الثابتة', page: 'fixed-expenses' },
    { labelEn: 'Data Integrity', labelAr: 'سلامة البيانات',   section: 'integrity', navEn: 'Control & Closing', navAr: 'الرقابة والإقفال' },
    { labelEn: 'Period Closing', labelAr: 'إقفال الفترات',    section: 'period' },
    { labelEn: 'Approvals',      labelAr: 'الاعتمادات',      section: 'approvals' },
    { labelEn: 'Audit Log',      labelAr: 'سجل التدقيق',     section: 'audit' },
    { labelEn: 'Chart',          labelAr: 'دليل الحسابات',    section: 'chart', navEn: 'Setup', navAr: 'الإعداد المحاسبي' },
    { labelEn: 'Opening Balances', labelAr: 'الأرصدة الافتتاحية', section: 'opening' },
  ] },
  { type: 'item', id: 'zatca', icon: <QrCode size={17} />, labelEn: 'E-invoicing (ZATCA)', labelAr: 'الفوترة الإلكترونية (الزكاة)' },
  { type: 'group', key: 'reports', icon: <FileBarChart size={17} />, labelEn: 'Reports', labelAr: 'التقارير', homePage: 'reports-center', children: [
    { labelEn: 'Reports Center',   labelAr: 'مركز التقارير',  page: 'reports-center' },
    { labelEn: 'Pre-close Check', labelAr: 'مراجعة ما قبل الإقفال', page: 'pre-close' },
    { labelEn: 'Business Analytics', labelAr: 'تحليلات الأعمال', page: 'business-analytics' },
    { labelEn: 'Sales Profitability', labelAr: 'ربحية المبيعات', page: 'profitability' },
    { labelEn: 'Cash Flow Forecast', labelAr: 'توقع التدفق النقدي', page: 'cash-forecast' },
    { labelEn: 'Manager Dashboard', labelAr: 'لوحة المدير', page: 'manager-dashboard' },
    { labelEn: 'Monthly Financial', labelAr: 'التقرير المالي الشهري', page: 'monthly-financial' },
    { labelEn: 'Report Builder', labelAr: 'مُنشئ التقارير', page: 'report-builder' },
    { labelEn: 'Financial Report (Ops)', labelAr: 'التقرير التشغيلي (التوصيل)', page: 'financial-report' },
    { labelEn: 'Reports',          labelAr: 'التقارير',       page: 'reports' },
  ] },
  { type: 'item', id: 'office', icon: <Briefcase size={17} />, labelEn: 'Office Center', labelAr: 'مركز المكتب' },
  { type: 'item', id: 'data-export', icon: <Download size={17} />, labelEn: 'Data Export', labelAr: 'تصدير البيانات' },
  { type: 'item', id: 'alerts',        icon: <Bell size={17} />,   labelEn: 'Alerts',        labelAr: 'التنبيهات' },
  { type: 'item', id: 'shop-settings', icon: <QrCode size={17} />, labelEn: 'Company & Branch Settings', labelAr: 'إعدادات الشركة والفروع' },
  { type: 'item', id: 'branch-requests', icon: <Inbox size={17} />, labelEn: 'Branch & Employee Requests', labelAr: 'طلبات الفروع والموظفين' },
];

/**
 * مقاطع القائمة الجانبية: كل إدخال يتبع مقطعًا، ويظهر عنوان المقطع قبل أول إدخال ظاهر منه فقط
 * (فلا يبقى عنوان يتيم إن لم تُمنح صلاحية أي صفحة فيه). مقطع التشغيل يقع تحت عنوان «العمليات» الأصلي بلا عنوان إضافي.
 */
export type NavSec = 'ops' | 'market' | 'finance' | 'admin';
export const NAV_SEC_TITLE: Record<NavSec, { en: string; ar: string } | null> = {
  ops: null,
  market: { en: 'Marketplace', ar: 'السوق' },
  finance: { en: 'Finance', ar: 'المالية' },
  admin: { en: 'Administration', ar: 'الإدارة' },
};
export const NAV_SEC_OF: Record<string, NavSec> = {
  dashboard: 'ops', sales: 'ops', purchases: 'ops', inventory: 'ops',
  search: 'market', orders: 'market',
  accounting: 'finance', zatca: 'finance', reports: 'finance',
  office: 'admin', 'data-export': 'admin', alerts: 'admin', 'shop-settings': 'admin', 'branch-requests': 'admin',
};
/** معرّفات إدخالات القائمة بترتيبها (للاختبار). */
export const operationsNavOrder = (): string[] => OPERATIONS.map((e) => (e.type === 'group' ? e.key : e.id));
/** أطفال كل مجموعة بترتيبهم (للاختبار). */
export const operationsChildKeys = (key: string): string[] => {
  const g = OPERATIONS.find((e) => e.type === 'group' && e.key === key);
  return g && g.type === 'group' ? g.children.map((c) => c.section ?? c.page ?? '') : [];
};

// صفحات «قريبًا» — مسموح بها للجميع دون صلاحية خاصة (حتى لا يعيد التوجيه طردها)
const PLACEHOLDER_PAGES: Page[] = ['sales', 'purchase-reconciliation'];

// ══════════════════════════════════════════════════════════════════════
// BOTTOM NAV
// ══════════════════════════════════════════════════════════════════════

type BottomNavItem =
  | { type: 'page'; id: Page; icon: React.ReactNode; labelEn: string; labelAr: string }
  | { type: 'more'; icon: React.ReactNode; labelEn: string; labelAr: string };

const shopBottomItems: BottomNavItem[] = [
  { type: 'page', id: 'dashboard', icon: <LayoutDashboard size={22} />, labelEn: 'Home',      labelAr: 'الرئيسية' },
  { type: 'page', id: 'inventory', icon: <Package size={22} />,         labelEn: 'Inventory', labelAr: 'المخزون'  },
  { type: 'page', id: 'search',    icon: <Search size={22} />,          labelEn: 'Search',    labelAr: 'بحث'      },
  { type: 'page', id: 'orders',    icon: <ShoppingCart size={22} />,    labelEn: 'Orders',    labelAr: 'الطلبات'  },
  { type: 'more',                  icon: <MoreHorizontal size={22} />,  labelEn: 'More',      labelAr: 'المزيد'   },
];

const adminBottomItems: BottomNavItem[] = [
  { type: 'page', id: 'admin',         icon: <Shield size={22} />,        labelEn: 'Platform',  labelAr: 'المنصة'     },
  { type: 'page', id: 'shops',         icon: <Store size={22} />,         labelEn: 'Shops',  labelAr: 'المنشآت'    },
  { type: 'page', id: 'organizations', icon: <Building2 size={22} />,   labelEn: 'Groups', labelAr: 'المجموعات'  },
  { type: 'page', id: 'users',         icon: <Users size={22} />,         labelEn: 'Users',  labelAr: 'المستخدمون' },
  { type: 'more',                       icon: <MoreHorizontal size={22} />,labelEn: 'More',   labelAr: 'المزيد'     },
];

// ══════════════════════════════════════════════════════════════════════
// SMALL COMPONENTS
// ══════════════════════════════════════════════════════════════════════

const SidebarDivider = () => (
  <div className="mx-3 my-2 border-t border-slate-700/40" />
);

const SectionLabel = ({ label }: { label: string }) => (
  <p className="px-4 pt-3 pb-1 text-[10px] font-semibold uppercase tracking-widest text-slate-500 select-none">
    {label}
  </p>
);

const NavButton = ({
  item, isActive, label, onClick, badge,
}: {
  item: NavItem; isActive: boolean; label: string; onClick: () => void; badge?: number;
}) => (
  <button
    onClick={onClick}
    data-nav-item
    data-active={isActive ? 'true' : 'false'}
    className={`group w-full flex items-center gap-3 px-4 py-2.5 rounded-xl text-sm font-medium transition-all duration-200 relative ${
      isActive
        ? 'bg-blue-600 text-white shadow-md shadow-blue-500/25'
        : 'text-slate-400 hover:bg-slate-800/70 hover:text-slate-100'
    }`}
  >
    {isActive && (
      <span className="absolute left-0 top-1/2 -translate-y-1/2 w-[3px] h-5 bg-blue-300 rounded-r-full" />
    )}
    <span className={`flex-shrink-0 transition-all duration-200 ${isActive ? 'text-white' : 'text-slate-500 group-hover:text-slate-300'}`}>
      {item.icon}
    </span>
    <span className="flex-1 text-left">{label}</span>
    {!!badge && badge > 0 && (
      <span className="min-w-[20px] rounded-full bg-red-500 px-1.5 py-0.5 text-center text-[10px] font-black leading-none text-white" aria-label={`${badge} new`}>{badge > 99 ? '99+' : badge}</span>
    )}
    {!isActive && (
      <ChevronRight size={13} className="opacity-0 group-hover:opacity-40 transition-opacity duration-200 flex-shrink-0" />
    )}
  </button>
);

// ══════════════════════════════════════════════════════════════════════
// COMMAND PALETTE (بحث عام Ctrl+K)
// ══════════════════════════════════════════════════════════════════════
type Cmd = { id: string; labelAr: string; labelEn: string; group: string; run: () => void };

type PalAcc = { id: number; code: string; name: string; name_en?: string | null; is_group?: boolean };

function CommandPalette({ commands, onClose, lang, accounts = [], onPickAccount }: { commands: Cmd[]; onClose: () => void; lang: 'ar' | 'en'; accounts?: PalAcc[]; onPickAccount?: (a: PalAcc) => void }) {
  const [q, setQ] = useState('');
  const [idx, setIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const activeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => { inputRef.current?.focus(); }, []);

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return commands;
    const pages = commands.filter((c) => smartMatch(s, c.labelAr, c.labelEn, c.group));
    // أي حساب في دليل الحسابات (يفتح كشف حسابه)
    const grp = lang === 'ar' ? 'حساب' : 'Account';
    const accs: Cmd[] = onPickAccount
      ? accounts.filter((a) => smartMatch(s, a.code, a.name, a.name_en ?? '')).slice(0, 30).map((a) => ({
          id: `acc:${a.id}`, labelAr: `${a.code} — ${a.name}`, labelEn: `${a.code} — ${a.name_en || a.name}`, group: grp,
          run: () => onPickAccount(a),
        }))
      : [];
    return [...pages, ...accs];
  }, [q, commands, accounts, onPickAccount, lang]);

  useEffect(() => { setIdx(0); }, [q]);
  useEffect(() => { activeRef.current?.scrollIntoView({ block: 'nearest' }); }, [idx]);

  const run = (c?: Cmd) => { if (c) { c.run(); onClose(); } };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setIdx((i) => Math.min(i + 1, filtered.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setIdx((i) => Math.max(i - 1, 0)); }
    else if (e.key === 'Enter') { e.preventDefault(); run(filtered[idx]); }
    else if (e.key === 'Escape') { e.preventDefault(); onClose(); }
  };

  return (
    <div className="fixed inset-0 z-[100] bg-black/60 backdrop-blur-sm flex items-start justify-center pt-[12vh] px-4" dir={lang === 'ar' ? 'rtl' : 'ltr'} onClick={onClose}>
      <div className="w-full max-w-lg bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl overflow-hidden" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 px-4 py-3 border-b border-slate-800">
          <Search size={16} className="text-slate-500 flex-shrink-0" />
          <input ref={inputRef} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onKey} placeholder={lang === 'ar' ? 'ابحث عن صفحة أو قسم أو حساب…' : 'Search for a page or section…'} className="flex-1 bg-transparent text-white text-sm outline-none placeholder:text-slate-600" />
          <kbd className="text-[10px] text-slate-500 border border-slate-700 rounded px-1.5 py-0.5 flex-shrink-0">Esc</kbd>
        </div>
        <div className="max-h-[52vh] overflow-y-auto py-1">
          {filtered.length === 0 ? (
            <div className="px-4 py-6 text-center text-slate-500 text-sm">{lang === 'ar' ? 'لا توجد نتائج' : 'No results'}</div>
          ) : (
            filtered.map((c, i) => (
              <button
                key={c.id}
                ref={i === idx ? activeRef : null}
                onMouseEnter={() => setIdx(i)}
                onClick={() => run(c)}
                className={`w-full flex items-center gap-2 px-4 py-2.5 text-right transition-colors ${i === idx ? 'bg-blue-600 text-[#fff]' : 'text-slate-300 hover:bg-slate-800/60'}`}
              >
                <span className="flex-1 text-sm font-medium">{lang === 'ar' ? c.labelAr : c.labelEn}</span>
                <span className={`text-[10px] ${i === idx ? 'text-blue-100' : 'text-slate-500'}`}>{c.group}</span>
              </button>
            ))
          )}
        </div>
        <div className="px-4 py-2 border-t border-slate-800 flex items-center gap-3 text-[10px] text-slate-500">
          <span>{lang === 'ar' ? '↑↓ للتنقّل' : '↑↓ Navigate'}</span><span>{lang === 'ar' ? '↵ للفتح' : '↵ Open'}</span><span>Ctrl/⌘ + K</span>
        </div>
      </div>
    </div>
  );
}

// ══════════════════════════════════════════════════════════════════════
// MAIN LAYOUT
// ══════════════════════════════════════════════════════════════════════

// صلاحية الصفحة مع الأسماء المرتبطة: الصفحات الجديدة تُمنح تلقائيًا لمن لديه صلاحية صفحة قريبة منها
const PERM_ALIASES: Record<string, string[]> = {
  'inventory-analytics': ['inventory', 'item-movement', 'reports-center', 'reports'],
  'item-movement': ['inventory', 'inventory-analytics'],
  'branch-transfer': ['inventory', 'stock-adjustments'],
  'goods-issue': ['inventory', 'stock-adjustments'],
  'stock-in': ['inventory', 'stock-adjustments'],
  'shelf-labels': ['inventory', 'stock-adjustments'],
  'abc-analysis': ['inventory', 'inventory-analytics', 'reports'],
  'vehicle-fitment': ['inventory', 'stock-adjustments'],
  'goods-receipts': ['purchase-orders', 'purchases'],
  'quotation-followup': ['quotation', 'sales-invoice', 'accounting'],
  'price-lists': ['quotation', 'sales-invoice', 'accounting'],
  'pre-close': ['reports', 'reports-center', 'accounting'],
  'reorder': ['inventory', 'stock-adjustments'],
  'item-quality': ['inventory', 'stock-adjustments'],
  'item-alternates': ['inventory', 'stock-adjustments'],
  'bank-reconciliation': ['accounting'],
  'sales-targets': ['sales-invoice', 'accounting'],
  'sales-reps': ['sales-invoice', 'accounting'],
  'discount-rules': ['sales-invoice', 'accounting'],
  'receipt-allocation': ['sales-invoice', 'accounting'],
  'debit-note': ['sales-invoice', 'accounting'],
  'loyalty': ['sales-invoice', 'accounting'],
  'office': ['accounting'],
  'profitability': ['reports', 'reports-center', 'accounting'],
  'cash-forecast': ['reports', 'reports-center', 'accounting'],
  'data-export': ['accounting'],
  'zatca': ['accounting'],
  'manager-dashboard': ['reports-center', 'reports', 'monthly-financial', 'accounting'],
  'party-import': ['accounting'],
  'installments': ['sales-invoice', 'accounting'],
  'landed-cost': ['purchase-invoices', 'accounting'],
};
const hasPerm = (perms: string[] | null, id: string): boolean =>
  !perms || perms.includes(id) || (PERM_ALIASES[id] || []).some((a) => perms.includes(a));

// قسم داخل الحسابات له صلاحية مستقلة: يلزم وجود معرّفه صراحةً (لا يكفي «الحسابات»)
const SECTION_PERM: Record<string, string> = Object.fromEntries(
  OPERATIONS.flatMap((e) => (e.type === 'group' ? e.children.filter((c) => c.perm && c.section).map((c) => [c.section!, c.perm!]) : [])),
);
const sectionAllowed = (perms: string[] | null, section: string): boolean => !SECTION_PERM[section] || !perms || perms.includes(SECTION_PERM[section]);

// تسجيل تلقائي لكل صفحة في القائمة الجانبية داخل نموذج الصلاحيات (صفحة جديدة = صف جديد تلقائيًا)
const NAV_GROUP_MAP: Record<string, string> = { inventory: 'ops', sales: 'sales', purchases: 'purch', reports: 'fin', accounting: 'fin' };
registerNavPages(OPERATIONS.flatMap((e): NavPageInput[] => {
  if (e.type === 'item') return [{ id: e.id, ar: e.labelAr, en: e.labelEn, group: 'ops' }];
  const g = NAV_GROUP_MAP[e.key] || e.key;
  return e.children.flatMap((c): NavPageInput[] => {
    const id = c.perm || (c.page && !c.placeholder ? c.page : '');
    return id ? [{ id, ar: c.labelAr, en: c.labelEn, group: g, groupAr: e.labelAr, groupEn: e.labelEn }] : [];
  });
}));

// صلاحية مستقلة لبيانات البنوك في مركز المكتب (تظهر في نموذج الصلاحيات)
registerNavPages([{ id: 'office-bank', ar: 'بيانات البنوك في مركز المكتب', en: 'Office Center bank details', group: 'ops' }]);

export default function Layout({ page, setPage, accSection, setAccSection, children }: LayoutProps) {
  const { signOut, isAdmin, ownedShopId, permissions, branches, readOnly } = useAuth();
  const { cfg: orgCfg, loading: orgCfgLoading } = useOrgConfig();
  const fitmentOk = featureVisible(orgCfg.features, 'vehicle_fitment', orgCfgLoading); // نشاط قطع الغيار مفعّل للشركة
  const zatcaOk = zatcaAvailable(orgCfg.country, orgCfgLoading); // الفوترة الإلكترونية للمؤسسات السعودية فقط
  // صلاحية مفتاح تبويب/إدخال: صفحة عادية أو قسم من الحسابات
  const canKey = (k: string): boolean => {
    if (k.startsWith('accounting:')) { const sec = k.slice(11); return SECTION_PERM[sec] ? sectionAllowed(permissions, sec) : (!permissions || permissions.includes('accounting')); }
    return hasPerm(permissions, k);
  };
  const goKey = (k: string): void => {
    if (k.startsWith('accounting:')) { setAccSection?.(k.slice(11)); setPage('accounting'); } else { setPage(k as Page); }
  };
  const { lang, setLang, t, isRTL }       = useLang();
  const nav = useNavHistory(page, accSection, (e) => { if (e.section) setAccSection?.(e.section); setPage(e.page as Page); });
  // عدد طلبات الاشتراك الجديدة (للأدمن فقط) — يظهر كشارة بجانب البند
  const [newSubReqs, setNewSubReqs] = useState(0);
  useEffect(() => {
    if (!isAdmin) return;
    let alive = true;
    const run = () => { void countNew().then((n) => { if (alive) setNewSubReqs(n); }); };
    run();
    const id = window.setInterval(run, 60000);
    window.addEventListener('mihwar:sub-requests-changed', run);
    return () => { alive = false; window.clearInterval(id); window.removeEventListener('mihwar:sub-requests-changed', run); };
  }, [isAdmin]);
  // تفضيلات الطباعة المحفوظة على الخادم (تُحمَّل مرة لتسري على كل الأجهزة)
  useEffect(() => { void prefetchRemotePrefs(true); }, [ownedShopId]);
  // Silent auto-send of pending ZATCA documents (offline sales / connection loss). Only acts if the user has an active unit.
  const branchKey = (branches ?? []).map((b) => b.id).join(',');
  useEffect(() => startZatcaAutoSweep((branches ?? []).map((b) => b.id), readOnly), [branchKey, readOnly]); // eslint-disable-line react-hooks/exhaustive-deps
  // حسابات البنوك للطباعة (عرض السعر/فاتورة المبيعات): تُحمَّل مرة لكل منشأة وتفشل بصمت
  useEffect(() => {
    if (!ownedShopId) return;
    let off = false;
    void (async () => {
      try {
        const DBm = await import('../pages/lib/accountingDb');
        const org = await DBm.getOrgForBranch(ownedShopId as number);
        if (!org || off) return;
        const [{ fetchBanks }, { setPrintBanks }] = await Promise.all([import('../pages/lib/orgBanks'), import('../pages/lib/orgBanksLogic')]);
        const r = await fetchBanks(org.id);
        if (!off) setPrintBanks(r.rows);
      } catch { /* لا يمنع الطباعة */ }
    })();
    return () => { off = true; };
  }, [ownedShopId]);
  const { theme } = useTheme();
  // طيّ مجموعة القائمة: الضغط على المجموعة وهي مفتوحة يطويها؛ يُسجَّل موضع الصفحة وقت الطيّ فيُلغى الطيّ تلقائيًا عند أي تنقّل.
  const [foldedAt, setFoldedAt] = useState<Record<string, string>>({});
  const [sidebarOpen, setSidebarOpen]     = useState(false);
  const [showMore,    setShowMore]         = useState(false);
  const [cmdOpen,     setCmdOpen]          = useState(false);
  const [palAccounts, setPalAccounts]      = useState<PalAcc[]>([]);
  const palLoaded = useRef<number | null>(null);
  const [notifications, setNotifications] = useState<Notification[]>([]);

  // فتح/إغلاق البحث العام بـ Ctrl/⌘ + K
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && (e.key === 'k' || e.key === 'K')) { e.preventDefault(); setCmdOpen((v) => !v); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // تحميل دليل الحسابات عند أول فتح للبحث العام (لمن لديه صلاحية كشف الحساب)
  const canLedger = !!ownedShopId && (isAdmin || ((!permissions || permissions.includes('accounting')) && sectionAllowed(permissions, 'ledger')));
  useEffect(() => {
    if (!cmdOpen || !canLedger || palLoaded.current === ownedShopId) return;
    palLoaded.current = ownedShopId as number;
    void (async () => {
      try {
        const DBm = await import('../pages/lib/accountingDb');
        const org = await DBm.getOrgForBranch(ownedShopId as number);
        if (!org) return;
        const list = await DBm.fetchAccounts(org.id);
        setPalAccounts(list.filter((a: any) => a.is_active !== false).map((a: any) => ({ id: a.id, code: String(a.code), name: a.name, name_en: a.name_en, is_group: a.is_group })));
        sessionStorage.setItem('mihwar.pal.org', String(org.id));
      } catch { palLoaded.current = null; }
    })();
  }, [cmdOpen, canLedger, ownedShopId]);
  const pickAccount = (a: PalAcc) => {
    try { sessionStorage.setItem('mihwar.ledger.pending', JSON.stringify({ accId: a.id, org: sessionStorage.getItem('mihwar.pal.org') })); } catch { /* */ }
    setAccSection?.('ledger'); setPage('accounting'); setSidebarOpen(false);
    window.setTimeout(() => window.dispatchEvent(new Event('mihwar:ledger-open-account')), 0);
  };

  // قائمة وجهات البحث العام (صفحات + أقسام الحسابات) حسب الصلاحيات
  const commands: Cmd[] = useMemo(() => {
    const out: Cmd[] = [];
    const canP = (id: Page) => isAdmin || hasPerm(permissions, id);
    if (isAdmin) {
      navSections.filter((s) => s.adminOnly).forEach((s) => s.items.filter((i) => i.adminOnly).forEach((i) => {
        out.push({ id: i.id, labelAr: i.labelAr, labelEn: i.label, group: lang === 'ar' ? 'الإدارة' : 'Admin', run: () => { setPage(i.id); setSidebarOpen(false); } });
      }));
    } else {
      OPERATIONS.forEach((entry) => {
        if (entry.type === 'item') {
          if (!canP(entry.id)) return;
          if (entry.id === 'zatca' && !zatcaOk) return;
          out.push({ id: entry.id, labelAr: entry.labelAr, labelEn: entry.labelEn, group: lang === 'ar' ? 'العمليات' : 'Operations', run: () => { setPage(entry.id); setSidebarOpen(false); } });
        } else {
          const accOk = !permissions || permissions.includes('accounting');
          entry.children.forEach((c) => {
            if (c.section) {
              if (c.perm ? (permissions && !permissions.includes(c.perm)) : !accOk) return;
              out.push({ id: `${entry.key}:${c.section}`, labelAr: c.labelAr, labelEn: c.labelEn, group: lang === 'ar' ? entry.labelAr : entry.labelEn, run: () => { setAccSection?.(c.section!); setPage('accounting'); setSidebarOpen(false); } });
            } else {
              const ok = c.placeholder || hasPerm(permissions, c.page!);
              if (!ok) return;
              if (c.page === 'vehicle-fitment' && !fitmentOk) return;
              out.push({ id: c.page!, labelAr: c.labelAr, labelEn: c.labelEn, group: lang === 'ar' ? entry.labelAr : entry.labelEn, run: () => { setPage(c.page!); setSidebarOpen(false); } });
            }
          });
        }
      });
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin, permissions, lang, zatcaOk, fitmentOk]);

  useEffect(() => {
    if (!ownedShopId) return;
    const fetchNotifications = async () => {
      const { data } = await supabase
        .from('notifications')
        .select('*')
        .eq('shop_id', ownedShopId)
        .order('created_at', { ascending: false })
        .limit(10);
      if (data) setNotifications(data);
    };
    fetchNotifications();
  }, [ownedShopId]);

  useEffect(() => {
    if (isAdmin || !permissions) return;
    if (page === 'accounting' && SECTION_PERM[accSection || '']) {
      // قسم بصلاحية مستقلة: يُسمح به بمعرّفه فقط، وإلا يُعاد لأول قسم متاح
      if (!sectionAllowed(permissions, accSection!)) { if (permissions.includes('accounting')) setAccSection?.('dashboard'); else if (permissions[0]) setPage(permissions[0] as Page); }
      return;
    }
    if (!hasPerm(permissions, page) && !PLACEHOLDER_PAGES.includes(page)) {
      if (permissions[0]) setPage(permissions[0] as Page);
    }
  }, [permissions, isAdmin, page, accSection]);

  const unreadCount = notifications.filter((n) => !n.is_read).length;
  const bottomItems = isAdmin ? adminBottomItems : shopBottomItems;

  // عنوان الصفحة الحالية بحسب اللغة
  const currentPageTitle = pageTitles[page]
    ? (lang === 'ar' ? pageTitles[page].ar : pageTitles[page].en)
    : page;

  // ─── Sidebar ──────────────────────────────────────────────
  const Sidebar = () => {
    const visibleSections = isAdmin
      ? navSections.filter((s) => s.adminOnly)
      : navSections.filter((s) => !s.adminOnly);

    return (
      <div className="flex flex-col h-full overflow-hidden">

        {/* Logo */}
        <div className="flex-shrink-0 px-5 py-4 border-b border-slate-700/50" data-testid="sidebar-logo">
          <BrandLogo size={46} onDark={theme === 'dark'} />
        </div>

        {/* Nav */}
        <nav className="flex-1 min-h-0 px-2 py-3 overflow-y-auto space-y-0.5">
          {isAdmin ? (
            visibleSections.map((section, idx) => {
              const visibleItems = section.items.filter((item) => item.adminOnly);
              if (visibleItems.length === 0) return null;
              return (
                <div key={section.titleEn}>
                  {idx > 0 && <SidebarDivider />}
                  <SectionLabel label={t(section.titleEn, section.titleAr)} />
                  <div className="space-y-0.5 px-1">
                    {visibleItems.map((item) => (
                      <NavButton
                        key={item.id}
                        item={item}
                        isActive={page === item.id}
                        label={t(item.label, item.labelAr)}
                        badge={item.id === 'subscription-requests' ? newSubReqs : undefined}
                        onClick={() => { setPage(item.id); setSidebarOpen(false); }}
                      />
                    ))}
                  </div>
                </div>
              );
            })
          ) : (
            <div>
              <SectionLabel label={t('Operations', 'العمليات')} />
              <div className="space-y-0.5 px-1">
                {(() => {
                  let lastSec: NavSec | null = null;
                  return OPERATIONS.map((entry) => {
                  const node = (() => {
                  // عنصر مفرد
                  if (entry.type === 'item') {
                    if (!hasPerm(permissions, entry.id)) return null;
                    if (entry.id === 'zatca' && !zatcaOk) return null;
                    return (
                      <NavButton
                        key={entry.id}
                        item={{ id: entry.id, icon: entry.icon, label: entry.labelEn, labelAr: entry.labelAr, adminOnly: false }}
                        isActive={page === entry.id}
                        label={t(entry.labelEn, entry.labelAr)}
                        onClick={() => { setPage(entry.id); setSidebarOpen(false); }}
                      />
                    );
                  }
                  // مجموعة قابلة للتوسّع
                  const isAcc = !!entry.homeSection;
                  const accOk = !permissions || permissions.includes('accounting');     // صلاحية الوصول للأقسام الداخلية للحسابات
                  const anyRealChild = entry.children.some((c) => (c.perm && c.section ? !!permissions?.includes(c.perm) : false) || (c.page && !c.placeholder && hasPerm(permissions, c.page)));
                  const groupVisible = isAcc ? (accOk || anyRealChild) : anyRealChild;
                  if (!groupVisible) return null;

                  // مفتاح الإدخال: اسم الصفحة أو accounting:<قسم>؛ والصلاحية بحسب نوعه
                  const keyOf = (c: OpChild): string => (c.section ? `accounting:${c.section}` : (c.page ?? ''));
                  const childActive = (c: OpChild) =>
                    c.section ? (page === 'accounting' && (accSection || 'journal') === c.section) : (page === c.page);
                  // إدخال المحور في القائمة نشط عند الوقوف على أي تبويب من عائلته
                  const navActive = (c: OpChild) => (familyOf(keyOf(c)) ? hubActive(keyOf(c), navKey(page, accSection)) : childActive(c));
                  const groupActive = entry.children.some(childActive);
                  const curKey = navKey(page, accSection);
                  const folded = isFolded(foldedAt, entry.key, curKey);
                  const childVisible = (c: OpChild) => {
                    if (c.page === 'vehicle-fitment' && !fitmentOk) return false;
                    if (familyOf(keyOf(c))) return hubVisible(keyOf(c), canKey);
                    return c.section ? (c.perm ? (!permissions || permissions.includes(c.perm)) : accOk) : (c.placeholder ? true : hasPerm(permissions, c.page!));
                  };
                  const onParent = () => {
                    if (groupActive) { // الضغط على مجموعة مفتوحة يطويها ويبقى المستخدم في صفحته؛ والضغط ثانية يفتحها
                      setFoldedAt((m) => toggleFold(m, entry.key, curKey));
                      return;
                    }
                    if (entry.homeSection) { setAccSection?.(entry.homeSection); setPage('accounting'); }
                    else if (entry.homePage) {
                      // صفحة المجموعة الرئيسية؛ وإن لم تكن للمستخدم صلاحيتها نفتح أول صفحة مسموحة في المجموعة.
                      const firstOk = entry.children.find((c) => !c.section && c.page && !c.placeholder && hasPerm(permissions, c.page));
                      setPage(hasPerm(permissions, entry.homePage) ? entry.homePage : (firstOk?.page ?? entry.homePage));
                    }
                    setSidebarOpen(false);
                  };

                  return (
                    <div key={entry.key} className="space-y-0.5">
                      <NavButton
                        item={{ id: (entry.homePage || 'accounting') as Page, icon: entry.icon, label: entry.labelEn, labelAr: entry.labelAr, adminOnly: false }}
                        isActive={groupActive}
                        label={t(entry.labelEn, entry.labelAr)}
                        onClick={onParent}
                      />
                      {groupActive && !folded && (
                        <div className="mr-4 pr-2 border-r-2 border-slate-700/50 space-y-0.5">
                          {entry.children.filter((c) => childVisible(c) && !isHiddenTab(keyOf(c))).map((c, i) => {
                            const active = navActive(c);
                            return (
                              <button
                                key={i}
                                data-nav-sub
                                data-active={active ? 'true' : 'false'}
                                onClick={() => { goKey(familyOf(keyOf(c)) ? hubTarget(keyOf(c), canKey) : keyOf(c)); setSidebarOpen(false); }}
                                className={`w-full flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${active ? 'bg-blue-500/15 text-blue-300' : 'text-slate-500 hover:text-slate-200 hover:bg-slate-800/50'}`}
                              >
                                <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${active ? 'bg-blue-400' : 'bg-slate-600'}`} />
                                <span className="flex-1 text-right">{t(c.navEn ?? c.labelEn, c.navAr ?? c.labelAr)}</span>
                                {c.placeholder && <span className="text-[8px] px-1.5 py-0.5 rounded-full bg-slate-700/50 text-slate-400 flex-shrink-0">{lang === 'ar' ? 'قريبًا' : 'Soon'}</span>}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                  })();
                  const sec = NAV_SEC_OF[entry.type === 'group' ? entry.key : entry.id];
                  const title = node && sec && sec !== lastSec ? NAV_SEC_TITLE[sec] : null;
                  if (node && sec) lastSec = sec;
                  return (
                    <Fragment key={entry.type === 'group' ? entry.key : entry.id}>
                      {title && <SectionLabel label={t(title.en, title.ar)} />}
                      {node}
                    </Fragment>
                  );
                  });
                })()}
              </div>
            </div>
          )}
        </nav>

        {/* Footer */}
        <div
          data-sidebar-footer
          className="flex-shrink-0 px-3 py-4 border-t border-slate-700/50 space-y-2"
          style={{ paddingBottom: 'max(1rem, env(safe-area-inset-bottom))' }}
        >
          {/* تبديل الثيم (فاتح | داكن) */}
          <div className="flex items-center justify-between gap-2 bg-slate-800 rounded-xl px-3 py-2">
            <span className="text-slate-400 text-xs font-medium">{t('Theme', 'المظهر')}</span>
            <ThemeToggle />
          </div>

          <InstallAppButton />

          <button
            onClick={openInspirationSettings}
            data-testid="inspiration-open"
            className="w-full flex items-center justify-center gap-2 bg-slate-800 text-slate-300 py-2 rounded-xl text-sm"
          >
            <Sparkles size={15} />
            <span>{t('Inspiration messages', 'رسائل الإلهام')}</span>
          </button>
          <button
            onClick={() => setLang(lang === 'en' ? 'ar' : 'en')}
            className="w-full flex items-center justify-center gap-2 bg-slate-800 text-slate-300 py-2 rounded-xl text-sm"
          >
            <Globe size={15} />
            <span>{lang === 'en' ? 'العربية' : 'English'}</span>
          </button>
          <button
            onClick={signOut}
            className="w-full flex items-center justify-center gap-2 bg-red-500/10 text-red-400 py-2 rounded-xl text-sm"
          >
            <LogOut size={15} />
            <span>{t('Logout', 'تسجيل الخروج')}</span>
          </button>
          <p className="text-center text-[10px] text-slate-600" dir="ltr" data-testid="build-stamp" title={t('Build version', 'إصدار البناء')}>{buildLabel(__BUILD_ID__)}</p>
        </div>

      </div>
    );
  };

  // ─── More Sheet ───────────────────────────────────────────
  const MoreSheet = () => {
    if (!showMore) return null;

    // العناصر الثابتة غير القابلة للتنقل
    const infoItems = [
      { icon: <User size={18} />,           labelEn: 'Profile',          labelAr: 'الملف الشخصي',   onPress: null },
      { icon: <Bell size={18} />,           labelEn: 'Notifications',    labelAr: 'الإشعارات',      onPress: null,
        badge: unreadCount > 0 ? unreadCount : null },
      { icon: <HeadphonesIcon size={18} />, labelEn: 'Support Center',   labelAr: 'مركز الدعم',     onPress: null },
      { icon: <Lock size={18} />,           labelEn: 'Privacy Policy',   labelAr: 'سياسة الخصوصية', onPress: null },
      { icon: <Info size={18} />,           labelEn: 'About MIHWAR',     labelAr: 'عن محور',         onPress: null },
    ];

    const navigableItems = !isAdmin ? [
      {
        icon: <QrCode size={18} />,
        labelEn: 'Company & Branch Settings',
        labelAr: 'إعدادات الشركة والفروع',
        onPress: () => { setShowMore(false); setPage('shop-settings'); },
      },
      {
        icon: <Inbox size={18} />,
        labelEn: 'Branch & Employee Requests',
        labelAr: 'طلبات الفروع والموظفين',
        onPress: () => { setShowMore(false); setPage('branch-requests'); },
      },
    ] : [];

    const label = (en: string, ar: string) => lang === 'ar' ? ar : en;

    return (
      <>
        {/* Backdrop */}
        <div
          className="lg:hidden fixed inset-0 bg-black/50 z-40"
          onClick={() => setShowMore(false)}
        />
        {/* Sheet */}
        <div
          className="lg:hidden fixed bottom-0 left-0 right-0 z-50 bg-slate-900 border-t border-slate-700/60 rounded-t-2xl"
          style={{ paddingBottom: 'max(1rem, env(safe-area-inset-bottom))' }}
          dir={isRTL ? 'rtl' : 'ltr'}
        >
          {/* Handle */}
          <div className="flex justify-center pt-3 pb-1">
            <div className="w-10 h-1 rounded-full bg-slate-700" />
          </div>

          {/* Header */}
          <div className="flex items-center justify-between px-5 py-3 border-b border-slate-700/50">
            <span className="text-white font-semibold text-base">
              {label('More', 'المزيد')}
            </span>
            <button
              onClick={() => setShowMore(false)}
              className="text-slate-400 hover:text-white p-1 active:scale-90 transition-transform"
            >
              <X size={18} />
            </button>
          </div>

          {/* Navigable items (مثل إعدادات الشركة والفروع) */}
          {navigableItems.length > 0 && (
            <div className="px-4 pt-3 pb-1 space-y-1">
              {navigableItems.map((item) => (
                <button
                  key={item.labelEn}
                  onClick={item.onPress ?? undefined}
                  className="w-full flex items-center gap-3 px-3 py-3 rounded-xl bg-blue-600/10 border border-blue-500/20 text-blue-400 hover:bg-blue-600/20 active:bg-blue-600/30 transition-colors text-sm font-bold"
                >
                  <span>{item.icon}</span>
                  <span className="flex-1 text-start">{label(item.labelEn, item.labelAr)}</span>
                  <ChevronRight size={14} className={isRTL ? 'rotate-180' : ''} />
                </button>
              ))}
            </div>
          )}

          {/* Info items */}
          <div className="px-4 py-2 space-y-1">
            {infoItems.map((item) => (
              <button
                key={item.labelEn}
                className="w-full flex items-center gap-3 px-3 py-3 rounded-xl text-slate-300 hover:bg-slate-800 active:bg-slate-700 transition-colors text-sm font-medium relative"
                onClick={() => setShowMore(false)}
              >
                <span className="text-slate-500">{item.icon}</span>
                <span className="flex-1 text-start">{label(item.labelEn, item.labelAr)}</span>
                {'badge' in item && item.badge && (
                  <span className="w-5 h-5 bg-red-500 rounded-full text-[10px] text-white flex items-center justify-center font-bold">
                    {item.badge > 9 ? '9+' : item.badge}
                  </span>
                )}
                <ChevronRight size={14} className={`text-slate-600 ${isRTL ? 'rotate-180' : ''}`} />
              </button>
            ))}
          </div>

          {/* Divider */}
          <div className="mx-4 border-t border-slate-700/40 my-1" />

          {/* Theme + Language + Logout */}
          <div className="px-4 pb-2 space-y-1">
            {/* تبديل الثيم داخل قائمة المزيد (للجوال) */}
            <div className="w-full flex items-center gap-3 px-3 py-3 rounded-xl text-slate-300 text-sm font-medium">
              <span className="flex-1 text-start">{label('Theme', 'المظهر')}</span>
              <ThemeToggle />
            </div>
            <button
              onClick={() => { setShowMore(false); openInspirationSettings(); }}
              className="w-full flex items-center gap-3 px-3 py-3 rounded-xl text-slate-300 hover:bg-slate-800 active:bg-slate-700 transition-colors text-sm font-medium"
            >
              <Sparkles size={18} className="text-slate-500" />
              <span className="flex-1 text-start">{label('Inspiration messages', 'رسائل الإلهام')}</span>
            </button>
            <button
              onClick={() => { setLang(lang === 'en' ? 'ar' : 'en'); setShowMore(false); }}
              className="w-full flex items-center gap-3 px-3 py-3 rounded-xl text-slate-300 hover:bg-slate-800 active:bg-slate-700 transition-colors text-sm font-medium"
            >
              <Globe size={18} className="text-slate-500" />
              <span className="flex-1 text-start">{lang === 'en' ? 'العربية' : 'English'}</span>
              <ChevronRight size={14} className={`text-slate-600 ${isRTL ? 'rotate-180' : ''}`} />
            </button>
            <button
              onClick={() => { setShowMore(false); signOut(); }}
              className="w-full flex items-center gap-3 px-3 py-3 rounded-xl text-red-400 hover:bg-red-500/10 active:bg-red-500/20 transition-colors text-sm font-medium"
            >
              <LogOut size={18} />
              <span className="flex-1 text-start">{label('Logout', 'تسجيل الخروج')}</span>
            </button>
          </div>

        </div>
      </>
    );
  };

  // ─── Mobile Bottom Navigation Bar ────────────────────────
  const BottomNav = () => {
    if (sidebarOpen || showMore) return null;

    return (
      <nav
        className="lg:hidden fixed bottom-0 left-0 right-0 z-50 bg-slate-900 border-t border-slate-700/60"
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
      >
        <div className="flex items-stretch h-16">
          {bottomItems.map((item) => {
            const isActive = item.type === 'page' && page === item.id;
            const label    = lang === 'ar' ? item.labelAr : item.labelEn;

            if (item.type === 'more') {
              return (
                <button
                  key="more"
                  onClick={() => setShowMore(true)}
                  className="flex-1 flex flex-col items-center justify-center gap-0.5 py-2 text-slate-500 hover:text-slate-300 active:bg-slate-800/60 transition-colors duration-150"
                >
                  <span className="transition-transform duration-150 active:scale-90">
                    {item.icon}
                  </span>
                  <span className="text-[10px] font-medium leading-none tracking-wide">
                    {label}
                  </span>
                </button>
              );
            }

            return (
              <button
                key={item.id}
                onClick={() => setPage(item.id)}
                className={`flex-1 flex flex-col items-center justify-center gap-0.5 py-2 relative transition-colors duration-150 active:bg-slate-800/60 ${
                  isActive ? 'text-blue-400' : 'text-slate-500 hover:text-slate-300'
                }`}
              >
                {isActive && (
                  <span className="absolute top-0 left-1/2 -translate-x-1/2 w-8 h-[3px] bg-blue-500 rounded-b-full" />
                )}
                <span className={`transition-all duration-150 ${isActive ? 'scale-110' : 'scale-100'}`}>
                  {item.icon}
                </span>
                <span className={`text-[10px] font-medium leading-none tracking-wide transition-colors duration-150 ${isActive ? 'text-blue-400' : 'text-slate-500'}`}>
                  {label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    );
  };

  // ─────────────────────────────────────────────────────────

  return (
    <div className="flex h-screen bg-slate-950 overflow-hidden">

      <InspirationSettingsHost />

      {/* البحث العام Ctrl+K */}
      {cmdOpen && <CommandPalette commands={commands} onClose={() => setCmdOpen(false)} lang={lang} accounts={canLedger ? palAccounts : []} onPickAccount={canLedger ? pickAccount : undefined} />}

      {/* Sidebar overlay */}
      {sidebarOpen && (
        <div
          onClick={() => setSidebarOpen(false)}
          className="fixed inset-0 bg-black/50 z-40 lg:hidden"
        />
      )}

      {/* Sidebar */}
      <aside
        data-app-sidebar
        className={`fixed top-0 ${isRTL ? 'right-0' : 'left-0'} z-50 h-full w-72 bg-slate-900 border-r border-slate-700/60 transition-transform duration-300 lg:static lg:translate-x-0 ${
          sidebarOpen
            ? 'translate-x-0'
            : isRTL
            ? 'translate-x-full'
            : '-translate-x-full'
        }`}
        style={{ paddingTop: 'env(safe-area-inset-top)' }}
      >
        <Sidebar />
      </aside>

      <div className="flex-1 flex flex-col overflow-hidden">

        {/* Top header */}
        <header data-app-header className="h-16 border-b border-slate-800 bg-slate-950/90 backdrop-blur-xl flex items-center justify-between px-4 lg:px-6" style={{ paddingTop: 'env(safe-area-inset-top)', height: 'calc(4rem + env(safe-area-inset-top))' }}>
          <button
            onClick={() => setSidebarOpen(true)}
            className="lg:hidden text-slate-400 active:scale-90 transition-transform"
          >
            <Menu size={22} />
          </button>

          {/* عنوان الصفحة الحالية — عربي أو إنجليزي بحسب اللغة المختارة، ويسبقه زر الرجوع العام */}
          <div className="flex items-center gap-2 min-w-0">
            {nav.canBack && (
              <button type="button" onClick={nav.back} data-testid="global-back" title={t('Back (Alt+←)', 'رجوع إلى الصفحة السابقة')} aria-label={t('Back to the previous page', 'رجوع إلى الصفحة السابقة')}
                className="shrink-0 inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800/70 px-2.5 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700 active:scale-95 transition">
                {isRTL ? <ArrowRight size={15} /> : <ArrowLeft size={15} />}<span className="hidden sm:inline">{t('Back', 'رجوع')}</span>
              </button>
            )}
            <h1 className="text-white font-bold text-lg truncate">
              {currentPageTitle}
            </h1>
          </div>

          <div className="flex items-center gap-3">
            {/* بحث عام (Ctrl/⌘ + K) */}
            <button
              onClick={() => setCmdOpen(true)}
              title={lang === 'ar' ? 'بحث سريع (Ctrl/⌘ + K)' : 'Quick search (Ctrl/⌘ + K)'}
              className="flex items-center gap-2 bg-slate-800 border border-slate-700 hover:border-slate-600 px-3 py-1.5 rounded-xl text-xs text-slate-400 hover:text-slate-200 transition-colors"
            >
              <Search size={15} />
              <span className="hidden sm:inline">{lang === 'ar' ? 'بحث' : 'Search'}</span>
              <kbd className="hidden md:inline text-[10px] text-slate-500 border border-slate-700 rounded px-1 py-0.5">Ctrl K</kbd>
            </button>
            {/* Notification Bell */}
            <OfflineBadge />
            <ConfirmHost />
            <PrayerChip />
            {!isAdmin && <BranchSwitcher />}
            {!isAdmin && <NotificationBell onNavigate={(p) => setPage(p as Page)} />}
            <div className="hidden md:flex items-center gap-2 bg-slate-800 border border-slate-700 px-3 py-1.5 rounded-xl text-xs text-slate-300">
              <div className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
              {isAdmin
                ? t('Platform Admin', 'مدير النظام')
                : ((branches && branches.length > 1) ? t('Group Manager', 'مدير المجموعة') : t('Shop User', 'مستخدم الفرع'))}
            </div>
          </div>
        </header>

        {/* Main content */}
        <main className="flex-1 overflow-y-auto p-4 lg:p-6 pb-20 lg:pb-6">
          {readOnly && !isAdmin && (
            <div role="status" data-testid="readonly-banner" className="mb-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-sm text-amber-200">
              {t('Your account is read-only: you can view and print, but not add, edit or delete.', 'حسابك بصلاحية «قراءة فقط»: يمكنك العرض والطباعة دون إضافة أو تعديل أو حذف.')}
            </div>
          )}
          <ReturnChip page={page} accSection={accSection} onBack={(info) => { if (info.section) setAccSection?.(info.section); setPage(info.page as Page); }} />
          <TrialBanner />
          <OrgReadinessBanner page={page} onOpenSettings={() => setPage('shop-settings')} />
          {(() => {
            const cur = navKey(page, accSection);
            const fam = familyOf(cur);
            const tabs = fam ? visibleTabs(fam, canKey) : [];
            if (!fam || tabs.length < 2) return null;
            return (
              <div className="mb-4 overflow-x-auto rounded-xl border border-slate-600 bg-slate-900 p-1.5" data-testid="nav-tabs">
                <div className="flex gap-1 min-w-max" role="tablist">
                  {tabs.map((tb) => { const on = tb.page === cur; const Ico = tabIcon(tb.page); return (
                    <button key={tb.page} type="button" role="tab" aria-selected={on} aria-current={on ? 'page' : undefined} data-testid={`nav-tab-${tb.page}`} onClick={() => goKey(tb.page)}
                      ref={on ? (el) => { el?.scrollIntoView?.({ block: 'nearest', inline: 'center' }); } : undefined}
                      className={`shrink-0 inline-flex items-center gap-2 h-10 px-4 rounded-lg text-sm whitespace-nowrap transition-colors ${on ? 'bg-blue-600 text-white font-bold shadow-[inset_0_-3px_0_0_rgba(255,255,255,0.7)]' : 'font-medium text-slate-300 hover:text-white hover:bg-slate-800'}`}>
                      <Ico size={16} aria-hidden="true" /><span>{t(tb.labelEn, tb.labelAr)}</span>
                    </button>
                  ); })}
                </div>
              </div>
            );
          })()}
          {children}
        </main>

      </div>

      {/* Mobile more sheet */}
      <MoreSheet />

      {/* Mobile bottom nav */}
      <BottomNav />

    </div>
  );
}
