import {
  Landmark, ShoppingCart, Truck, UserCog, Users, Zap, type LucideIcon,
} from 'lucide-react'

export interface CoreFeature {
  icon: LucideIcon
  title: string
  body: string
}

/** The six core modules highlighted across the landing and login pages. */
export const CORE_FEATURES: CoreFeature[] = [
  {
    icon: UserCog,
    title: 'Staff Module',
    body: 'Premium staff details, GPS-based clock-in/out, attendance, leave, payroll, tasks, EOD reports and permissions — HR unified into one module.',
  },
  {
    icon: Truck,
    title: 'Suppliers/PO Mgt',
    body: 'Purchase orders, goods received, supplier invoices, payables, payment history and statements from requisition to settlement.',
  },
  {
    icon: Users,
    title: 'Customers Mgt',
    body: 'Customer accounts, sessions, invoices, receipts, running ledger and printable Customer Ledger documents with credit and deposit tracking.',
  },
  {
    icon: Landmark,
    title: 'Accounting Module',
    body: 'Chart of accounts, journals, trial balance, budgets, bank reconciliation, financial reports and governed approval workflows.',
  },
  {
    icon: ShoppingCart,
    title: 'Efficient POS-Sale Module',
    body: 'Barcode-first checkout, split tenders, cart holds, discounts, refunds and instant receipts with live stock and ledger posting.',
  },
  {
    icon: Zap,
    title: 'Power source Duration Tracker',
    body: 'Track generator, solar and mains runtime, outages, corrections and daily power summaries across every branch.',
  },
]
