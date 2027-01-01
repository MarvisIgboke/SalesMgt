import {
  LayoutDashboard,
  ShoppingCart,
  Package,
  Boxes,
  CalendarClock,
  Users,
  Truck,
  Printer,
  Wallet,
  ReceiptText,
  UserCog,
  Clock4,
  Landmark,
  BarChart3,
  TrendingUp,
  Bell,
  Settings,
  CreditCard,
  Gem,
  Tags,
  Building2,
  Layers,
  ClipboardList,
  ClipboardCheck,
  Store,
  Scale,
  BookOpen,
  FileText,
  FileBarChart,
  CalendarDays,
  MessageSquare,
  Shield,
  FolderOpen,
  Megaphone,
  Zap,
  type LucideIcon,
} from 'lucide-react'

export interface NavItem {
  label: string
  path: string
  icon: LucideIcon
  section: 'sales' | 'stock' | 'customers' | 'staff' | 'suppliers' | 'accounting' | 'power' | 'reports' | 'system'
  description?: string
  badge?: NavBadge
  superAdminOnly?: boolean
  /** Only shown when the business runs in mini store mode. */
  miniOnly?: boolean
  /** Any-of permission gate; the item is hidden when the user has none. Omit for always-visible. */
  permissions?: string[]
}

export interface NavBadge {
  key: 'pendingInventory' | 'expiring' | 'lowStock' | 'pendingFinance'
  variant: 'destructive' | 'warning' | 'info' | 'primary'
}

export interface NavSection {
  id: string
  title: string
  items: NavItem[]
}

