import { lazy, Suspense, type ReactNode } from 'react'
import { createBrowserRouter, Navigate, useParams } from 'react-router-dom'
import { AppShell } from '@/components/layout/app-shell'
import { AuthBootstrap } from './auth-bootstrap'
import { RequireAuth, RedirectIfAuthed } from './guards'
import { LoadingState } from '@/components/common/loading-state'

function Page({
  children,
  variant = 'cards',
}: {
  children: ReactNode
  variant?: 'dashboard' | 'table' | 'cards'
}) {
  return <Suspense fallback={<LoadingState variant={variant} />}>{children}</Suspense>
}

const DashboardPage = lazy(() =>
  import('@/pages/dashboard/dashboard-page').then((m) => ({ default: m.DashboardPage })),
)
const PosPage = lazy(() => import('@/pages/pos/pos-page').then((m) => ({ default: m.PosPage })))
const SalesHistoryPage = lazy(() =>
  import('@/pages/sales/sales-history-page').then((m) => ({ default: m.SalesHistoryPage })),
)
const ProductProfitAnalysisPage = lazy(() =>
  import('@/pages/sales/product-profit-analysis-page').then((m) => ({ default: m.ProductProfitAnalysisPage })),
)
const SaleDetailPage = lazy(() =>
  import('@/pages/sales/sale-detail-page').then((m) => ({ default: m.SaleDetailPage })),
)
const ProductsPage = lazy(() =>
  import('@/pages/products/products-page').then((m) => ({ default: m.ProductsPage })),
)
const CatalogPage = lazy(() =>
  import('@/pages/catalog/catalog-page').then((m) => ({ default: m.CatalogPage })),
)
const DepartmentsPage = lazy(() =>
  import('@/pages/departments/departments-page').then((m) => ({ default: m.DepartmentsPage })),
)
const VaultDashboardPage = lazy(() =>
  import('@/pages/vaults/vault-dashboard-page').then((m) => ({ default: m.VaultDashboardPage })),
)
const AdjustmentTrailPage = lazy(() =>
  import('@/pages/inventory/adjustment-trail-page').then((m) => ({
    default: m.AdjustmentTrailPage,
  })),
)
const ExpiryPage = lazy(() =>
  import('@/pages/expiry/expiry-page').then((m) => ({ default: m.ExpiryPage })),
)
const CustomersPage = lazy(() =>
  import('@/pages/customers/customers-page').then((m) => ({ default: m.CustomersPage })),
)
const PurchasingPage = lazy(() =>
  import('@/pages/purchasing/purchasing-page').then((m) => ({ default: m.PurchasingPage })),
)
const SuppliersPage = lazy(() =>
  import('@/pages/suppliers/suppliers-page').then((m) => ({ default: m.SuppliersPage })),
)
const SupplierHubPage = lazy(() =>
  import('@/pages/suppliers/supplier-hub-page').then((m) => ({ default: m.SupplierHubPage })),
)
const SupplierProfilePage = lazy(() =>
  import('@/pages/suppliers/supplier-profile-page').then((m) => ({ default: m.SupplierProfilePage })),
)
const SupplierReportPage = lazy(() =>
  import('@/pages/suppliers/supplier-report-page').then((m) => ({ default: m.SupplierReportPage })),
)
const FinancePage = lazy(() =>
  import('@/pages/finance/finance-page').then((m) => ({ default: m.FinancePage })),
)
const ExpensesPage = lazy(() =>
  import('@/pages/expenses/expenses-page').then((m) => ({ default: m.ExpensesPage })),
)
const PrintersPage = lazy(() =>
  import('@/pages/printers/printers-page').then((m) => ({ default: m.PrintersPage })),
)
const StaffPage = lazy(() => import('@/pages/staff/staff-page').then((m) => ({ default: m.StaffPage })))
const BranchesPage = lazy(() =>
  import('@/pages/branches/branches-page').then((m) => ({ default: m.BranchesPage })),
)
const BusinessesPage = lazy(() =>
  import('@/pages/businesses/businesses-page').then((m) => ({ default: m.BusinessesPage })),
)
const ShiftsPage = lazy(() =>
  import('@/pages/shifts/shifts-page').then((m) => ({ default: m.ShiftsPage })),
)
const ShiftDetailPage = lazy(() =>
  import('@/pages/shifts/shift-detail-page').then((m) => ({ default: m.ShiftDetailPage })),
)
const ShiftHistoryPage = lazy(() =>
  import('@/pages/shifts/shift-history-page').then((m) => ({ default: m.ShiftHistoryPage })),
)
const SaleSessionPage = lazy(() =>
  import('@/pages/shifts/sale-session-page').then((m) => ({ default: m.SaleSessionPage })),
)
const SaleSessionsPage = lazy(() =>
  import('@/pages/sales/sale-sessions-page').then((m) => ({ default: m.SaleSessionsPage })),
)
const VarianceReportPage = lazy(() =>
  import('@/pages/sales/variance-report-page').then((m) => ({ default: m.VarianceReportPage })),
)
const ReportsPage = lazy(() =>
  import('@/pages/reports/reports-page').then((m) => ({ default: m.ReportsPage })),
)
const FinancialReportPage = lazy(() =>
  import('@/pages/reports/financial-report-page').then((m) => ({ default: m.FinancialReportPage })),
)
const NotificationsPage = lazy(() =>
  import('@/pages/notifications/notifications-page').then((m) => ({ default: m.NotificationsPage })),
)
const SubscriptionPage = lazy(() =>
  import('@/pages/subscription/subscription-page').then((m) => ({ default: m.SubscriptionPage })),
)
const PlansPage = lazy(() =>
  import('@/pages/subscription/plans-page').then((m) => ({ default: m.PlansPage })),
)
const ResourceAllocationPage = lazy(() =>
  import('@/pages/subscription/resource-allocation-page').then((m) => ({
    default: m.ResourceAllocationPage,
  })),
)
const InvoicesPage = lazy(() =>
  import('@/pages/invoices/invoices-page').then((m) => ({ default: m.InvoicesPage })),
)
const WalletPage = lazy(() =>
  import('@/pages/wallet/wallet-page').then((m) => ({ default: m.WalletPage })),
)
const SettingsPage = lazy(() =>
  import('@/pages/settings/settings-page').then((m) => ({ default: m.SettingsPage })),
)
const ReceiptSettingsPage = lazy(() =>
  import('@/pages/settings/receipt-settings-page').then((m) => ({
    default: m.ReceiptSettingsPage,
  })),
)
const ProfilePage = lazy(() =>
  import('@/pages/settings/profile-page').then((m) => ({ default: m.ProfilePage })),
)
const KpiAppendixPage = lazy(() =>
  import('@/pages/reference/kpi-appendix-page').then((m) => ({ default: m.KpiAppendixPage })),
)
const EndOfDayPage = lazy(() =>
  import('@/pages/reports/end-of-day-page').then((m) => ({ default: m.EndOfDayPage })),
)
const AccountingPage = lazy(() =>
  import('@/pages/accounting/accounting-page').then((m) => ({ default: m.AccountingPage })),
)
const PerformancePage = lazy(() =>
  import('@/pages/reports/performance-page').then((m) => ({ default: m.PerformancePage })),
)
const AuditsPage = lazy(() =>
  import('@/pages/audits/audits-page').then((m) => ({ default: m.AuditsPage })),
)
const FinancialAuditsPage = lazy(() =>
  import('@/pages/finance/financial-audits-page').then((m) => ({ default: m.FinancialAuditsPage })),
)
const NotFoundPage = lazy(() =>
  import('@/pages/not-found-page').then((m) => ({ default: m.NotFoundPage })),
)
const LandingPage = lazy(() =>
  import('@/pages/landing/landing-page').then((m) => ({ default: m.LandingPage })),
)
const DocsPage = lazy(() =>
  import('@/pages/docs/docs-page').then((m) => ({ default: m.DocsPage })),
)
const TermsPage = lazy(() =>
  import('@/pages/legal/terms-page').then((m) => ({ default: m.TermsPage })),
)
const PrivacyPage = lazy(() =>
  import('@/pages/legal/privacy-page').then((m) => ({ default: m.PrivacyPage })),
)
const LoginPage = lazy(() =>
  import('@/pages/auth/login-page').then((m) => ({ default: m.LoginPage })),
)
const RegisterPage = lazy(() =>
  import('@/pages/auth/register-page').then((m) => ({ default: m.RegisterPage })),
)
const ForgotPasswordPage = lazy(() =>
  import('@/pages/auth/forgot-password-page').then((m) => ({ default: m.ForgotPasswordPage })),
)
const ResetPasswordPage = lazy(() =>
  import('@/pages/auth/reset-password-page').then((m) => ({ default: m.ResetPasswordPage })),
)
const UsersPage = lazy(() =>
  import('@/pages/users/users-page').then((m) => ({ default: m.UsersPage })),
)
const PowerPage = lazy(() =>
  import('@/pages/power/power-page').then((m) => ({ default: m.PowerPage })),
)
const CustomerSessionsPage = lazy(() =>
  import('@/pages/customers/sessions-page').then((m) => ({ default: m.CustomerSessionsPage })),
)
const CustomerSessionDetailPage = lazy(() =>
  import('@/pages/customers/session-detail-page').then((m) => ({ default: m.CustomerSessionDetailPage })),
)
const CustomerInvoicesPage = lazy(() =>
  import('@/pages/customers/invoices-page').then((m) => ({ default: m.CustomerInvoicesPage })),
)
const CustomerInvoiceDetailPage = lazy(() =>
  import('@/pages/customers/invoice-detail-page').then((m) => ({ default: m.CustomerInvoiceDetailPage })),
)
const CustomerLedgerPage = lazy(() =>
  import('@/pages/customers/ledger-page').then((m) => ({ default: m.CustomerLedgerPage })),
)
const CustomerReceiptPage = lazy(() =>
  import('@/pages/customers/receipt-page').then((m) => ({ default: m.CustomerReceiptPage })),
)
const ReportHubPage = lazy(() =>
  import('@/pages/reports/report-hub-page').then((m) => ({ default: m.ReportHubPage })),
)
const ReportRunPage = lazy(() =>
  import('@/pages/reports/report-run-page').then((m) => ({ default: m.ReportRunPage })),
)
const SupplierPayablesPage = lazy(() =>
  import('@/pages/suppliers/payables-page').then((m) => ({ default: m.SupplierPayablesPage })),
)
const SupplierInvoiceDetailPage = lazy(() =>
  import('@/pages/suppliers/invoice-detail-page').then((m) => ({ default: m.SupplierInvoiceDetailPage })),
)
const SupplierPaymentDetailPage = lazy(() =>
  import('@/pages/suppliers/payment-detail-page').then((m) => ({ default: m.SupplierPaymentDetailPage })),
)
const SupplierLedgerPage = lazy(() =>
  import('@/pages/suppliers/ledger-page').then((m) => ({ default: m.SupplierLedgerPage })),
)
const MiniPage = lazy(() =>
  import('@/pages/mini/mini-page').then((m) => ({ default: m.MiniPage })),
)
const StaffHubPage = lazy(() =>
  import('@/pages/staff/staff-hub-page').then((m) => ({ default: m.StaffHubPage })),
)
const StaffDetailsPage = lazy(() =>
  import('@/pages/staff/staff-details-page').then((m) => ({ default: m.StaffDetailsPage })),
)
const AttendanceManagementPage = lazy(() =>
  import('@/pages/staff/staff-hr-pages').then((m) => ({ default: m.AttendanceManagementPage })),
)
const LeaveManagementPage = lazy(() =>
  import('@/pages/staff/staff-hr-pages').then((m) => ({ default: m.LeaveManagementPage })),
)
const SalaryManagementPage = lazy(() =>
  import('@/pages/staff/staff-hr-pages').then((m) => ({ default: m.SalaryManagementPage })),
)
const TasksManagementPage = lazy(() =>
  import('@/pages/staff/staff-engagement-pages').then((m) => ({ default: m.TasksManagementPage })),
)
const QueryManagementPage = lazy(() =>
  import('@/pages/staff/staff-engagement-pages').then((m) => ({ default: m.QueryManagementPage })),
)
const CommentsManagementPage = lazy(() =>
  import('@/pages/staff/staff-engagement-pages').then((m) => ({ default: m.CommentsManagementPage })),
)
const StaffNotificationsPage = lazy(() =>
  import('@/pages/staff/staff-engagement-pages').then((m) => ({ default: m.StaffNotificationsPage })),
)
const AnnouncementsManagementPage = lazy(() =>
  import('@/pages/staff/staff-engagement-pages').then((m) => ({ default: m.AnnouncementsManagementPage })),
)
const StaffSalesShiftsPage = lazy(() =>
  import('@/pages/staff/staff-operations-pages').then((m) => ({ default: m.StaffSalesShiftsPage })),
)
const StaffDocumentsPage = lazy(() =>
  import('@/pages/staff/staff-operations-pages').then((m) => ({ default: m.StaffDocumentsPage })),
)
const StaffEodReportsPage = lazy(() =>
  import('@/pages/staff/staff-operations-pages').then((m) => ({ default: m.StaffEodReportsPage })),
)
const JournalPage = lazy(() =>
  import('@/pages/accounting/journal-page').then((m) => ({ default: m.JournalPage })),
)

