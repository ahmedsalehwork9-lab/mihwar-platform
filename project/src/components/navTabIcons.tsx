// أيقونات تبويبات الصفحات المدمجة (navTabs). مفتاح غير موجود = أيقونة افتراضية.
import { ArrowLeftRight, PackageMinus, PackagePlus, BarChart3, Banknote, BookOpen, FolderTree, HandCoins, History, Lock, Scale, Stamp, Boxes, Briefcase, CalendarDays, ClipboardCheck, FileBarChart, FileText, Gauge, Gift, Landmark, LayoutDashboard, Link2, LineChart, Package, Percent, Receipt, RefreshCw, Repeat, Ship, ShieldCheck, Target, Undo2, Upload, UserCheck, Users, Wallet, Workflow } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

type Ico = LucideIcon;
const MAP: Record<string, Ico> = {
  'reports-center': LayoutDashboard, 'manager-dashboard': Gauge, 'business-analytics': LineChart, profitability: BarChart3, 'cash-forecast': LineChart, 'monthly-financial': CalendarDays, 'report-builder': FileBarChart, reports: Briefcase,
  'accounting:chart': FolderTree, 'accounting:opening': BookOpen, 'accounting:treasury': Banknote,
  'accounting:ledger': BookOpen, 'accounting:trial': Scale, 'accounting:statements': FileBarChart,
  'accounting:integrity': ShieldCheck, 'accounting:period': Lock, 'accounting:approvals': Stamp, 'accounting:audit': History,
  'supplier-payments': HandCoins,
  'bank-reconciliation': Landmark, 'sales-reconciliation': RefreshCw,
  'purchase-invoices': Receipt, 'purchase-returns': Undo2, 'landed-cost': Ship,
  inventory: Package, 'item-movement': Workflow, 'branch-transfer': ArrowLeftRight, 'goods-issue': PackageMinus, 'stock-in': PackagePlus, 'stock-adjustments': ClipboardCheck, reorder: Repeat, 'item-quality': ShieldCheck, 'item-alternates': Link2, 'inventory-analytics': BarChart3,
  'accounting:parties': Users, 'party-import': Upload,
  'accounting:assets': Boxes, 'accounting:prepaid': Wallet, 'fixed-expenses': FileText,
  'sales-reps': UserCheck, 'sales-targets': Target, 'discount-rules': Percent, loyalty: Gift,
};
export function tabIcon(page: string): Ico { return MAP[page] ?? FileText; }