export const navSections: NavSection[] = [
  {
    id: 'sales',
    title: 'Sales Mgt',
    items: [
      { label: 'POS / Sales', path: '/sales/pos', icon: ShoppingCart, section: 'sales', permissions: ['sales.create'] },
      { label: 'Sales History', path: '/sales/history', icon: ReceiptText, section: 'sales', permissions: ['sales.view'] },
      { label: 'Shifts', path: '/sales/shifts', icon: Clock4, section: 'sales', permissions: ['shifts.view', 'shifts.operate'] },
      { label: 'Sale Sessions', path: '/sales/sale-sessions', icon: Layers, section: 'sales', permissions: ['shifts.view', 'shifts.operate', 'sales.view'] },
      { label: 'EOD / Reports', path: '/sales/eod', icon: ClipboardCheck, section: 'sales', permissions: ['staff_eod.view', 'staff.view', 'sales.view'] },
      { label: 'Variance Report', path: '/sales/variance-report', icon: Scale, section: 'sales', permissions: ['shifts.view', 'sales.view', 'audit.view', 'reports.view'] },
      { label: 'Performance Analysis', path: '/sales/performance', icon: BarChart3, section: 'sales', permissions: ['reports.view', 'dashboard.view', 'sales.view'] },
      { label: 'Product Profit Analysis', path: '/sales/profit-analysis', icon: TrendingUp, section: 'sales', permissions: ['sales.view', 'reports.view', 'accounting.view'] },
    ],
  },
  {
    id: 'stock',
    title: 'Stock / Store Mgt',
    items: [
      { label: 'Store Home', path: '/mini', icon: Store, section: 'stock', permissions: ['dashboard.view'], miniOnly: true },
      { label: 'Vault Dashboard', path: '/stock/vaults', icon: Boxes, section: 'stock', permissions: ['vault.view', 'inventory.view'], badge: { key: 'pendingInventory', variant: 'primary' } },
      { label: 'Products', path: '/stock/products', icon: Package, section: 'stock', permissions: ['products.view', 'sales.create'] },
      { label: 'Catalog', path: '/stock/catalog', icon: Tags, section: 'stock', permissions: ['products.view', 'products.create', 'products.edit'] },
      { label: 'Adjust Audit Trail', path: '/stock/adjustments', icon: ClipboardList, section: 'stock', permissions: ['inventory.view'], badge: { key: 'pendingInventory', variant: 'primary' } },
      { label: 'Auditor Reports', path: '/stock/audits', icon: ClipboardCheck, section: 'stock', permissions: ['audit.view'] },
      { label: 'Expiry Manager', path: '/stock/expiry', icon: CalendarClock, section: 'stock', permissions: ['inventory.view'], badge: { key: 'expiring', variant: 'destructive' } },
      { label: 'Printers', path: '/stock/printers', icon: Printer, section: 'stock', permissions: ['printers.view'] },
    ],
  },
  {
    id: 'customers',
    title: 'Customer Mgt',
    items: [
      { label: 'Customers', path: '/customers', icon: Users, section: 'customers', permissions: ['customers.view', 'sales.create'] },
      { label: 'Customer Sessions', path: '/customers/sessions', icon: Layers, section: 'customers', permissions: ['customer_session.view'] },
      { label: 'Customer Invoices', path: '/customers/invoices', icon: FileText, section: 'customers', permissions: ['customer_invoice.view'] },
      { label: 'Customer Ledger', path: '/customers/ledger', icon: BookOpen, section: 'customers', permissions: ['customer_ledger.view'] },
    ],
  },
  {
    id: 'staff',
    title: 'Staffs Mgt',
    items: [
      { label: 'Staff', path: '/staff', icon: UserCog, section: 'staff', permissions: ['staff.view', 'hr.view'] },
      { label: 'Attendance Mgt', path: '/staff/attendance', icon: Clock4, section: 'staff', permissions: ['staff.view', 'hr.view', 'hr.attendance'] },
      { label: 'Leave Mgt', path: '/staff/leave', icon: CalendarDays, section: 'staff', permissions: ['staff.view', 'hr.view'] },
      { label: 'Salary Mgt', path: '/staff/salary', icon: Wallet, section: 'staff', permissions: ['staff.view', 'hr.view'] },
      { label: 'Tasks Mgt', path: '/staff/tasks', icon: ClipboardList, section: 'staff', permissions: ['staff.view', 'hr.view'] },
      { label: 'Announcements', path: '/staff/announcements', icon: Megaphone, section: 'staff', permissions: ['staff.view', 'hr.view'] },
      { label: 'Query Mgt', path: '/staff/queries', icon: Shield, section: 'staff', permissions: ['staff.view', 'hr.view'] },
      { label: 'Comments Mgt', path: '/staff/comments', icon: MessageSquare, section: 'staff', permissions: ['staff.view', 'hr.view'] },
      { label: 'Notifications', path: '/staff/notifications', icon: Bell, section: 'staff', permissions: ['staff.view', 'hr.view', 'notifications.view'] },
      { label: 'Staff Sales/Shifts', path: '/staff/sales-shifts', icon: ReceiptText, section: 'staff', permissions: ['staff.view', 'shifts.view'] },
      { label: 'Staff Documents', path: '/staff/documents', icon: FolderOpen, section: 'staff', permissions: ['staff.view', 'hr.view'] },
      { label: 'EOD/Reports', path: '/staff/eod', icon: ClipboardCheck, section: 'staff', permissions: ['staff_eod.view', 'staff.view'] },
      { label: 'Branches', path: '/staff/branches', icon: Building2, section: 'staff', permissions: ['staff.edit'] },
      { label: 'Departments', path: '/staff/departments', icon: Layers, section: 'staff', permissions: ['departments.view'] },
    ],
  },
  {
    id: 'suppliers',
    title: 'Suppliers / PO Mgt',
    items: [
      { label: 'Suppliers', path: '/suppliers', icon: Truck, section: 'suppliers', permissions: ['purchases.create', 'purchases.approve', 'purchases.receive'] },
      { label: 'Supplier Payables', path: '/suppliers/payables', icon: ReceiptText, section: 'suppliers', permissions: ['purchases.create', 'purchases.approve'] },
      { label: 'Supplier Ledger', path: '/suppliers/ledger', icon: BookOpen, section: 'suppliers', permissions: ['purchases.create', 'purchases.approve', 'audit.view'] },
      { label: 'Supplier Report', path: '/suppliers/report', icon: FileBarChart, section: 'suppliers', permissions: ['purchases.create', 'purchases.approve', 'audit.view'] },
    ],
  },
  {
    id: 'accounting',
    title: 'Accounting Module',
    items: [
      { label: 'Accounting', path: '/accounting', icon: Landmark, section: 'accounting', permissions: ['accounting.view', 'income.view'] },
      { label: 'Accounting Core', path: '/accounting/journal', icon: Scale, section: 'accounting', permissions: ['journal.view'] },
      { label: 'Finance', path: '/accounting/finance', icon: Wallet, section: 'accounting', permissions: ['finance.view', 'finance.payment_approve', 'finance.payment_reject', 'finance.reconcile'], badge: { key: 'pendingFinance', variant: 'primary' } },
      { label: 'Financial Audits', path: '/accounting/audits', icon: ClipboardCheck, section: 'accounting', permissions: ['finance_audit.view'] },
      { label: 'Expenses', path: '/accounting/expenses', icon: ReceiptText, section: 'accounting', permissions: ['expenses.create', 'expenses.approve', 'finance.view'] },
    ],
  },
  {
    id: 'power',
    title: 'Power Source Time Tracker',
    items: [
      { label: 'Power Tracker', path: '/power', icon: Zap, section: 'power', permissions: ['power.view'] },
    ],
  },
  {
    id: 'reports',
    title: 'Reports',
    items: [
      { label: 'Report Centre', path: '/reports/hub', icon: FileBarChart, section: 'reports', permissions: ['report.view'] },
      { label: 'Financial Report', path: '/reports/financial', icon: Landmark, section: 'reports', permissions: ['reports.view'] },
      { label: 'End of Day Report', path: '/reports/end-of-day', icon: FileText, section: 'reports', permissions: ['reports.view'] },
      { label: 'KPI Appendix', path: '/reports/kpi', icon: BookOpen, section: 'reports' },
    ],
  },
  {
    id: 'system',
    title: 'System',
    items: [
      { label: 'Dashboard', path: '/dashboard', icon: LayoutDashboard, section: 'system', permissions: ['dashboard.view'] },
      { label: 'Notifications', path: '/notifications', icon: Bell, section: 'system', permissions: ['notifications.view'] },
      { label: 'Subscription', path: '/subscription', icon: CreditCard, section: 'system', permissions: ['subscription.view'] },
      { label: 'Resource Allocation', path: '/subscription/allocation', icon: Layers, section: 'system', permissions: ['subscription.manage'] },
      { label: 'Receipt Settings', path: '/settings/receipt', icon: ReceiptText, section: 'system', permissions: ['settings.receipt'] },
      { label: 'Settings', path: '/settings', icon: Settings, section: 'system', permissions: ['wallet.manage', 'staff.permissions'] },
      { label: 'Businesses', path: '/businesses', icon: Building2, section: 'system', superAdminOnly: true },
      { label: 'Plans', path: '/subscription/plans', icon: Gem, section: 'system', superAdminOnly: true },
      { label: 'Invoices', path: '/invoices', icon: ReceiptText, section: 'system', superAdminOnly: true },
      { label: 'Users', path: '/users', icon: Users, section: 'system', superAdminOnly: true },
    ],
  },
]

