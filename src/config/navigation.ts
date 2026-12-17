import {
  LayoutDashboard,
  ShoppingCart,
  Package,
  Boxes,
  CalendarClock,
  History,
  Users,
  ShoppingBag,
  Truck,
  Printer,
  Wallet,
  ReceiptText,
  UserCog,
  Clock4,
  Landmark,
  BarChart3,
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
  Zap,
  type LucideIcon,
} from 'lucide-react'

export interface NavItem {
  label: string
  path: string
  icon: LucideIcon
  section: 'management' | 'operations' | 'finance' | 'people' | 'system' | 'platform'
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
    id: 'management',
    title: 'Management',
    items: [
      { label: 'Store Home', path: '/mini', icon: Store, section: 'management', permissions: ['dashboard.view'], miniOnly: true },
      { label: 'Dashboard', path: '/dashboard', icon: LayoutDashboard, section: 'management', permissions: ['dashboard.view'] },
      { label: 'POS / Sales', path: '/pos', icon: ShoppingCart, section: 'management', permissions: ['sales.create'] },
      { label: 'Sales History', path: '/sales', icon: ReceiptText, section: 'management', permissions: ['sales.view'] },
      { label: 'Finance', path: '/finance', icon: Wallet, section: 'management', permissions: ['finance.view', 'finance.payment_approve', 'finance.payment_reject', 'finance.reconcile'], badge: { key: 'pendingFinance', variant: 'primary' } },
      { label: 'Financial Audits', path: '/financial-audits', icon: ClipboardCheck, section: 'management', permissions: ['finance_audit.view'] },
    ],
  },
  {
    id: 'operations',
    title: 'Operations',
    items: [
      { label: 'Products', path: '/products', icon: Package, section: 'operations', permissions: ['products.view', 'sales.create'] },
      { label: 'Catalog', path: '/catalog', icon: Tags, section: 'operations', permissions: ['products.view', 'products.create', 'products.edit'] },
      { label: 'Departments', path: '/departments', icon: Layers, section: 'operations', permissions: ['departments.view'] },
      { label: 'Central Store', path: '/store', icon: Store, section: 'operations', permissions: ['store.view'] },
      { label: 'Inventory', path: '/inventory', icon: Boxes, section: 'operations', permissions: ['inventory.view'], badge: { key: 'lowStock', variant: 'warning' } },
      { label: 'Adjust Audit Trail', path: '/inventory/adjustments', icon: ClipboardList, section: 'operations', permissions: ['inventory.view'], badge: { key: 'pendingInventory', variant: 'primary' } },
      { label: 'Auditor Reports', path: '/audits', icon: ClipboardCheck, section: 'operations', permissions: ['audit.view'] },
      { label: 'Stock Trace', path: '/inventory/trace', icon: History, section: 'operations', permissions: ['inventory.view'] },
      { label: 'Expiry Manager', path: '/inventory/expiry', icon: CalendarClock, section: 'operations', permissions: ['inventory.view'], badge: { key: 'expiring', variant: 'destructive' } },
      { label: 'Purchasing', path: '/purchasing', icon: ShoppingBag, section: 'operations', permissions: ['purchases.create', 'purchases.approve', 'purchases.receive'] },
      { label: 'Suppliers', path: '/suppliers', icon: Truck, section: 'operations', permissions: ['purchases.create', 'purchases.approve', 'purchases.receive'] },
      { label: 'Supplier Payables', path: '/supplier-payables', icon: ReceiptText, section: 'operations', permissions: ['purchases.create', 'purchases.approve'] },
      { label: 'Supplier Ledger', path: '/supplier-ledger', icon: BookOpen, section: 'operations', permissions: ['purchases.create', 'purchases.approve', 'audit.view'] },
      { label: 'Printers', path: '/printers', icon: Printer, section: 'operations', permissions: ['printers.view'] },
      { label: 'Power Tracker', path: '/power', icon: Zap, section: 'operations', permissions: ['power.view'] },
    ],
  },
  {
    id: 'finance',
    title: 'Finance & People',
    items: [
      { label: 'Expenses', path: '/expenses', icon: ReceiptText, section: 'finance', permissions: ['expenses.create', 'expenses.approve', 'finance.view'] },
      { label: 'Branches', path: '/branches', icon: Building2, section: 'people', permissions: ['staff.edit'] },
      { label: 'Staff', path: '/staff', icon: UserCog, section: 'people', permissions: ['staff.view'] },
      { label: 'HR', path: '/hr', icon: UserCog, section: 'people', permissions: ['hr.view'] },
      { label: 'My EOD', path: '/staff-eod', icon: ClipboardCheck, section: 'people', permissions: ['staff_eod.view'] },
      { label: 'Shifts', path: '/shifts', icon: Clock4, section: 'people', permissions: ['shifts.view', 'shifts.operate'] },
      { label: 'Customers', path: '/customers', icon: Users, section: 'people', permissions: ['customers.view', 'sales.create'] },
      { label: 'Customer Sessions', path: '/customer-sessions', icon: Layers, section: 'people', permissions: ['customer_session.view'] },
      { label: 'Customer Invoices', path: '/customer-invoices', icon: FileText, section: 'people', permissions: ['customer_invoice.view'] },
      { label: 'Customer Ledger', path: '/customer-ledger', icon: BookOpen, section: 'people', permissions: ['customer_ledger.view'] },
    ],
  },
  {
    id: 'system',
    title: 'System',
    items: [
      { label: 'Report Centre', path: '/reports/hub', icon: FileBarChart, section: 'system', permissions: ['report.view'] },
      { label: 'Performance Analysis', path: '/performance', icon: BarChart3, section: 'system', permissions: ['reports.view', 'dashboard.view'] },
      { label: 'Accounting', path: '/accounting', icon: Landmark, section: 'system', permissions: ['accounting.view', 'income.view'] },
      { label: 'Accounting Core', path: '/accounting/journal', icon: Scale, section: 'system', permissions: ['journal.view'] },
      { label: 'KPI Appendix', path: '/kpi-appendix', icon: BookOpen, section: 'system' },
      { label: 'Financial Report', path: '/reports/financial', icon: Landmark, section: 'system', permissions: ['reports.view'] },
      { label: 'End of Day Report', path: '/reports/end-of-day', icon: FileText, section: 'system', permissions: ['reports.view'] },
      { label: 'Receipt Settings', path: '/settings/receipt', icon: ReceiptText, section: 'system', permissions: ['settings.receipt'] },
      { label: 'Notifications', path: '/notifications', icon: Bell, section: 'system', permissions: ['notifications.view'] },
      { label: 'Subscription', path: '/subscription', icon: CreditCard, section: 'system', permissions: ['subscription.view'] },
      { label: 'Resource Allocation', path: '/subscription/allocation', icon: Layers, section: 'system', permissions: ['subscription.manage'] },
      { label: 'Settings', path: '/settings', icon: Settings, section: 'system', permissions: ['wallet.manage', 'staff.permissions'] },
    ],
  },
  {
    id: 'platform',
    title: 'Platform',
    items: [
      { label: 'Businesses', path: '/businesses', icon: Building2, section: 'platform', superAdminOnly: true },
      { label: 'Plans', path: '/subscription/plans', icon: Gem, section: 'platform', superAdminOnly: true },
      { label: 'Invoices', path: '/invoices', icon: ReceiptText, section: 'platform', superAdminOnly: true },
      { label: 'Users', path: '/users', icon: Users, section: 'platform', superAdminOnly: true },
    ],
  },
]

/** Paths kept when the business switches to mini store mode. */
export const MINI_PATHS = [
  '/mini', '/pos', '/sales', '/products', '/store', '/inventory', '/customers',
  '/expenses', '/staff-eod', '/reports/end-of-day', '/settings',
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
  { label: 'POS', path: '/pos' },
  { label: 'Products', path: '/products' },
  { label: 'Customers', path: '/customers' },
  { label: 'Reports', path: '/reports' },
]