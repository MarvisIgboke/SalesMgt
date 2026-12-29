import { useMemo, useState, type ReactNode } from 'react'
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import {
  ArrowUpRight,
  Banknote,
  BookOpen,
  Download,
  Eye,
  FileText,
  Plus,
  ReceiptText,
  RotateCcw,
  Search,
  Table2,
  XCircle,
} from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import { CardActions } from '@/components/common/card-actions'
import { Pagination } from '@/components/common/pagination'
import { LoadingState } from '@/components/common/loading-state'
import { ErrorState } from '@/components/common/error-state'
import { EmptyState } from '@/components/common/empty-state'
import { ViewSwitch } from '@/components/common/view-switch'
import { LIST_PAGE_SIZE } from '@/components/common/card-list'
import {
  ColumnVisibilitySettings,
  useColumnVisibility,
  type ColumnDef,
} from './column-visibility'
import { salesApi, type SaleListItem } from '@/lib/api/endpoints/sales'
import { customerInvoiceApi, type CustomerInvoice } from '@/lib/api/endpoints/customer-invoices'
import { NewInvoiceDialog } from './new-invoice-dialog'
import { NewDebitCustomerDialog } from './new-debit-customer-dialog'
import { CancelSaleDialog } from './cancel-sale-dialog'
import { RefundDepositDialog } from './refund-deposit-dialog'
import { usePermissions } from '@/lib/use-permissions'
import {
  customerRecordsApi,
  type CustomerDepositRecord,
  type CustomerLedgerRecord,
  type CustomerPaymentRecord,
  type CustomerRefundRecord,
} from '@/lib/api/endpoints/customer-records'
import { customersApi } from '@/lib/api/endpoints/customers'
import type { Paginated } from '@/lib/api/types'
import { cn, formatCurrency, formatDate, formatDateTime, formatNumber } from '@/lib/utils'
import { toast } from '@/components/ui/sonner'

export type CustomerRecordsTabKey = 'sales' | 'payments' | 'refunds' | 'ledger' | 'spreadsheet' | 'invoices'

export interface CustomerRecordsFilters {
  customerId: string
  branchId: string
  from: string
  to: string
  viewMode: 'cards' | 'table'
}

interface UnifiedPaymentRow {
  key: string
  kind: 'Customer payment' | 'POS payment' | 'Deposit'
  reference: string
  customer_name: string
  customerId?: number | null
  date: string
  method: string
  amount: number
  status: string
  linked_reference: string
  detail_path?: string
  notes?: string | null
  sourceKind?: 'customer_payment' | 'pos_payment' | 'deposit'
  recordId?: number
  saleId?: number | null
  availableBalance?: number
}

const TAB_META: Record<CustomerRecordsTabKey, {
  title: string
  subtitle: string
  icon: ReactNode
  accent: string
  heroLabel: string
  heroTone: string
}> = {
  sales: {
    title: 'Customer Sales',
    subtitle: 'Every POS tape and credit sale by customer',
    icon: <ReceiptText className="h-5 w-5" />,
    accent: 'from-primary via-info to-success',
    heroLabel: 'Gross sales',
    heroTone: 'text-primary',
  },
  payments: {
    title: 'Payments & Deposits',
    subtitle: 'Collections, POS tenders and prepaid deposits',
    icon: <Banknote className="h-5 w-5" />,
    accent: 'from-success via-primary to-info',
    heroLabel: 'Total inflow',
    heroTone: 'text-success',
  },
  refunds: {
    title: 'Debit Customer',
    subtitle: 'Refund to Customer and Charge Customer entries awaiting or cleared by Finance',
    icon: <RotateCcw className="h-5 w-5" />,
    accent: 'from-destructive via-warning to-primary',
    heroLabel: 'Total debit',
    heroTone: 'text-destructive',
  },
  ledger: {
    title: 'Ledger',
    subtitle: 'Sales & refunds (Dr) vs payments & deposits (Cr) — minus is Receivable, plus is Deposits',
    icon: <BookOpen className="h-5 w-5" />,
    accent: 'from-warning via-primary to-success',
    heroLabel: 'Balance',
    heroTone: 'text-warning',
  },
  spreadsheet: {
    title: 'Spreadsheet',
    subtitle: 'Debit & credit accounting worksheet for all customer transactions',
    icon: <Table2 className="h-5 w-5" />,
    accent: 'from-info via-primary to-success',
    heroLabel: 'Net movement',
    heroTone: 'text-primary',
  },
  invoices: {
    title: 'Invoices',
    subtitle: 'Credit invoices, settlements and balances due',
    icon: <FileText className="h-5 w-5" />,
    accent: 'from-info via-primary to-warning',
    heroLabel: 'Invoice total',
    heroTone: 'text-info',
  },
}

function toneBadge(status: string) {
  const value = status.toLowerCase()
  if (['confirmed', 'paid', 'issued', 'approved', 'active', 'completed', 'verified', 'depleted'].includes(value)) {
    return <Badge variant="success">{status.replace(/_/g, ' ')}</Badge>
  }
  if (['pending', 'partially_paid', 'awaiting_verification', 'awaiting_approval', 'draft'].includes(value)) {
    return <Badge variant="warning">{status.replace(/_/g, ' ')}</Badge>
  }
  if (['voided', 'cancelled', 'rejected', 'refunded'].includes(value)) {
    return <Badge variant="destructive">{status.replace(/_/g, ' ')}</Badge>
  }
  return <Badge variant="outline">{status.replace(/_/g, ' ')}</Badge>
}

function formatWhen(value?: string | null): string {
  if (!value) return '—'
  return value.length === 10 ? formatDate(value) : formatDateTime(value)
}

