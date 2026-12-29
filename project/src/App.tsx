import { useState, useEffect, lazy, Suspense } from 'react';
import { pushRecent } from './pages/home/recentPages';
import { BrandSplash } from './components/brand/BrandLogo';
import { BrowserRouter, Routes, Route } from 'react-router-dom';

import { AuthProvider, useAuth } from './context/AuthContext';
import { LanguageProvider } from './context/LanguageContext';
import PwaUpdateBar from './pwa/PwaUpdateBar';
import SlowLoadRescue from './pwa/SlowLoadRescue';
import { OrgConfigProvider, useOrgConfig } from './context/OrgConfigContext';
import { zatcaAvailable } from './pages/lib/zatcaScope';
import { featureOn } from './pages/lib/orgFeatures';
import { NotificationProvider } from './context/NotificationContext';

import LoginPage from './pages/LoginPage';
import { peekDeviceNotice } from './pages/lib/deviceModel';
import { useLang, tNow } from './context/LanguageContext';
import LandingPage from './pages/LandingPage';

import Layout, { Page } from './components/Layout';

// ── Public pages ────────────────────────────────────────────────────────────
const VerifyInvoicePage = lazy(() => import('./pages/VerifyInvoicePage'));
const ShopPublicPage = lazy(() => import('./pages/ShopPublicPage'));

// ── Shop user pages ─────────────────────────────────────────────────────────
const DashboardPage = lazy(() => import('./pages/DashboardPage'));
import { isEntryBlocked } from './pages/lib/readOnlyPages';
import ReadOnlyGate from './components/ReadOnlyGate';
import AccountLockedGate from './components/AccountLockedGate';
import { isLocked, lockReason } from './pages/lib/accountLock';
const PlatformHome = lazy(() => import('./pages/admin/PlatformHome'));
const SearchPage = lazy(() => import('./pages/SearchPage'));
const InventoryPage = lazy(() => import('./pages/InventoryPage'));
const OrdersPage = lazy(() => import('./pages/orders/OrdersPage'));
const ReportsPage = lazy(() => import('./pages/ReportsPage'));
const AlertsPage = lazy(() => import('./pages/alerts/AlertsCenterPage'));
const ShopSettingsPage = lazy(() => import('./pages/branchSettings/BranchSettingsPage'));
const SalesReconciliationPage = lazy(() => import('./pages/sales/SalesReconciliationPage'));
const PurchasesPage = lazy(() => import('./pages/purchases/PurchasesPage'));
const FixedExpensesPage = lazy(() => import('./pages/expenses/FixedExpensesPage'));
const FinancialReportPage = lazy(() => import('./pages/finance/FinancialReportPage'));
const ReportsHubPage = lazy(() => import('./pages/ReportsHubPage'));
const BusinessAnalyticsPage = lazy(() => import('./pages/reports/BusinessAnalyticsPage'));
const MonthlyFinancialPage = lazy(() => import('./pages/reports/MonthlyFinancialPage'));
const ManagerDashboardPage = lazy(() => import('./pages/manager/ManagerDashboardPage'));
const ReportBuilderPage = lazy(() => import('./pages/reports/ReportBuilderPage'));
const CompanySettingsPage = lazy(() => import('./pages/CompanySettingsPage'));
const AddCustomerWizard = lazy(() => import('./pages/AddCustomerWizard'));
const AccountingPage = lazy(() => import('./pages/accounting/AccountingPage'));
const PriceListsPage = lazy(() => import('./pages/sales/priceLists/PriceListsPage'));
const QuotationFollowupPage = lazy(() => import('./pages/accounting/quotation/followup/QuotationFollowupPage'));
const QuotationPage = lazy(() => import('./pages/accounting/QuotationPage'));
const EndCustomersPage = lazy(() => import('./pages/sales/endCustomers/EndCustomersPage'));
const SalesInvoicePage = lazy(() => import('./pages/sales/SalesInvoicePage'));
const POSPage = lazy(() => import('./pages/accounting/POSPage'));
const PurchaseInvoicesPage = lazy(() => import('./pages/purchases/PurchaseInvoicesPage'));
const PurchaseReturnsPage = lazy(() => import('./pages/purchases/PurchaseReturnsPage'));
const PurchaseOrdersPage = lazy(() => import('./pages/purchases/orders/PurchaseOrdersPage'));
const ReceiptAllocPage = lazy(() => import('./pages/sales/receiptAlloc/ReceiptAllocPage'));
const DebitNotePage = lazy(() => import('./pages/sales/debitNote/DebitNotePage'));
const SupplierPaymentsPage = lazy(() => import('./pages/purchases/SupplierPaymentsPage'));
const InstallmentsPage = lazy(() => import('./pages/sales/installments/InstallmentsPage'));
const SalesTargetsPage = lazy(() => import('./pages/sales/targets/SalesTargetsPage'));
const BankReconPage = lazy(() => import('./pages/accounting/bankRecon/BankReconPage'));
const LandedCostPage = lazy(() => import('./pages/purchases/landed/LandedCostPage'));
const SalesRepsPage = lazy(() => import('./pages/sales/reps/SalesRepsPage'));
const DiscountRulesPage = lazy(() => import('./pages/sales/discounts/DiscountRulesPage'));
const DataExportPage = lazy(() => import('./pages/settings/dataExport/DataExportPage'));
const ZatcaPage = lazy(() => import('./pages/settings/zatca/ZatcaPage'));
const CashForecastPage = lazy(() => import('./pages/reports/cashforecast/CashForecastPage'));
const ProfitabilityPage = lazy(() => import('./pages/reports/profitability/ProfitabilityPage'));
const OfficePage = lazy(() => import('./pages/office/OfficePage'));
const LoyaltyPage = lazy(() => import('./pages/sales/loyalty/LoyaltyPage'));
const PartyImportPage = lazy(() => import('./pages/lib/partyImport/PartyImportPage'));
const ReorderPage = lazy(() => import('./pages/inventory/reorder/ReorderPage'));
const DeliveryNotesPage = lazy(() => import('./pages/sales/delivery/DeliveryNotesPage'));
const ItemQualityPage = lazy(() => import('./pages/inventory/quality/ItemQualityPage'));
const ItemAlternatesPage = lazy(() => import('./pages/inventory/alternates/ItemAlternatesPage'));
const BranchTransferPage = lazy(() => import('./pages/inventory/branchTransfer/BranchTransferPage'));
const GoodsIssuePage = lazy(() => import('./pages/inventory/goodsIssue/GoodsIssuePage'));
const StockInPage = lazy(() => import('./pages/inventory/stockIn/StockInPage'));
const PreCloseReportPage = lazy(() => import('./pages/reports/preClose/PreCloseReportPage'));
const LabelsPage = lazy(() => import('./pages/inventory/labels/LabelsPage'));
const AbcPage = lazy(() => import('./pages/inventory/abc/AbcPage'));
const FitmentPage = lazy(() => import('./pages/inventory/fitment/FitmentPage'));
const GoodsReceiptsPage = lazy(() => import('./pages/purchases/receipts/GoodsReceiptsPage'));
const StockAdjustmentsPage = lazy(() => import('./pages/inventory/stocktake/StocktakePage'));
const InventoryAnalyticsPage = lazy(() => import('./pages/inventory/analytics/InventoryAnalyticsPage'));
const ItemMovementPage = lazy(() => import('./pages/inventory/itemMovement/ItemMovementPage'));