/** Redirects a legacy detail URL to the new module-prefixed list/detail path. */
function LegacyRedirect({ to }: { to: string }) {
  const params = useParams()
  const suffix = Object.values(params).filter(Boolean).join('/')

  return <Navigate to={suffix ? `${to}/${suffix}` : to} replace />
}

export const router = createBrowserRouter([
  {
    element: <AuthBootstrap />,
    children: [
      {
        path: '/docs',
        element: (
          <Page variant="cards">
            <DocsPage />
          </Page>
        ),
      },
      {
        path: '/terms',
        element: (
          <Page variant="cards">
            <TermsPage />
          </Page>
        ),
      },
      {
        path: '/privacy',
        element: (
          <Page variant="cards">
            <PrivacyPage />
          </Page>
        ),
      },
      {
        element: <RedirectIfAuthed />,
        children: [
          {
            path: '/',
            element: (
              <Page variant="cards">
                <LandingPage />
              </Page>
            ),
          },
          {
            path: '/login',
            element: (
              <Page variant="cards">
                <LoginPage />
              </Page>
            ),
          },
          {
            path: '/register',
            element: (
              <Page variant="cards">
                <RegisterPage />
              </Page>
            ),
          },
          {
            path: '/forgot-password',
            element: (
              <Page variant="cards">
                <ForgotPasswordPage />
              </Page>
            ),
          },
          {
            path: '/reset-password',
            element: (
              <Page variant="cards">
                <ResetPasswordPage />
              </Page>
            ),
          },
        ],
      },
      {
        element: <RequireAuth />,
        children: [
          {
            element: <AppShell />,
            children: [
              {
                path: '/mini',
                element: (
                  <Page variant="cards">
                    <MiniPage />
                  </Page>
                ),
              },
              {
                path: '/stock/vaults',
                element: (
                  <Page variant="cards">
                    <VaultDashboardPage />
                  </Page>
                ),
              },
              { path: '/stock/store', element: <Navigate to="/stock/vaults" replace /> },
              { path: '/staff/hr', element: <Navigate to="/staff" replace /> },
              { path: '/staff/hr/employees/:id', element: <LegacyRedirect to="/staff" /> },
              {
                path: '/dashboard',
                element: (
                  <Page variant="dashboard">
                    <DashboardPage />
                  </Page>
                ),
              },
              {
                path: '/sales/pos',
                element: (
                  <Page variant="cards">
                    <PosPage />
                  </Page>
                ),
              },
              {
                path: '/sales/history',
                element: (
                  <Page variant="cards">
                    <SalesHistoryPage />
                  </Page>
                ),
              },
              {
                path: '/sales/profit-analysis',
                element: (
                  <Page variant="cards">
                    <ProductProfitAnalysisPage />
                  </Page>
                ),
              },
              {
                path: '/sales/shifts',
                element: (
                  <Page variant="cards">
                    <ShiftsPage />
                  </Page>
                ),
              },
              {
                path: '/sales/shifts/history',
                element: (
                  <Page variant="cards">
                    <ShiftHistoryPage />
                  </Page>
                ),
              },
              {
                path: '/sales/shifts/:id',
                element: (
                  <Page variant="cards">
                    <ShiftDetailPage />
                  </Page>
                ),
              },
              {
                path: '/sales/sale-sessions',
                element: (
                  <Page variant="cards">
                    <SaleSessionsPage />
                  </Page>
                ),
              },
              {
                path: '/sales/eod',
                element: (
                  <Page variant="cards">
                    <StaffEodReportsPage />
                  </Page>
                ),
              },
              {
                path: '/sales/variance-report',
                element: (
                  <Page variant="cards">
                    <VarianceReportPage />
                  </Page>
                ),
              },
              {
                path: '/sales/history/:id',
                element: (
                  <Page variant="cards">
                    <SaleDetailPage />
                  </Page>
                ),
              },
              {
                path: '/stock/products',
                element: (
                  <Page variant="cards">
                    <ProductsPage />
                  </Page>
                ),
              },
              {
                path: '/stock/catalog',
                element: (
                  <Page variant="cards">
                    <CatalogPage />
                  </Page>
                ),
              },
              {
                path: '/staff/departments',
                element: (
                  <Page variant="cards">
                    <DepartmentsPage />
                  </Page>
                ),
              },
              { path: '/stock/inventory', element: <Navigate to="/stock/vaults" replace /> },
              { path: '/stock/trace', element: <Navigate to="/stock/vaults" replace /> },
              {
                path: '/stock/adjustments',
                element: (
                  <Page variant="cards">
                    <AdjustmentTrailPage />
                  </Page>
                ),
              },
              {
                path: '/stock/expiry',
                element: (
                  <Page variant="cards">
                    <ExpiryPage />
                  </Page>
                ),
              },
              {
                path: '/customers',
                element: (
                  <Page variant="cards">
                    <CustomersPage />
                  </Page>
                ),
              },
              {
                path: '/suppliers/purchasing',
                element: (
                  <Page variant="cards">
                    <PurchasingPage />
                  </Page>
                ),
              },
              {
                path: '/suppliers',
                element: (
                  <Page variant="cards">
                    <SupplierHubPage />
                  </Page>
                ),
              },
              {
                path: '/suppliers/report',
                element: (
                  <Page variant="cards">
                    <SupplierReportPage />
                  </Page>
                ),
              },
              {
                path: '/suppliers/classic',
                element: (
                  <Page variant="cards">
                    <SuppliersPage />
                  </Page>
                ),
              },
              {
                path: '/suppliers/:id',
                element: (
                  <Page variant="cards">
                    <SupplierProfilePage />
                  </Page>
                ),
              },
              {
                path: '/stock/printers',
                element: (
                  <Page variant="cards">
                    <PrintersPage />
                  </Page>
                ),
              },
              {
                path: '/accounting/finance',
                element: (
                  <Page variant="cards">
                    <FinancePage />
                  </Page>
                ),
              },
              {
                path: '/accounting/expenses',
                element: (
                  <Page variant="cards">
                    <ExpensesPage />
                  </Page>
                ),
              },
              {
                path: '/staff',
                element: (
                  <Page variant="cards">
                    <StaffHubPage />
                  </Page>
                ),
              },
              {
                path: '/staff/classic',
                element: (
                  <Page variant="cards">
                    <StaffPage />
                  </Page>
                ),
              },
              {
                path: '/staff/attendance',
                element: (<Page variant="cards"><AttendanceManagementPage /></Page>),
              },
              {
                path: '/staff/leave',
                element: (<Page variant="cards"><LeaveManagementPage /></Page>),
              },
              {
                path: '/staff/tasks',
                element: (<Page variant="cards"><TasksManagementPage /></Page>),
              },
              {
                path: '/staff/announcements',
                element: (<Page variant="cards"><AnnouncementsManagementPage /></Page>),
              },
              {
                path: '/staff/queries',
                element: (<Page variant="cards"><QueryManagementPage /></Page>),
              },
              {
                path: '/staff/comments',
                element: (<Page variant="cards"><CommentsManagementPage /></Page>),
              },
              {
                path: '/staff/notifications',
                element: (<Page variant="cards"><StaffNotificationsPage /></Page>),
              },
              {
                path: '/staff/salary',
                element: (<Page variant="cards"><SalaryManagementPage /></Page>),
              },
              {
                path: '/staff/sales-shifts',
                element: (<Page variant="cards"><StaffSalesShiftsPage /></Page>),
              },
              {
                path: '/staff/documents',
                element: (<Page variant="cards"><StaffDocumentsPage /></Page>),
              },
              {
                path: '/staff/:id',
                element: (
                  <Page variant="cards">
                    <StaffDetailsPage />
                  </Page>
                ),
              },
              {
                path: '/staff/branches',
                element: (
                  <Page variant="cards">
                    <BranchesPage />
                  </Page>
                ),
              },
              { path: '/staff/shifts', element: <Navigate to="/sales/shifts" replace /> },
              { path: '/staff/shifts/history', element: <Navigate to="/sales/shifts/history" replace /> },
              { path: '/staff/shifts/:id', element: <LegacyRedirect to="/sales/shifts" /> },
              {
                path: '/sales/sessions/:id',
                element: (
                  <Page variant="cards">
                    <SaleSessionPage />
                  </Page>
                ),
              },
              {
                path: '/reports',
                element: (
                  <Page variant="cards">
                    <ReportsPage />
                  </Page>
                ),
              },
              {
                path: '/reports/hub',
                element: (
                  <Page variant="cards">
                    <ReportHubPage />
                  </Page>
                ),
              },
              {
                path: '/reports/runs/:id',
                element: (
                  <Page variant="cards">
                    <ReportRunPage />
                  </Page>
                ),
              },
              {
                path: '/reports/financial',
                element: (
                  <Page variant="cards">
                    <FinancialReportPage />
                  </Page>
                ),
              },
              {
                path: '/notifications',
                element: (
                  <Page variant="table">
                    <NotificationsPage />
                  </Page>
                ),
              },
              {
                path: '/subscription',
                element: (
                  <Page variant="cards">
                    <SubscriptionPage />
                  </Page>
                ),
              },
              {
                path: '/subscription/plans',
                element: (
                  <Page variant="cards">
                    <PlansPage />
                  </Page>
                ),
              },
              {
                path: '/subscription/allocation',
                element: (
                  <Page variant="cards">
                    <ResourceAllocationPage />
                  </Page>
                ),
              },
              {
                path: '/invoices',
                element: (
                  <Page variant="cards">
                    <InvoicesPage />
                  </Page>
                ),
              },
              {
                path: '/users',
                element: (
                  <Page variant="cards">
                    <UsersPage />
                  </Page>
                ),
              },
              {
                path: '/businesses',
                element: (
                  <Page variant="cards">
                    <BusinessesPage />
                  </Page>
                ),
              },
              {
                path: '/wallet',
                element: (
                  <Page variant="cards">
                    <WalletPage />
                  </Page>
                ),
              },
              {
                path: '/settings/profile',
                element: (
                  <Page variant="cards">
                    <ProfilePage />
                  </Page>
                ),
              },
              {
                path: '/settings/receipt',
                element: (
                  <Page variant="cards">
                    <ReceiptSettingsPage />
                  </Page>
                ),
              },
              {
                path: '/settings',
                element: (
                  <Page variant="cards">
                    <SettingsPage />
                  </Page>
                ),
              },
              {
                path: '/reports/kpi',
                element: (
                  <Page variant="cards">
                    <KpiAppendixPage />
                  </Page>
                ),
              },
              {
                path: '/reports/end-of-day',
                element: (
                  <Page variant="cards">
                    <EndOfDayPage />
                  </Page>
                ),
              },
              {
                path: '/accounting',
                element: (
                  <Page variant="cards">
                    <AccountingPage />
                  </Page>
                ),
              },
              {
                path: '/accounting/journal',
                element: (
                  <Page variant="cards">
                    <JournalPage />
                  </Page>
                ),
              },
              {
                path: '/sales/performance',
                element: (
                  <Page variant="cards">
                    <PerformancePage />
                  </Page>
                ),
              },
              {
                path: '/reports/performance',
                element: <Navigate to="/sales/performance" replace />,
              },
              {
                path: '/stock/audits',
                element: (
                  <Page variant="cards">
                    <AuditsPage />
                  </Page>
                ),
              },
              {
                path: '/accounting/audits',
                element: (
                  <Page variant="cards">
                    <FinancialAuditsPage />
                  </Page>
                ),
              },
              {
                path: '/power',
                element: (
                  <Page variant="cards">
                    <PowerPage />
                  </Page>
                ),
              },
              {
                path: '/customers/sessions',
                element: (
                  <Page variant="cards">
                    <CustomerSessionsPage />
                  </Page>
                ),
              },
              {
                path: '/customers/sessions/:id',
                element: (
                  <Page variant="cards">
                    <CustomerSessionDetailPage />
                  </Page>
                ),
              },
              {
                path: '/customers/invoices',
                element: (
                  <Page variant="cards">
                    <CustomerInvoicesPage />
                  </Page>
                ),
              },
              {
                path: '/customers/invoices/:id',
                element: (
                  <Page variant="cards">
                    <CustomerInvoiceDetailPage />
                  </Page>
                ),
              },
              {
                path: '/customers/ledger',
                element: (
                  <Page variant="cards">
                    <CustomerLedgerPage />
                  </Page>
                ),
              },
              {
                path: '/suppliers/payables',
                element: (
                  <Page variant="cards">
                    <SupplierPayablesPage />
                  </Page>
                ),
              },
              {
                path: '/suppliers/invoices/:id',
                element: (
                  <Page variant="cards">
                    <SupplierInvoiceDetailPage />
                  </Page>
                ),
              },
              {
                path: '/suppliers/payments/:id',
                element: (
                  <Page variant="cards">
                    <SupplierPaymentDetailPage />
                  </Page>
                ),
              },
              {
                path: '/suppliers/ledger',
                element: (
                  <Page variant="cards">
                    <SupplierLedgerPage />
                  </Page>
                ),
              },
              {
                path: '/staff/eod',
                element: (
                  <Page variant="cards">
                    <StaffEodReportsPage />
                  </Page>
                ),
              },
              {
                path: '/customers/receipts/:id',
                element: (
                  <Page variant="cards">
                    <CustomerReceiptPage />
                  </Page>
                ),
              },
              // Legacy URLs redirected to the new module-prefixed paths.
              { path: '/pos', element: <Navigate to="/sales/pos" replace /> },
              { path: '/sales', element: <Navigate to="/sales/history" replace /> },
              { path: '/sales/:id', element: <LegacyRedirect to="/sales/history" /> },
              { path: '/sale-sessions/:id', element: <LegacyRedirect to="/sales/sessions" /> },
              { path: '/customer-receipts/:id', element: <LegacyRedirect to="/customers/receipts" /> },
              { path: '/store', element: <Navigate to="/stock/vaults" replace /> },
              { path: '/products', element: <Navigate to="/stock/products" replace /> },
              { path: '/catalog', element: <Navigate to="/stock/catalog" replace /> },
              { path: '/inventory', element: <Navigate to="/stock/vaults" replace /> },
              { path: '/inventory/trace', element: <Navigate to="/stock/vaults" replace /> },
              { path: '/inventory/adjustments', element: <Navigate to="/stock/adjustments" replace /> },
              { path: '/inventory/expiry', element: <Navigate to="/stock/expiry" replace /> },
              { path: '/printers', element: <Navigate to="/stock/printers" replace /> },
              { path: '/customer-sessions', element: <Navigate to="/customers/sessions" replace /> },
              { path: '/customer-sessions/:id', element: <LegacyRedirect to="/customers/sessions" /> },
              { path: '/customer-invoices', element: <Navigate to="/customers/invoices" replace /> },
              { path: '/customer-invoices/:id', element: <LegacyRedirect to="/customers/invoices" /> },
              { path: '/customer-ledger', element: <Navigate to="/customers/ledger" replace /> },
              { path: '/purchasing', element: <Navigate to="/suppliers/purchasing" replace /> },
              { path: '/supplier-payables', element: <Navigate to="/suppliers/payables" replace /> },
              { path: '/supplier-invoices/:id', element: <LegacyRedirect to="/suppliers/invoices" /> },
              { path: '/supplier-payments/:id', element: <LegacyRedirect to="/suppliers/payments" /> },
              { path: '/supplier-ledger', element: <Navigate to="/suppliers/ledger" replace /> },
              { path: '/hr', element: <Navigate to="/staff/hr" replace /> },
              { path: '/hr/employees/:id', element: <LegacyRedirect to="/staff/hr/employees" /> },
              { path: '/staff-eod', element: <Navigate to="/staff/eod" replace /> },
              { path: '/shifts', element: <Navigate to="/sales/shifts" replace /> },
              { path: '/shifts/history', element: <Navigate to="/sales/shifts/history" replace /> },
              { path: '/shifts/:id', element: <LegacyRedirect to="/sales/shifts" /> },
              { path: '/branches', element: <Navigate to="/staff/branches" replace /> },
              { path: '/departments', element: <Navigate to="/staff/departments" replace /> },
              { path: '/finance', element: <Navigate to="/accounting/finance" replace /> },
              { path: '/expenses', element: <Navigate to="/accounting/expenses" replace /> },
              { path: '/financial-audits', element: <Navigate to="/accounting/audits" replace /> },
              { path: '/audits', element: <Navigate to="/stock/audits" replace /> },
              { path: '/performance', element: <Navigate to="/sales/performance" replace /> },
              { path: '/kpi-appendix', element: <Navigate to="/reports/kpi" replace /> },
              {
                path: '*',
                element: (
                  <Page variant="cards">
                    <NotFoundPage />
                  </Page>
                ),
              },
            ],
          },
        ],
      },
    ],
  },
])