/** Customer ledger convention: balance_after = previous + credit - debit (positive = Deposit, negative = Receivable). */
async function fetchAllPages<T>(fetchPage: (page: number) => Promise<Paginated<T>>, maxPages = 20): Promise<T[]> {
  const first = await fetchPage(1)
  const rows = [...first.data]
  const lastPage = Math.min(Number(first.meta?.last_page ?? 1), maxPages)
  for (let p = 2; p <= lastPage; p++) {
    const next = await fetchPage(p)
    rows.push(...next.data)
  }
  return rows
}

const APPROVED_SALE_STATUSES = ['completed', 'verified', 'partially_refunded']

export function debitCustomerTypeLabel(type?: string | null): string {
  return type === 'charge_customer' ? 'Charge Customer' : 'Refund to Customer'
}

export function CustomerRecordsTab({
  tab,
  filters,
  onViewModeChange,
  onExportLines,
}: {
  tab: CustomerRecordsTabKey
  filters: CustomerRecordsFilters
  onViewModeChange: (mode: 'cards' | 'table') => void
  onExportLines: (lines: string[], filename: string) => void
}) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { can } = usePermissions()
  const refreshAll = () => {
    for (const key of ['customers', 'customer-records', 'customer-deposits', 'customer-invoices', 'customer-invoice', 'invoice', 'customer-session', 'customer-sessions', 'customer-ledger', 'sales', 'finance']) {
      void queryClient.invalidateQueries({ queryKey: [key] })
    }
  }
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const [kindFilter, setKindFilter] = useState('all')
  const [newInvoiceOpen, setNewInvoiceOpen] = useState(false)
  const [newDebitOpen, setNewDebitOpen] = useState(false)
  const [cancellingSale, setCancellingSale] = useState<SaleListItem | null>(null)
  const [refundingDeposit, setRefundingDeposit] = useState<CustomerDepositRecord | null>(null)
  const [paymentRefundOpen, setPaymentRefundOpen] = useState(false)
  const [debitCustomerId, setDebitCustomerId] = useState<string>('')

  const baseParams = {
    customer_id: filters.customerId !== 'all' ? Number(filters.customerId) : undefined,
    branch_id: filters.branchId !== 'all' ? Number(filters.branchId) : undefined,
    from: filters.from || undefined,
    to: filters.to || undefined,
  }
  const filterKey = JSON.stringify([baseParams.customer_id, baseParams.branch_id, baseParams.from, baseParams.to])
  const [prevFilterKey, setPrevFilterKey] = useState(filterKey)
  if (filterKey !== prevFilterKey) {
    setPrevFilterKey(filterKey)
    setPage(1)
  }

  const sales = useQuery({
    queryKey: ['customer-records', 'sales', baseParams, page],
    queryFn: () => salesApi.list({ ...baseParams, page, per_page: LIST_PAGE_SIZE }),
    enabled: tab === 'sales',
    placeholderData: (prev) => prev,
  })
  const salesExport = useQuery({
    queryKey: ['customer-records', 'sales', 'export', baseParams],
    queryFn: () => fetchAllPages((page) => salesApi.list({ ...baseParams, page, per_page: 100 })),
    enabled: tab === 'sales',
  })
  const invoices = useQuery({
    queryKey: ['customer-records', 'invoices', baseParams, page],
    queryFn: () => customerInvoiceApi.list({ ...baseParams, page, per_page: LIST_PAGE_SIZE }),
    enabled: tab === 'invoices',
    placeholderData: (prev) => prev,
  })
  const invoicesExport = useQuery({
    queryKey: ['customer-records', 'invoices', 'export', baseParams],
    queryFn: () => fetchAllPages((p) => customerInvoiceApi.list({ ...baseParams, page: p, per_page: 100 })),
    enabled: tab === 'invoices',
  })
  const refunds = useQuery({
    queryKey: ['customer-records', 'refunds', baseParams, page],
    queryFn: () => customerRecordsApi.refunds({ ...baseParams, page, per_page: LIST_PAGE_SIZE }),
    enabled: tab === 'refunds',
    placeholderData: (prev) => prev,
  })
  const refundsExport = useQuery({
    queryKey: ['customer-records', 'refunds', 'export', baseParams],
    queryFn: () => fetchAllPages((p) => customerRecordsApi.refunds({ ...baseParams, page: p, per_page: 100 })),
    enabled: tab === 'refunds',
  })
  const ledger = useQuery({
    queryKey: ['customer-records', 'ledger', baseParams, page],
    queryFn: () => customerRecordsApi.ledger({ ...baseParams, page, per_page: LIST_PAGE_SIZE }),
    enabled: tab === 'ledger' || tab === 'spreadsheet',
    placeholderData: (prev) => prev,
  })
  const ledgerExport = useQuery({
    queryKey: ['customer-records', 'ledger', 'export', baseParams],
    queryFn: () => fetchAllPages((p) => customerRecordsApi.ledger({ ...baseParams, page: p, per_page: 100 })),
    enabled: tab === 'ledger' || tab === 'spreadsheet',
  })
  const summary = useQuery({
    queryKey: ['customers', 'summary'],
    queryFn: () => customersApi.summary(),
  })

  const paymentFeeds = useQueries({
    queries: [
      { queryKey: ['customer-records', 'payments', 'all', baseParams], queryFn: () => fetchAllPages((p) => customerRecordsApi.payments({ ...baseParams, page: p, per_page: 100 })), enabled: tab === 'payments' },
      { queryKey: ['customer-records', 'deposits', 'all', baseParams], queryFn: () => fetchAllPages((p) => customerRecordsApi.deposits({ ...baseParams, page: p, per_page: 100 })), enabled: tab === 'payments' },
    ],
  })

  const paymentsData = paymentFeeds[0].data
  const depositsData = paymentFeeds[1].data

  const unifiedPayments = useMemo<UnifiedPaymentRow[]>(() => {
    if (tab !== 'payments') return []
    const payments = paymentsData ?? []
    const deposits = depositsData ?? []
    const rows: UnifiedPaymentRow[] = [
      ...(payments as CustomerPaymentRecord[]).map((p) => ({
        key: `${p.kind}-${p.id}`,
        kind: (p.kind === 'customer_payment' ? 'Customer payment' : 'POS payment') as UnifiedPaymentRow['kind'],
        reference: p.reference,
        customer_name: p.customer_name ?? 'Walk-in',
        customerId: p.customer_id,
        date: p.created_at ?? '',
        method: p.method ?? '—',
        amount: Number(p.amount ?? 0),
        status: p.status,
        linked_reference: p.receipt_reference ?? p.sale_reference ?? '—',
        detail_path: p.sale_id ? `/sales/history/${p.sale_id}` : undefined,
        notes: p.notes,
        sourceKind: p.kind,
        recordId: p.id,
        saleId: p.sale_id,
      })),
      ...(deposits as CustomerDepositRecord[]).map((d) => ({
        key: `deposit-${d.id}`,
        kind: 'Deposit' as const,
        reference: d.reference,
        customer_name: d.customer_name ?? '—',
        customerId: d.customer_id,
        date: d.created_at ?? '',
        method: d.method ?? '—',
        amount: Number(d.amount ?? 0),
        status: d.status,
        linked_reference: d.receipt_reference ?? '—',
        detail_path: undefined,
        sourceKind: 'deposit' as const,
        recordId: d.id,
        availableBalance: Number(d.available_balance ?? 0),
      })),
    ]
    return rows.sort((a, b) => String(b.date).localeCompare(String(a.date)))
  }, [tab, paymentsData, depositsData])

  const meta = tab === 'sales' ? sales.data?.meta
    : tab === 'invoices' ? invoices.data?.meta
    : tab === 'refunds' ? refunds.data?.meta
    : tab === 'payments' ? { total: unifiedPayments.length, current_page: 1, last_page: 1 }
    : ledger.data?.meta

  const loading = tab === 'sales' ? sales.isLoading
    : tab === 'invoices' ? invoices.isLoading
    : tab === 'refunds' ? refunds.isLoading
    : tab === 'payments' ? paymentFeeds.some((q) => q.isLoading)
    : ledger.isLoading

  const errored = tab === 'sales' ? sales.isError
    : tab === 'invoices' ? invoices.isError
    : tab === 'refunds' ? refunds.isError
    : tab === 'payments' ? paymentFeeds.some((q) => q.isError)
    : ledger.isError

  const retry = () => {
    if (tab === 'sales') void sales.refetch()
    else if (tab === 'invoices') void invoices.refetch()
    else if (tab === 'refunds') void refunds.refetch()
    else if (tab === 'payments') paymentFeeds.forEach((q) => void q.refetch())
    else void ledger.refetch()
  }

  const term = search.trim().toLowerCase()
  const matchesSearch = (values: Array<string | null | undefined>) =>
    !term || values.some((v) => (v ?? '').toLowerCase().includes(term))

  const salesRows = (sales.data?.data ?? []).filter((r) =>
    APPROVED_SALE_STATUSES.includes(r.status) &&
    matchesSearch([r.reference, r.customer_name, r.sales_rep, r.payment_status, r.status]),
  )
  const invoiceRows = (invoices.data?.data ?? []).filter((r) =>
    matchesSearch([r.reference, r.customer_name, r.status, r.type]),
  )
  const refundRows = (refunds.data?.data ?? []).filter((r) =>
    matchesSearch([r.reference, r.sale_reference, r.customer_name, r.reason, r.status]),
  )
  const ledgerDisplay = useMemo(() => {
    const all = (ledgerExport.data ?? ledger.data?.data ?? [])
      .slice()
      .sort((a, b) => a.id - b.id)
    const byId = new Map<number, { debit: number; credit: number; balance: number }>()
    for (const row of all) {
      const debit = Math.abs(Number(row.debit ?? 0))
      const credit = Math.abs(Number(row.credit ?? 0))
      // Ledger convention: balance_after = previous + credit - debit (positive = Deposit, negative = Receivable).
      const balance = Number(row.balance_after ?? 0)
      byId.set(row.id, { debit, credit, balance })
    }
    // Current balance = sum of the latest balance_after per customer (works for both
    // a single selected customer and the unfiltered all-customer view).
    const latestByCustomer = new Map<number, number>()
    for (const row of all) {
      latestByCustomer.set(Number(row.customer_id), Number(row.balance_after ?? 0))
    }
    const currentBalance = Math.round([...latestByCustomer.values()].reduce((s, v) => s + v, 0) * 100) / 100
    return { byId, currentBalance }
  }, [ledgerExport.data, ledger.data])

  const ledgerRows = (ledger.data?.data ?? []).filter((r) =>
    matchesSearch([r.reference, r.customer_name, r.type, r.description, r.sale_reference]),
  )
  const paymentRows = unifiedPayments.filter((r) =>
    (kindFilter === 'all' || r.kind === kindFilter) &&
    matchesSearch([r.reference, r.customer_name, r.method, r.status, r.linked_reference]),
  )
  const [paymentsPage, setPaymentsPage] = useState(1)
  const paymentPageKey = `${term}|${kindFilter}|${filterKey}`
  const [prevPaymentPageKey, setPrevPaymentPageKey] = useState(paymentPageKey)
  if (paymentPageKey !== prevPaymentPageKey) {
    setPrevPaymentPageKey(paymentPageKey)
    setPaymentsPage(1)
  }
  const paymentLastPage = Math.max(1, Math.ceil(paymentRows.length / LIST_PAGE_SIZE))
  const visiblePaymentRows = paymentRows.slice((paymentsPage - 1) * LIST_PAGE_SIZE, paymentsPage * LIST_PAGE_SIZE)

  const paymentRefundAction = (row: UnifiedPaymentRow): (() => void) | null => {
    if (row.sourceKind === 'deposit' && can('customer_deposit.refund') && (row.availableBalance ?? 0) > 0) {
      const deposit = (depositsData ?? []).find((d) => d.id === row.recordId) ?? null
      return deposit ? () => setRefundingDeposit(deposit) : null
    }
    if ((row.sourceKind === 'pos_payment' || row.sourceKind === 'customer_payment') && can('sales.refund') && row.customerId) {
      return () => { setDebitCustomerId(String(row.customerId)); setPaymentRefundOpen(true) }
    }
    return null
  }

  const saleCancelAction = (sale: SaleListItem): (() => void) | null => {
    if (!can('sales.cancel') || ['cancelled', 'refunded'].includes(sale.status)) return null
    return () => setCancellingSale(sale)
  }

  const info = TAB_META[tab]
  const isLedgerView = tab === 'ledger' || tab === 'spreadsheet'
  const currentCurrency = summary.data?.data.currency ?? 'NGN'

  const successfulPaymentRows = paymentRows.filter((r) => {
    const status = (r.status ?? '').toLowerCase()
    if (r.kind === 'Deposit') return !['cancelled', 'rejected', 'pending'].includes(status)
    return ['confirmed', 'completed', 'active', 'paid', 'verified', 'issued'].includes(status)
  })

  const heroValue = (() => {
    if (tab === 'sales') return formatCurrency((salesExport.data ?? salesRows).filter((r) => APPROVED_SALE_STATUSES.includes(r.status)).reduce((s, r) => s + r.total, 0), currentCurrency)
    if (tab === 'payments') return formatCurrency(successfulPaymentRows.reduce((s, r) => s + r.amount, 0))
    if (tab === 'refunds') return formatCurrency((refundsExport.data ?? refundRows).filter((r) => r.status === 'completed' || r.status === 'approved').reduce((s, r) => s + r.total, 0))
    if (tab === 'invoices') return formatCurrency((invoicesExport.data ?? invoiceRows).reduce((s, r) => s + r.total, 0))
    return formatCurrency(Math.abs(ledgerDisplay.currentBalance))
  })()

  const heroLabel = tab === 'ledger'
    ? (ledgerDisplay.currentBalance > 0 ? 'Deposit' : ledgerDisplay.currentBalance < 0 ? 'Receivable' : 'Settled')
    : info.heroLabel
  const heroTone = tab === 'ledger'
    ? (ledgerDisplay.currentBalance > 0 ? 'text-success' : ledgerDisplay.currentBalance < 0 ? 'text-warning' : 'text-muted-foreground')
    : info.heroTone

  const ribbon = (() => {
    if (tab === 'sales') {
      const rows = (salesExport.data ?? salesRows).filter((r) => APPROVED_SALE_STATUSES.includes(r.status))
      return [
        { label: 'Sales', value: formatNumber(rows.length) },
        { label: 'Collected', value: formatCurrency(rows.reduce((s, r) => s + r.paid_amount, 0), currentCurrency) },
        { label: 'Credit / Unpaid', value: formatNumber(rows.filter((r) => r.payment_status === 'credit' || r.payment_status === 'unpaid').length) },
      ]
    }
    if (tab === 'payments') {
      return [
        { label: 'Records', value: formatNumber(paymentRows.length) },
        { label: 'Confirmed', value: formatNumber(successfulPaymentRows.length) },
        { label: 'Deposits', value: formatNumber(paymentRows.filter((r) => r.kind === 'Deposit').length) },
      ]
    }
    if (tab === 'refunds') {
      const rows = refundsExport.data ?? refundRows
      return [
        { label: 'Refunds', value: formatNumber(rows.length) },
        { label: 'Approved', value: formatNumber(rows.filter((r) => r.status === 'approved').length) },
        { label: 'Pending', value: formatNumber(rows.filter((r) => r.status === 'pending').length) },
      ]
    }
    if (tab === 'invoices') {
      const rows = invoicesExport.data ?? invoiceRows
      return [
        { label: 'Invoices', value: formatNumber(rows.length) },
        { label: 'Paid', value: formatNumber(rows.filter((r) => r.status === 'paid').length) },
        { label: 'Balance due', value: formatCurrency(rows.reduce((s, r) => s + r.balance_due, 0)) },
      ]
    }
    const rows = ledgerExport.data ?? ledgerRows
    const totalDr = rows.reduce((s, r) => s + (ledgerDisplay.byId.get(r.id)?.debit ?? 0), 0)
    const totalCr = rows.reduce((s, r) => s + (ledgerDisplay.byId.get(r.id)?.credit ?? 0), 0)
    return [
      { label: 'Debit (Dr)', value: formatCurrency(totalDr) },
      { label: 'Credit (Cr)', value: formatCurrency(totalCr) },
      { label: ledgerDisplay.currentBalance > 0 ? 'Deposit' : ledgerDisplay.currentBalance < 0 ? 'Receivable' : 'Settled', value: formatCurrency(Math.abs(ledgerDisplay.currentBalance)) },
    ]
  })()

  const columns: ColumnDef[] = (() => {
    if (tab === 'sales') return [
      { key: 'Reference', label: 'Reference' }, { key: 'Customer', label: 'Customer' },
      { key: 'Date', label: 'Date' }, { key: 'Items', label: 'Items' },
      { key: 'Total', label: 'Total' }, { key: 'Paid', label: 'Paid' },
      { key: 'Payment', label: 'Payment' }, { key: 'Status', label: 'Status' },
      { key: 'Rep', label: 'Rep' },
    ]
    if (tab === 'payments') return [
      { key: 'Reference', label: 'Reference' }, { key: 'Kind', label: 'Kind' },
      { key: 'Customer', label: 'Customer' }, { key: 'Date', label: 'Date' },
      { key: 'Method', label: 'Method' }, { key: 'Amount', label: 'Amount' },
      { key: 'Status', label: 'Status' }, { key: 'Linked', label: 'Linked' },
    ]
    if (tab === 'refunds') return [
      { key: 'Reference', label: 'Reference' }, { key: 'Type', label: 'Type' },
      { key: 'Customer', label: 'Customer' }, { key: 'Date', label: 'Date' },
      { key: 'Amount', label: 'Amount' }, { key: 'Reason', label: 'Reason' },
      { key: 'Status', label: 'Status' }, { key: 'Approved by', label: 'Approved by' },
    ]
    if (tab === 'invoices') return [
      { key: 'Reference', label: 'Reference' }, { key: 'Customer', label: 'Customer' },
      { key: 'Issued', label: 'Issued' }, { key: 'Due', label: 'Due' },
      { key: 'Amount', label: 'Amount' }, { key: 'Balance due', label: 'Balance due' },
      { key: 'Status', label: 'Status' },
    ]
    return [
      { key: 'Date / Time', label: 'Date / Time' }, { key: 'Customer', label: 'Customer' },
      { key: 'Type', label: 'Type' }, { key: 'Reference', label: 'Reference' },
      { key: 'Description', label: 'Description' }, { key: 'Debit', label: 'Debit (Dr)' },
      { key: 'Credit', label: 'Credit (Cr)' }, { key: 'Balance', label: 'Balance' },
    ]
  })()

  const visibility = useColumnVisibility(`customers-${tab}`, columns)

  const buildExportLines = (): string[] => {
    const header = [columns.filter((c) => visibility.isVisible(c.key)).map((c) => c.label).join(',')]
    const cell = (value: unknown) => {
      const text = String(value ?? '')
      return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
    }
    if (tab === 'sales') {
      header.push(...salesRows.map((r) => [
        r.reference, r.customer_name ?? '', formatDateTime(r.created_at), r.item_count,
        r.total, r.paid_amount, r.payment_status, r.status, r.sales_rep,
      ].filter((_, i) => visibility.isVisible(columns[i].key)).map(cell).join(',')))
    } else if (tab === 'payments') {
      header.push(...visiblePaymentRows.map((r) => [
        r.reference, r.kind, r.customer_name, formatWhen(r.date), r.method,
        r.amount, r.status, r.linked_reference,
      ].filter((_, i) => visibility.isVisible(columns[i].key)).map(cell).join(',')))
    } else if (tab === 'refunds') {
      header.push(...refundRows.map((r) => [
        r.reference, debitCustomerTypeLabel(r.type), r.customer_name ?? '', formatWhen(r.created_at),
        r.total, r.reason ?? '', r.status, r.approved_by_name ?? '',
      ].filter((_, i) => visibility.isVisible(columns[i].key)).map(cell).join(',')))
    } else if (tab === 'invoices') {
      header.push(...invoiceRows.map((r) => [
        r.reference, r.customer_name ?? '', r.issue_date, r.due_date ?? '',
        r.total, r.balance_due, r.status,
      ].filter((_, i) => visibility.isVisible(columns[i].key)).map(cell).join(',')))
    } else {
      header.push(...ledgerRows.map((r) => {
        const d = ledgerDisplay.byId.get(r.id) ?? { debit: r.debit, credit: r.credit, balance: r.balance_after }
        return [
          formatWhen(r.created_at), r.customer_name ?? '', r.type.replace(/_/g, ' '),
          r.reference ?? '', r.description ?? '', d.debit, d.credit, d.balance,
        ].filter((_, i) => visibility.isVisible(columns[i].key)).map(cell).join(',')
      }))
    }
    return header
  }

  const renderCell = (col: string, row: Record<string, unknown>): ReactNode => {
    switch (col) {
      case 'Reference':
        return <span className="whitespace-nowrap font-mono text-xs font-bold text-primary">{String(row.reference ?? '—')}</span>
      case 'Customer':
        return <span className="whitespace-nowrap text-xs font-semibold">{String(row.customer_name ?? 'Walk-in')}</span>
      case 'Date':
        return <span className="whitespace-nowrap font-mono text-[10px] text-muted-foreground">{formatWhen(String(row.date ?? ''))}</span>
      case 'Date / Time':
        return <span className="whitespace-nowrap font-mono text-[10px] text-muted-foreground">{formatWhen(String(row.created_at ?? ''))}</span>
      case 'Items':
        return <span className="font-mono text-xs">{formatNumber(Number(row.item_count ?? 0))}</span>
      case 'Total':
      case 'Amount':
        return <span className="whitespace-nowrap font-mono text-xs font-bold">{formatCurrency(Number(row.amount ?? row.total ?? 0), currentCurrency)}</span>
      case 'Paid':
        return <span className="whitespace-nowrap font-mono text-xs font-bold text-success">{formatCurrency(Number(row.paid_amount ?? 0), currentCurrency)}</span>
      case 'Debit':
        return <span className={cn('whitespace-nowrap font-mono text-xs font-bold', Number(row.debit ?? 0) > 0 ? 'text-warning' : 'text-muted-foreground/40')}>{Number(row.debit ?? 0) > 0 ? formatCurrency(Number(row.debit)) : '—'}</span>
      case 'Credit':
        return <span className={cn('whitespace-nowrap font-mono text-xs font-bold', Number(row.credit ?? 0) > 0 ? 'text-success' : 'text-muted-foreground/40')}>{Number(row.credit ?? 0) > 0 ? formatCurrency(Number(row.credit)) : '—'}</span>
      case 'Balance': {
        const balance = row.balance === undefined ? Number(row.balance_after ?? 0) : Number(row.balance)
        return (
          <span className={cn('whitespace-nowrap font-mono text-xs font-bold', balance > 0 ? 'text-success' : balance < 0 ? 'text-warning' : 'text-muted-foreground')}>
            {balance === 0 ? formatCurrency(0) : `${balance > 0 ? 'Deposit ' : 'Receivable '}${formatCurrency(Math.abs(balance))}`}
          </span>
        )
      }
      case 'Balance due':
        return <span className="whitespace-nowrap font-mono text-xs font-bold text-warning">{formatCurrency(Number(row.balance_due ?? 0))}</span>
      case 'Status':
      case 'Payment':
        return toneBadge(String(row.status ?? row.payment_status ?? '—'))
      case 'Kind':
      case 'Type':
        return <Badge variant="outline">{String(row.kind ?? row.type ?? '—').replace(/_/g, ' ')}</Badge>
      case 'Method':
        return <span className="whitespace-nowrap font-mono text-[10px] text-muted-foreground">{String(row.method ?? '—').replace(/_/g, ' ')}</span>
      case 'Linked':
      case 'Issued':
        return <span className="whitespace-nowrap font-mono text-[10px] text-muted-foreground">{formatDate(String(row.issue_date ?? ''))}</span>
      case 'Due':
        return <span className="whitespace-nowrap font-mono text-[10px] text-muted-foreground">{formatDate(String(row.due_date ?? ''))}</span>
      case 'Reason':
      case 'Description':
        return <span className="max-w-xs truncate text-xs text-muted-foreground">{String(row.reason ?? row.description ?? '—')}</span>
      case 'Rep':
      case 'Approved by':
        return <span className="whitespace-nowrap text-xs text-muted-foreground">{String(row.sales_rep ?? row.approved_by_name ?? '—')}</span>
      default:
        return <span className="text-xs">{String(row[col] ?? '—')}</span>
    }
  }

  const tableRows: Array<{ key: string; data: Record<string, unknown>; actions: Array<{ label: string; icon: ReactNode; onClick: () => void }> }> = (() => {
    if (tab === 'sales') {
      return salesRows.map((r: SaleListItem) => ({
        key: `sale-${r.id}`,
        data: r as unknown as Record<string, unknown>,
        actions: [
          { label: 'View sale', icon: <Eye className="h-3.5 w-3.5" />, onClick: () => navigate(`/sales/history/${r.id}`) },
          ...(saleCancelAction(r)
            ? [{ label: 'Cancel sale', icon: <XCircle className="h-3.5 w-3.5" />, onClick: saleCancelAction(r)! }]
            : []),
        ],
      }))
    }
    if (tab === 'payments') {
      return visiblePaymentRows.map((r) => {
        const refund = paymentRefundAction(r)
        return {
          key: r.key,
          data: r as unknown as Record<string, unknown>,
          actions: [
            ...(r.detail_path ? [{ label: 'Open', icon: <ArrowUpRight className="h-3.5 w-3.5" />, onClick: () => navigate(r.detail_path!) }] : []),
            ...(refund ? [{ label: 'Refund', icon: <RotateCcw className="h-3.5 w-3.5" />, onClick: refund }] : []),
          ],
        }
      })
    }
    if (tab === 'refunds') {
      return refundRows.map((r: CustomerRefundRecord) => ({
        key: `refund-${r.id}`,
        data: { ...r, type: debitCustomerTypeLabel(r.type) } as unknown as Record<string, unknown>,
        actions: [],
      }))
    }
    if (tab === 'invoices') {
      return invoiceRows.map((r: CustomerInvoice) => ({
        key: `invoice-${r.id}`,
        data: r as unknown as Record<string, unknown>,
        actions: [{ label: 'View invoice', icon: <Eye className="h-3.5 w-3.5" />, onClick: () => navigate(`/customers/invoices/${r.id}`) }],
      }))
    }
    return ledgerRows.map((r: CustomerLedgerRecord) => ({
      key: `ledger-${r.id}`,
      data: { ...r, ...(ledgerDisplay.byId.get(r.id) ?? {}) } as unknown as Record<string, unknown>,
      actions: [
        ...(r.sale_id ? [{ label: 'View sale', icon: <Eye className="h-3.5 w-3.5" />, onClick: () => navigate(`/sales/history/${r.sale_id}`) }] : []),
        ...(r.pos_payment_id ? [{ label: 'View payment', icon: <Banknote className="h-3.5 w-3.5" />, onClick: () => navigate('/sales/history?view=payments') }] : []),
      ],
    }))
  })()

  const cardItems = (() => {
    if (tab === 'sales') return salesRows.map((r) => ({
      key: `sale-${r.id}`,
      title: r.reference,
      subtitle: `${r.customer_name ?? 'Walk-in'} · ${formatWhen(r.created_at)}`,
      badge: toneBadge(r.status),
      hero: formatCurrency(r.total, currentCurrency),
      meta: [
        { label: 'Paid', value: formatCurrency(r.paid_amount, currentCurrency) },
        { label: 'Items', value: formatNumber(r.item_count) },
        { label: 'Payment', value: r.payment_status.replace(/_/g, ' ') },
      ],
      action: { label: 'View tape', onClick: () => navigate(`/sales/history/${r.id}`) },
      extraAction: saleCancelAction(r) ? { label: 'Cancel sale', onClick: saleCancelAction(r)! } : null,
    }))
    if (tab === 'payments') return visiblePaymentRows.map((r) => ({
      key: r.key,
      title: r.reference,
      subtitle: `${r.customer_name} · ${formatWhen(r.date)}`,
      badge: toneBadge(r.status),
      hero: formatCurrency(r.amount),
      meta: [
        { label: 'Kind', value: r.kind },
        { label: 'Method', value: r.method.replace(/_/g, ' ') },
        { label: 'Linked', value: r.linked_reference },
      ],
      action: r.detail_path ? { label: 'Open', onClick: () => navigate(r.detail_path!) } : null,
      extraAction: paymentRefundAction(r) ? { label: 'Refund', onClick: paymentRefundAction(r)! } : null,
    }))
    if (tab === 'refunds') return refundRows.map((r) => ({
      key: `refund-${r.id}`,
      title: r.reference,
      subtitle: `${debitCustomerTypeLabel(r.type)} · ${r.customer_name ?? 'Walk-in'} · ${formatWhen(r.created_at)}`,
      badge: toneBadge(r.status),
      hero: formatCurrency(r.total),
      meta: [
        { label: 'Date', value: formatWhen(r.created_at) },
        { label: 'Reason', value: r.reason ?? '—' },
        { label: 'Approved by', value: r.approved_by_name ?? '—' },
      ],
      action: null,
      extraAction: null,
    }))
    if (tab === 'invoices') return invoiceRows.map((r) => ({
      key: `invoice-${r.id}`,
      title: r.reference,
      subtitle: `${r.customer_name ?? '—'} · Issued ${formatDate(r.issue_date)}`,
      badge: toneBadge(r.status),
      hero: formatCurrency(r.total),
      meta: [
        { label: 'Balance due', value: formatCurrency(r.balance_due) },
        { label: 'Due date', value: formatDate(r.due_date ?? '') },
        { label: 'Type', value: r.type },
      ],
      action: { label: 'View invoice', onClick: () => navigate(`/customers/invoices/${r.id}`) },
      extraAction: null,
    }))
    return ledgerRows.map((r) => {
      const d = ledgerDisplay.byId.get(r.id) ?? { debit: r.debit, credit: r.credit, balance: r.balance_after }
      const balance = Number(d.balance ?? 0)
      return {
        key: `ledger-${r.id}`,
        title: r.reference ?? r.type.replace(/_/g, ' '),
        subtitle: `${r.customer_name ?? '—'} · ${formatWhen(r.created_at)} · ${balance > 0 ? 'Deposit' : balance < 0 ? 'Receivable' : 'Settled'}`,
        badge: <Badge variant={d.debit > 0 ? 'warning' : 'success'}>{r.type.replace(/_/g, ' ')}</Badge>,
        hero: formatCurrency(d.debit > 0 ? d.debit : d.credit),
        meta: [
          { label: 'Debit', value: formatCurrency(d.debit) },
          { label: 'Credit', value: formatCurrency(d.credit) },
          { label: balance > 0 ? 'Deposit' : balance < 0 ? 'Receivable' : 'Balance', value: formatCurrency(Math.abs(balance)) },
        ],
        action: r.sale_id ? { label: 'View sale', onClick: () => navigate(`/sales/history/${r.sale_id}`) } : null,
        extraAction: null,
      }
    })
  })()

  return (
    <>
    <Card className="overflow-hidden border-border/80 shadow-[0_18px_50px_-30px_rgba(0,0,0,0.45)]">
      <div className={cn('h-1 bg-gradient-to-r', info.accent)} />
      <CardContent className="space-y-4 p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-primary/12 text-primary ring-1 ring-primary/20">
              {info.icon}
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-semibold tracking-tight text-foreground">{info.title}</h2>
                <span className="rounded-full bg-primary/10 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-primary">
                  {formatNumber(meta?.total ?? 0)}
                </span>
              </div>
              <p className="mt-0.5 text-xs text-muted-foreground">{info.subtitle}</p>
            </div>
          </div>
          <div className="text-right">
            <p className="font-mono text-[9px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">{heroLabel}</p>
            <p className={cn('mt-0.5 font-mono text-2xl font-extrabold tracking-tight', heroTone)}>{heroValue}</p>
          </div>
        </div>

        <div className="grid grid-cols-3 divide-x divide-border/70 rounded-2xl border border-border/70 bg-surface-sunken/70 px-4 py-3">
          {ribbon.map((item) => (
            <div key={item.label} className="min-w-0 px-2 text-center">
              <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">{item.label}</p>
              <p className="mt-0.5 truncate font-mono text-sm font-bold text-foreground">{item.value}</p>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative min-w-52 flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search records…" className="h-9 pl-9" />
          </div>
          {tab === 'payments' && (
            <select
              aria-label="Payment record kind"
              value={kindFilter}
              onChange={(e) => setKindFilter(e.target.value)}
              className="h-9 rounded-lg border border-input bg-background px-3 text-xs"
            >
              <option value="all">All kinds</option>
              <option value="Customer payment">Customer payments</option>
              <option value="POS payment">POS payments</option>
              <option value="Deposit">Deposits</option>
            </select>
          )}
          <div className="ml-auto flex items-center gap-2">
            {tab === 'invoices' && can('customer_invoice.issue') && (
              <Button variant="outline" size="sm" onClick={() => setNewInvoiceOpen(true)}>
                <Plus className="h-3.5 w-3.5" /> New invoice
              </Button>
            )}
            {tab === 'refunds' && can('sales.refund') && (
              <Button variant="default" size="sm" onClick={() => setNewDebitOpen(true)}>
                <Plus className="h-3.5 w-3.5" /> New debit
              </Button>
            )}
            <ViewSwitch value={filters.viewMode} onChange={(mode) => { setPage(1); onViewModeChange(mode) }} />
            <Button
              variant="outline"
              size="sm"
              disabled={tableRows.length === 0}
              onClick={() => {
                onExportLines(buildExportLines(), `customers-${tab}`)
                toast.success('Export ready')
              }}
            >
              <Download className="h-3.5 w-3.5" /> Export visible columns
            </Button>
          </div>
        </div>

        {loading && <LoadingState rows={5} />}
        {errored && <ErrorState error={null} onRetry={retry} />}
        {!loading && !errored && (
          filters.viewMode === 'cards' ? (
            cardItems.length === 0 ? (
              <EmptyState title="No records" description="Try adjusting the filters." icon={info.icon} />
            ) : (
              <div className="grid gap-3 lg:grid-cols-2">
                {cardItems.map((item) => (
                  <div key={item.key} className="rounded-2xl border border-border/80 bg-surface-elevated p-4 pl-5 relative overflow-hidden">
                    <div className="absolute inset-y-0 left-0 w-1 bg-primary" />
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="truncate font-mono text-xs font-bold text-primary">{item.title}</p>
                          {item.badge}
                        </div>
                        <p className="truncate text-xs text-muted-foreground">{item.subtitle}</p>
                      </div>
                      <p className="shrink-0 font-mono text-sm font-extrabold text-foreground">{item.hero}</p>
                    </div>
                    <div className="mt-3 grid grid-cols-3 gap-2 rounded-xl bg-surface-sunken/60 px-3 py-2">
                      {item.meta.map((m) => (
                        <div key={m.label} className="min-w-0">
                          <p className="font-mono text-[9px] uppercase text-muted-foreground">{m.label}</p>
                          <p className="truncate font-mono text-xs font-bold">{m.value}</p>
                        </div>
                      ))}
                    </div>
                    {(item.action || item.extraAction) && (
                      <div className="mt-3 flex justify-end gap-2">
                        {item.action && (
                          <Button variant="outline" size="sm" onClick={item.action.onClick}>
                            <ArrowUpRight className="h-3.5 w-3.5" /> {item.action.label}
                          </Button>
                        )}
                        {item.extraAction && (
                          <Button variant="ghost" size="sm" onClick={item.extraAction.onClick}>
                            {item.extraAction.label === 'Refund'
                              ? <RotateCcw className="h-3.5 w-3.5" />
                              : <XCircle className="h-3.5 w-3.5" />}
                            {' '}{item.extraAction.label}
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )
          ) : (
            <div className="overflow-x-auto rounded-2xl border border-border/80 bg-surface-elevated">
              <Table>
                <TableHeader><TableRow className="bg-surface-sunken/70">
                  {columns.filter((c) => visibility.isVisible(c.key)).map((c) => (
                    <TableHead key={c.key} className={cn('whitespace-nowrap font-mono text-[10px] uppercase', /amount|total|paid|debit|credit|balance/i.test(c.key) && 'text-right')}>
                      {c.label}
                    </TableHead>
                  ))}
                  <TableHead className="w-14 text-right">
                    <ColumnVisibilitySettings columns={columns} visibility={visibility} />
                  </TableHead>
                </TableRow></TableHeader>
                <TableBody>
                  {tableRows.length === 0 ? (
                    <TableRow><TableCell colSpan={visibility.visible.length + 1} className="py-10 text-center text-xs text-muted-foreground">No records in this view.</TableCell></TableRow>
                  ) : (
                    tableRows.map((row) => (
                      <TableRow key={row.key} className="hover:bg-surface-sunken/40">
                        {columns.filter((c) => visibility.isVisible(c.key)).map((c) => (
                          <TableCell key={c.key} className={cn(/amount|total|paid|debit|credit|balance/i.test(c.key) && 'text-right')}>
                            {renderCell(c.key, row.data)}
                          </TableCell>
                        ))}
                        <TableCell className="text-right">
                          <CardActions iconOnly actions={row.actions} />
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
                {isLedgerView && tab === 'spreadsheet' && tableRows.length > 0 && (
                  <tfoot>
                    <TableRow className="border-t-2 border-primary/30 bg-primary/5">
                      {(() => {
                        const visibleCols = columns.filter((c) => visibility.isVisible(c.key))
                        const firstTotal = visibleCols.findIndex((c) => ['Debit', 'Credit', 'Balance'].includes(c.key))
                        return (
                          <>
                            {firstTotal >= 0 && (
                              <TableCell colSpan={firstTotal} className="text-xs font-semibold uppercase tracking-wider">Totals</TableCell>
                            )}
                            {visibleCols.slice(Math.max(0, firstTotal)).map((c) => (
                              <TableCell key={c.key} className="text-right font-mono text-xs font-extrabold">
                                {c.key === 'Debit' && <span className="text-warning">{formatCurrency((ledgerExport.data ?? ledgerRows).reduce((s, r) => s + Number(r.debit ?? 0), 0))}</span>}
                                {c.key === 'Credit' && <span className="text-success">{formatCurrency((ledgerExport.data ?? ledgerRows).reduce((s, r) => s + Number(r.credit ?? 0), 0))}</span>}
                                {c.key === 'Balance' && <span>{formatCurrency(Math.abs(ledgerDisplay.currentBalance))} {ledgerDisplay.currentBalance > 0 ? 'Deposit' : ledgerDisplay.currentBalance < 0 ? 'Receivable' : ''}</span>}
                              </TableCell>
                            ))}
                            <TableCell />
                          </>
                        )
                      })()}
                    </TableRow>
                  </tfoot>
                )}
              </Table>
            </div>
          )
        )}

        <Pagination
          page={tab === 'payments' ? paymentsPage : (meta?.current_page ?? page)}
          lastPage={tab === 'payments' ? paymentLastPage : (meta?.last_page ?? 1)}
          total={tab === 'payments' ? paymentRows.length : meta?.total}
          totalLabel={tab}
          isFetching={false}
          onPageChange={tab === 'payments' ? setPaymentsPage : setPage}
        />
      </CardContent>
    </Card>
    {tab === 'invoices' && (
      <NewInvoiceDialog
        key={`${filters.customerId}-${String(newInvoiceOpen)}`}
        open={newInvoiceOpen}
        onOpenChange={setNewInvoiceOpen}
        customerOptions={summary.data?.data?.customers ?? []}
        defaultCustomerId={filters.customerId}
      />
    )}
    {tab === 'refunds' && (
      <NewDebitCustomerDialog
        open={newDebitOpen}
        onOpenChange={setNewDebitOpen}
        defaultCustomerId={filters.customerId}
        onSaved={refreshAll}
      />
    )}
    <CancelSaleDialog sale={cancellingSale} onClose={() => setCancellingSale(null)} onSaved={refreshAll} />
    <RefundDepositDialog deposit={refundingDeposit} onClose={() => setRefundingDeposit(null)} onSaved={refreshAll} />
    {tab === 'payments' && (
      <NewDebitCustomerDialog
        key={`payment-refund-${debitCustomerId}-${String(paymentRefundOpen)}`}
        open={paymentRefundOpen}
        onOpenChange={setPaymentRefundOpen}
        defaultCustomerId={debitCustomerId}
        defaultType="refund_to_customer"
        onSaved={refreshAll}
      />
    )}
    </>
  )
}