// ── Admin pages ─────────────────────────────────────────────────────────────
const AdminDashboardPage = lazy(() => import('./pages/AdminDashboardPage'));
const ShopsPage = lazy(() => import('./pages/ShopsPage'));
const UsersPage = lazy(() => import('./pages/UsersPage'));
const PermissionsPage = lazy(() => import('./pages/PermissionsPage'));
const OrganizationsPage = lazy(() => import('./pages/OrganizationsPage'));
const SubscriptionRequestsPage = lazy(() => import('./pages/admin/SubscriptionRequestsPage'));
const BranchRequestsPage = lazy(() => import('./pages/branchRequests/BranchRequestsPage'));
const OwnerDevicesPage = lazy(() => import('./pages/admin/OwnerDevicesPage'));
const TrialResetPage = lazy(() => import('./pages/admin/TrialResetPage'));
const AiReadQuotaPage = lazy(() => import('./pages/admin/AiReadQuotaPage'));
const AccountStatusPage = lazy(() => import('./pages/admin/AccountStatusPage'));

// ── Shared loading fallback ─────────────────────────────────────────────────
function PageLoader() {
  return (
    <BrandSplash />
  );
}

// ── Access denied ───────────────────────────────────────────────────────────
function AccessDenied() {
  const { t } = useLang();
  return (
    <div className="flex items-center justify-center h-[70vh]">
      <div className="bg-red-500/10 border border-red-500/20 rounded-3xl p-10 text-center max-w-md">
        <h2 className="text-2xl font-bold text-red-400 mb-3">{t('Not authorized', 'غير مصرح')}</h2>
        <p className="text-slate-400">{t('You do not have permission to access this admin area', 'ليس لديك صلاحية الوصول إلى هذه المنطقة الإدارية')}</p>
      </div>
    </div>
  );
}