/** Paths kept when the business switches to mini store mode. */
export const MINI_PATHS = [
  '/mini', '/sales/pos', '/sales/history', '/stock/products', '/stock/vaults',
  '/customers', '/accounting/expenses', '/staff/eod',
  '/reports/end-of-day', '/settings',
]

/** Filter the navigation down to the essential store workflows. */
export function visibleNavSections(miniMode: boolean): NavSection[] {
  if (!miniMode) {
    return navSections
      .map((section) => ({ ...section, items: section.items.filter((item) => !item.miniOnly) }))
      .filter((section) => section.items.length > 0)
  }

  return navSections
    .map((section) => ({
      ...section,
      items: section.items.filter((item) => MINI_PATHS.includes(item.path) || item.miniOnly),
    }))
    .filter((section) => section.items.length > 0)
}

export const flatNav = navSections.flatMap((section) =>
  section.items.map((item) => ({ ...item, sectionId: section.id })),
)

const sectionTitleById: Record<string, string> = Object.fromEntries(
  navSections.map((section) => [section.id, section.title]),
)

/**
 * Resolve the navigation section title that owns a path (longest prefix match).
 * Used to render a consistent mono "eyebrow" label in page headers.
 */
export function navSectionTitleForPath(path: string): string | null {
  const normalized = path.replace(/\/+$/, '') || '/'
  let best: NavItem | null = null

  for (const item of flatNav) {
    const itemPath = item.path.replace(/\/+$/, '')
    if (normalized === itemPath || normalized.startsWith(`${itemPath}/`)) {
      if (!best || item.path.length > best.path.length) best = item
    }
  }

  return best ? (sectionTitleById[best.section] ?? null) : null
}

export const primaryActions = [
  { label: 'Dashboard', path: '/dashboard' },
  { label: 'POS', path: '/sales/pos' },
  { label: 'Products', path: '/stock/products' },
  { label: 'Customers', path: '/customers' },
  { label: 'Reports', path: '/reports' },
]