// صفحة «قيد التطوير» للبنود الجديدة قبل بنائها
function ComingSoon({ title }: { title: string }) {
  const { t, isRTL } = useLang();
  return (
    <div className="p-4 lg:p-6 min-h-screen" dir={isRTL ? 'rtl' : 'ltr'}>
      <div className="max-w-lg mx-auto mt-10 bg-slate-900 border border-slate-800 rounded-2xl p-10 text-center">
        <div className="w-16 h-16 rounded-2xl bg-blue-500/10 text-blue-400 flex items-center justify-center mx-auto mb-4 text-3xl">🚧</div>
        <h2 className="text-white font-black text-xl mb-2">{title}</h2>
        <p className="text-slate-500 text-sm">{t('This page is under development — coming soon.', 'هذه الصفحة قيد التطوير — قريبًا بإذن الله.')}</p>
      </div>
    </div>
  );
}

// ── App content ─────────────────────────────────────────────────────────────
function AppContent() {
  const { session, loading, isAdmin, readOnly } = useAuth();
  const { cfg: orgCfg, loading: orgCfgLoading } = useOrgConfig();

  const OWNER_DEVICES_PATH = '/owner/devices';
  const [page, setPage] = useState<Page>(() => (window.location.pathname === OWNER_DEVICES_PATH ? 'owner-devices' : 'dashboard'));
  const blockedEntry = isEntryBlocked(page, readOnly, isAdmin);
  const gate = <ReadOnlyGate onHome={() => setPage('dashboard')} />;
  // الرابط /owner/devices يطابق الصفحة (المتصفح يبقى SPA بلا تغيير لبقية الصفحات)
  useEffect(() => {
    const here = window.location.pathname;
    if (page === 'owner-devices' && here !== OWNER_DEVICES_PATH) window.history.replaceState(window.history.state, '', OWNER_DEVICES_PATH);
    else if (page !== 'owner-devices' && here === OWNER_DEVICES_PATH) window.history.replaceState(window.history.state, '', '/');
  }, [page]);
  const [accSection, setAccSection] = useState<string>('dashboard'); // القسم النشط داخل الحسابات (يتحكم به الشريط الجانبي)
  useEffect(() => { pushRecent(page); }, [page]); // آخر الصفحات للرئيسية
  const [showLanding, setShowLanding] = useState(() => !peekDeviceNotice() && window.location.pathname !== OWNER_DEVICES_PATH);

  if (loading) {
    return (
      <>
        <BrandSplash />
        <SlowLoadRescue />
      </>
    );
  }

  // رُفض الجهاز: نعرض صفحة الدخول (فيها الرسالة) لا صفحة الهبوط؛ يُحسم أثناء العرض قبل أن تقرأ صفحة الدخول الإشعار وتزيله
  if (!session && showLanding && peekDeviceNotice()) setShowLanding(false);

  if (!session) {
    if (showLanding) {
      return (
        <LandingPage
          onLogin={() => setShowLanding(false)}
        />
      );
    }

    return <LoginPage />;
  }

  // حساب موقوف (انتهت التجربة أو أوقفه مدير المنصة): شاشة إيقاف بدل التطبيق. أدمن المنصة مستثنى.
  if (!orgCfgLoading && isLocked(orgCfg, isAdmin)) {
    return <AccountLockedGate reason={lockReason(orgCfg) ?? 'suspended'} endsAt={orgCfg.trial_ends_at} />;
  }

  return (
    <NotificationProvider>
      <Layout page={page} setPage={setPage} accSection={accSection} setAccSection={setAccSection}>
        <Suspense fallback={<PageLoader />}>

          {/* USER PAGES */}
          {page === 'dashboard' && (isAdmin
            ? <PlatformHome onNavigate={(p) => setPage(p as Page)} onSection={setAccSection} />
            : <DashboardPage onNavigate={setPage} onSection={setAccSection} />)}
          {page === 'search' && <SearchPage />}
          {page === 'inventory' && <InventoryPage onNavigate={setPage} />}
          {page === 'stock-adjustments' && (blockedEntry ? gate : <StockAdjustmentsPage />)}
          {page === 'branch-transfer' && <BranchTransferPage />}
          {page === 'goods-issue' && <GoodsIssuePage />}
          {page === 'stock-in' && <StockInPage />}
          {page === 'goods-receipts' && <GoodsReceiptsPage />}
          {page === 'shelf-labels' && <LabelsPage />}
          {page === 'abc-analysis' && <AbcPage />}
          {page === 'vehicle-fitment' && (featureOn(orgCfg.features, 'vehicle_fitment') ? <FitmentPage /> : (orgCfgLoading ? null : <div className="p-6 text-sm text-slate-300" data-testid="fitment-off">{tNow('Vehicle fitment is not enabled for this company. Ask the platform administrator to enable the spare-parts activity.', 'توافق المركبات غير مفعّل لهذه الشركة. اطلب من مالك المنصة تفعيل نشاط قطع الغيار.')}</div>))}
          {page === 'pre-close' && <PreCloseReportPage />}
          {page === 'installments' && <InstallmentsPage />}
          {page === 'sales-targets' && <SalesTargetsPage />}
          {page === 'sales-reps' && <SalesRepsPage />}
          {page === 'discount-rules' && <DiscountRulesPage />}
          {page === 'loyalty' && <LoyaltyPage />}
          {page === 'office' && <OfficePage />}
          {page === 'profitability' && <ProfitabilityPage />}
          {page === 'cash-forecast' && <CashForecastPage />}
          {page === 'data-export' && <DataExportPage />}
          {page === 'zatca' && (zatcaAvailable(orgCfg.country, orgCfgLoading) || isAdmin ? <ZatcaPage /> : (orgCfgLoading ? null : <div className="p-6 text-sm text-slate-300" data-testid="zatca-sa-only">الفوترة الإلكترونية (الزكاة) متاحة للمؤسسات السعودية فقط. · E-invoicing (ZATCA) is available for Saudi organizations only.</div>))}
          {page === 'bank-reconciliation' && <BankReconPage />}
          {page === 'party-import' && <PartyImportPage />}
          {page === 'reorder' && <ReorderPage onNavigate={(p) => setPage(p as Page)} />}
          {page === 'item-alternates' && <ItemAlternatesPage />}
          {page === 'item-quality' && <ItemQualityPage onNavigate={(p) => setPage(p as Page)} />}
          {page === 'item-movement' && <ItemMovementPage />}
          {page === 'inventory-analytics' && <InventoryAnalyticsPage onNavigate={setPage} onSection={setAccSection} />}
          {page === 'orders' && <OrdersPage />}
          {page === 'reports' && <ReportsPage onNavigate={setPage} />}
          {page === 'alerts' && <AlertsPage onNavigate={(p) => setPage(p as Page)} onSection={setAccSection} />}
          {page === 'shop-settings' && <ShopSettingsPage />}

          {page === 'branch-requests' && <BranchRequestsPage />}
          {page === 'sales-reconciliation' && <SalesReconciliationPage />}
          {page === 'end-customers' && <EndCustomersPage />}
          {page === 'purchases' && <PurchasesPage />}
          {page === 'fixed-expenses' && <FixedExpensesPage />}
          {page === 'financial-report' && <FinancialReportPage />}
          {page === 'reports-center' && <ReportsHubPage setPage={setPage} setAccSection={setAccSection} />}
          {page === 'business-analytics' && <BusinessAnalyticsPage onNavigate={setPage} onSection={setAccSection} />}
          {page === 'manager-dashboard' && <ManagerDashboardPage onNavigate={setPage} onSection={setAccSection} />}
          {page === 'monthly-financial' && <MonthlyFinancialPage onNavigate={setPage} onSection={setAccSection} />}
          {page === 'report-builder' && <ReportBuilderPage />}
          {page === 'accounting' && <AccountingPage section={accSection} onSection={setAccSection} onNavigate={(p) => setPage(p as Page)} />}

          {/* صفحات قيد التطوير (مجموعات المبيعات/المشتريات) */}
          {page === 'sales' && <ComingSoon title={tNow('Sales', 'المبيعات')} />}
          {page === 'pos' && (blockedEntry ? gate : <POSPage />)}
          {page === 'sales-invoice' && (blockedEntry ? gate : <SalesInvoicePage onNavigate={(p) => setPage(p as Page)} onSection={setAccSection} />)}
          {page === 'quotation' && <QuotationPage />}
          {page === 'quotation-followup' && <QuotationFollowupPage />}
          {page === 'price-lists' && <PriceListsPage />}
          {page === 'delivery-notes' && <DeliveryNotesPage onNavigate={(p) => setPage(p as Page)} />}
          {page === 'purchase-invoices' && <PurchaseInvoicesPage />}
          {page === 'landed-cost' && <LandedCostPage />}
          {page === 'receipt-allocation' && <ReceiptAllocPage />}
          {page === 'debit-note' && <DebitNotePage />}
          {page === 'purchase-orders' && <PurchaseOrdersPage onNavigate={(p) => setPage(p as Page)} />}
          {page === 'purchase-reconciliation' && <ComingSoon title={tNow('Purchase Reconciliation', 'تسوية المشتريات')} />}
          {page === 'purchase-returns' && <PurchaseReturnsPage />}
          {page === 'supplier-payments' && <SupplierPaymentsPage />}

          {/* ADMIN */}
          {page === 'admin' &&
            (isAdmin ? <AdminDashboardPage onNavigate={(p) => setPage(p as Page)} /> : <AccessDenied />)}

          {page === 'shops' &&
            (isAdmin ? <ShopsPage /> : <AccessDenied />)}

          {page === 'create-shop' &&
            (isAdmin ? <AddCustomerWizard onNavigate={setPage} /> : <AccessDenied />)}

          {page === 'users' &&
            (isAdmin ? <UsersPage /> : <AccessDenied />)}

          {page === 'permissions' &&
            (isAdmin ? <PermissionsPage /> : <AccessDenied />)}

          {page === 'system-settings' &&
            (isAdmin
              ? <CompanySettingsPage />
              : <AccessDenied />)}

          {page === 'organizations' &&
            (isAdmin ? <OrganizationsPage /> : <AccessDenied />)}

          {page === 'subscription-requests' &&
            (isAdmin ? <SubscriptionRequestsPage /> : <AccessDenied />)}

          {page === 'owner-devices' &&
            (isAdmin ? <OwnerDevicesPage /> : <AccessDenied />)}

          {page === 'trial-reset' &&
            (isAdmin ? <TrialResetPage /> : <AccessDenied />)}

          {page === 'ai-read-quota' &&
            (isAdmin ? <AiReadQuotaPage /> : <AccessDenied />)}

          {page === 'account-status' &&
            (isAdmin ? <AccountStatusPage /> : <AccessDenied />)}

        </Suspense>
      </Layout>
    </NotificationProvider>
  );
}

// ── Activity landing ────────────────────────────────────────────────────────
type ActivityType = "spare-parts" | "grocery" | "cafe" | "restaurant" | "retail" | "general";

function ActivityLanding({ activity }: { activity: ActivityType }) {
  const [showLanding, setShowLanding] = useState(true);

  if (!showLanding) {
    return (
      <LanguageProvider>
        <AuthProvider>
          <LoginPage />
        </AuthProvider>
      </LanguageProvider>
    );
  }

  return (
    <LanguageProvider>
      <LandingPage
        activity={activity}
        onLogin={() => setShowLanding(false)}
      />
    </LanguageProvider>
  );
}

// ── Root app ────────────────────────────────────────────────────────────────
export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        {/* Invoice verification */}
        <Route
          path="/verify/:orderId"
          element={
            <Suspense fallback={<PageLoader />}>
              <VerifyInvoicePage />
            </Suspense>
          }
        />

        {/* Shop public page — numeric ID */}
        <Route
          path="/shop/:shopId"
          element={
            <LanguageProvider>
              <Suspense fallback={<PageLoader />}>
                <ShopPublicPage />
              </Suspense>
            </LanguageProvider>
          }
        />

        {/* Shop public page — custom slug */}
        <Route
          path="/s/:slug"
          element={
            <LanguageProvider>
              <Suspense fallback={<PageLoader />}>
                <ShopPublicPage />
              </Suspense>
            </LanguageProvider>
          }
        />

        {/* Activity landing pages */}
        <Route path="/spare-parts" element={<ActivityLanding activity="spare-parts" />} />
        <Route path="/grocery" element={<ActivityLanding activity="grocery" />} />
        <Route path="/cafe" element={<ActivityLanding activity="cafe" />} />
        <Route path="/restaurant" element={<ActivityLanding activity="restaurant" />} />
        <Route path="/retail" element={<ActivityLanding activity="retail" />} />

        {/* Main application */}
        <Route
          path="*"
          element={
            <LanguageProvider>
              <AuthProvider>
                <OrgConfigProvider>
                  <AppContent />
                </OrgConfigProvider>
              </AuthProvider>
              <PwaUpdateBar />
            </LanguageProvider>
          }
        />

      </Routes>
    </BrowserRouter>
  );
}
