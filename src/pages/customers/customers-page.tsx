import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Banknote,
  BookOpen,
  CalendarClock,
  FileSpreadsheet,
  RotateCcw,
  Cpu,
  Download,
  FileText,
  ImageIcon,
  Layers,
  Link2,
  MoreHorizontal,
  Pencil,
  Plus,
  ReceiptText,
  RefreshCw,
  ScanLine,
  Search,
  UserRound,
  Users,
  Wallet,
} from 'lucide-react'
import {
  customersApi,
  CUSTOMER_TIERS,
  TIER_DEFAULT_CREDIT_LIMITS,
  type CustomerCard,
  type CustomerDashboard,
  type CustomerInput,
  type CustomerSummary,
} from '@/lib/api/endpoints/customers'
import { customerSessionApi, type CustomerSession } from '@/lib/api/endpoints/customer-sessions'
import { ChartCard, LineChart } from '@/components/charts/charts'
import { CardActions } from '@/components/common/card-actions'
import { ViewSwitch } from '@/components/common/view-switch'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { PageHeader } from '@/components/common/page-header'
import { CardList, ListCard } from '@/components/common/card-list'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { StatusBadge } from '@/components/common/status-badge'
import { ErrorState } from '@/components/common/error-state'
import { EmptyState } from '@/components/common/empty-state'
import { LoadingState } from '@/components/common/loading-state'
import { ScannerDialog } from '@/features/pos/scanner-dialog'
import { CustomerRecordsTab, type CustomerRecordsTabKey } from '@/features/customers/customer-records-tab'
import { CustomersTable, CustomerSessionsTable } from '@/features/customers/customers-tables'
import { CustomerStatCards } from '@/features/customers/customer-stat-cards'
import { NewDepositDialog } from '@/features/customers/new-deposit-dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { usePermissions } from '@/lib/use-permissions'
import { downloadAccountingImage, downloadAccountingPdf } from '@/features/accounting/accounting-document'
import { toast } from '@/components/ui/sonner'
import { ApiError } from '@/lib/api/errors'
import { cn, formatCurrency, formatDate, formatNumber, formatRelative, initials } from '@/lib/utils'

const ALL = 'all'
const CREDIT_DUE = 'credit_due'
const CREDIT_DUE_THRESHOLD = 500_000

interface FilterOption {
  key: string
  label: string
  count: number
  tone?: 'warning'
}

function buildFilters(summary: CustomerSummary | undefined): FilterOption[] {
  if (!summary) return []
  return [
    { key: ALL, label: 'All Customers', count: summary.filters.all },
    {
      key: CREDIT_DUE,
      label: `Credit Due > ${formatCurrencyCompact(CREDIT_DUE_THRESHOLD)}`,
      count: summary.filters.credit_due,
      tone: 'warning',
    },
  ]
}

function buildPerformanceExportLines(dashboard?: CustomerDashboard): string[] {
  if (! dashboard) return ['CUSTOMER PERFORMANCE ANALYSIS', 'No data available.']
  return [
    'CUSTOMER PERFORMANCE ANALYSIS',
    `Period: ${formatDate(dashboard.filters.from)} - ${formatDate(dashboard.filters.to)}`,
    '',
    `Total Revenue: ${formatCurrency(dashboard.performance.total_sales)}`,
    `Total Collections: ${formatCurrency(dashboard.performance.total_collections)}`,
    `Transactions: ${formatNumber(dashboard.performance.total_transactions)}`,
    `Active Customers (30d): ${formatNumber(dashboard.stats.total_active_customers)}`,
    '',
    'BY CUSTOMER',
    ...dashboard.performance.by_customer.map((row) =>
      `${row.customer_name}: sales ${formatCurrency(row.sales_value)} | orders ${row.sales_count} | avg ${formatCurrency(row.average_order_value)} | payments ${formatCurrency(row.payments_value)} | outstanding ${formatCurrency(row.outstanding_balance)} | utilisation ${row.utilisation_pct}%`),
  ]
}

function formatCurrencyCompact(value: number): string {
  if (value >= 1_000_000) return `₦${value / 1_000_000}m`
  if (value >= 1_000) return `₦${value / 1_000}k`
  return `₦${value}`
}

function matchesFilter(card: CustomerCard, filter: string): boolean {
  if (filter === CREDIT_DUE) return card.outstanding_balance > CREDIT_DUE_THRESHOLD
  return true
}

export function CustomersPage() {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const { can } = usePermissions()
  const canCreate = can('customers.create')
  const canEdit = can('customers.edit')
  const canCredit = can('customers.credit')
  const canOpenSession = can('customer_session.open')

  const today = new Date()
  const localDate = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  const [from, setFrom] = useState(localDate(new Date(today.getFullYear(), today.getMonth() - 5, 1)))
  const [to, setTo] = useState(localDate(today))
  const [branchId] = useState('all')
  const [listTab, setListTab] = useState('customers')
  const [customerFilter, setCustomerFilter] = useState('all')
  const [viewMode, setViewMode] = useState<'cards' | 'table'>('cards')
  const [exportLines, setExportLines] = useState<string[]>([])
  const [exportName, setExportName] = useState('customers')
  const [depositDialogOpen, setDepositDialogOpen] = useState(false)

  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState(ALL)
  const [scannerOpen, setScannerOpen] = useState(false)
  const [editorOpen, setEditorOpen] = useState(false)
  const [editing, setEditing] = useState<CustomerCard | null>(null)
  const [paying, setPaying] = useState<CustomerCard | null>(null)
  const [viewing, setViewing] = useState<CustomerCard | null>(null)

  const summaryQuery = useQuery({
    queryKey: ['customers', 'summary'],
    queryFn: () => customersApi.summary(),
    refetchInterval: 30_000,
  })

  const dashboardQuery = useQuery({
    queryKey: ['customers', 'dashboard', from, to, branchId, customerFilter],
    queryFn: () => customersApi.dashboard({
      from,
      to,
      branch_id: branchId === 'all' ? undefined : Number(branchId),
      customer_id: customerFilter === 'all' ? undefined : Number(customerFilter),
    }),
    placeholderData: (prev) => prev,
  })

  const sessionsQuery = useQuery({
    queryKey: ['customers', 'dashboard-sessions'],
    queryFn: () => customerSessionApi.list({ per_page: 50 }),
    placeholderData: (prev) => prev,
  })

  const summary = summaryQuery.data?.data
  const cards = summary?.customers ?? []

  const term = search.trim().toLowerCase()
  const visible = cards.filter((card) => {
    if (card.is_walkin) return false
    if (!matchesFilter(card, filter)) return false
    if (!term) return true
    return [card.name, card.account_code, card.tier, card.phone ?? '', card.email ?? '', card.address ?? '']
      .some((value) => value.toLowerCase().includes(term))
  })

  const filters = buildFilters(summary)

  const reload = () => {
    for (const key of ['customers', 'customer-records', 'customer-deposits', 'customer-invoices', 'customer-invoice', 'invoice', 'customer-session', 'customer-sessions', 'customer-ledger', 'sales', 'finance']) {
      void queryClient.invalidateQueries({ queryKey: [key] })
    }
  }

  const openCreate = () => {
    setEditing(null)
    setEditorOpen(true)
  }

  const openEdit = (card: CustomerCard) => {
    setEditing(card)
    setEditorOpen(true)
  }

  return (
    <div className="animate-fade-in space-y-3 pb-24">
      <TelemetryBar
        profiles={summary?.profiles.total}
        outstanding={summary?.ar.total}
        syncing={summaryQuery.isFetching}
        onSync={() => void summaryQuery.refetch()}
      />

      <PageHeader
        eyebrow="Customer CRM & Accounts"
        title="Customers Dashboard"
        description="Profiles, receivables, sessions, sales performance and ledger in one governed hub."
      >
        {can('customer_deposit.create') && (
          <Button variant="outline" size="sm" onClick={() => setDepositDialogOpen(true)}>
            <Wallet className="h-4 w-4" /> New Deposit
          </Button>
        )}
        {canOpenSession && (
          <Button variant="outline" size="sm" onClick={() => navigate('/customers/sessions?new=1')}>
            <CalendarClock className="h-4 w-4" /> New session
          </Button>
        )}
        {canCreate && (
          <Button size="sm" onClick={openCreate}>
            <Plus className="h-4 w-4" /> New customer
          </Button>
        )}
        <CardActions
          actions={[
            { label: 'Print', icon: <FileText className="h-3.5 w-3.5" />, onClick: () => window.print() },
            {
              label: 'PDF', icon: <Download className="h-3.5 w-3.5" />,
              onClick: () => downloadAccountingPdf(
                exportLines.length > 0 ? exportLines : buildPerformanceExportLines(dashboardQuery.data?.data),
                exportLines.length > 0 ? exportName : 'customer-performance',
              ),
            },
            {
              label: 'Image', icon: <ImageIcon className="h-3.5 w-3.5" />,
              onClick: () => void downloadAccountingImage(
                exportLines.length > 0 ? exportLines : buildPerformanceExportLines(dashboardQuery.data?.data),
                exportLines.length > 0 ? exportName : 'customer-performance',
              ),
            },
          ]}
        />
      </PageHeader>

      <DashboardStats
        stats={dashboardQuery.data?.data.stats}
        loading={dashboardQuery.isLoading}
        errored={dashboardQuery.isError}
      />

      <CustomerAnalytics
        dashboard={dashboardQuery.data?.data}
        from={from}
        to={to}
        customerId={customerFilter}
        customerOptions={cards}
        onFromChange={setFrom}
        onToChange={setTo}
        onCustomerChange={setCustomerFilter}
        loading={dashboardQuery.isLoading}
        errored={dashboardQuery.isError}
        onRetry={() => void dashboardQuery.refetch()}
        onCustomer={(id) => navigate(`/customers/ledger?customer_id=${id}`)}
      />

      <Tabs value={listTab} onValueChange={setListTab} activationMode="manual">
        <div className="visible-x-scrollbar overflow-x-auto rounded-xl border border-border bg-surface-elevated px-2 pt-2">
          <TabsList className="w-max min-w-full justify-start">
            <TabsTrigger value="customers">
              <Users className="mr-1.5 h-3.5 w-3.5" /> Customers
              <span className="ml-1.5 rounded-full bg-surface-sunken px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                {formatNumber(visible.length)}
              </span>
            </TabsTrigger>
            <TabsTrigger value="sessions">
              <CalendarClock className="mr-1.5 h-3.5 w-3.5" /> Sessions
              <span className="ml-1.5 rounded-full bg-surface-sunken px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                {formatNumber(sessionsQuery.data?.data.length ?? 0)}
              </span>
            </TabsTrigger>
            <TabsTrigger value="sales"><ReceiptText className="mr-1.5 h-3.5 w-3.5" /> Sales</TabsTrigger>
            <TabsTrigger value="payments"><Banknote className="mr-1.5 h-3.5 w-3.5" /> Deposits/Payments</TabsTrigger>
            <TabsTrigger value="refunds"><RotateCcw className="mr-1.5 h-3.5 w-3.5" /> Debit Customer</TabsTrigger>
            <TabsTrigger value="ledger"><BookOpen className="mr-1.5 h-3.5 w-3.5" /> Ledger</TabsTrigger>
            <TabsTrigger value="invoices"><FileSpreadsheet className="mr-1.5 h-3.5 w-3.5" /> Invoice</TabsTrigger>
          </TabsList>
        </div>

        <TabsContent value="customers" className="mt-3 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <div className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-primary/12 text-primary ring-1 ring-primary/20">
                <Users className="h-5 w-5" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-base font-semibold tracking-tight text-foreground">Registered Customers</h2>
                  <span className="rounded-full bg-primary/10 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-primary">
                    {formatNumber(visible.length)}
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-muted-foreground">Accounts, credit terms and lifetime value</p>
              </div>
            </div>
          </div>

          <CustomerStatCards
            stats={[
              { label: 'Total Customer', value: formatNumber(visible.length), icon: Users, tone: 'text-primary' },
              {
                label: 'Total Receivable',
                value: formatCurrency(visible.reduce((s, c) => s + Math.max(0, c.outstanding_balance), 0), summary?.currency ?? 'NGN'),
                icon: Wallet, tone: 'text-warning',
              },
              {
                label: 'Total Deposits',
                value: formatCurrency(visible.reduce((s, c) => s + (c.deposit_balance ?? Math.max(0, -c.outstanding_balance)), 0), summary?.currency ?? 'NGN'),
                icon: Banknote, tone: 'text-success',
              },
              {
                label: 'Total Sales',
                value: formatCurrency(visible.reduce((s, c) => s + c.lifetime_spend, 0), summary?.currency ?? 'NGN'),
                icon: ReceiptText, tone: 'text-info',
              },
            ]}
          />

          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search name, account, phone or tier…"
                className="h-11 rounded-xl pl-10 pr-10"
              />
            </div>
            <Button
              variant="secondary"
              size="icon"
              aria-label="Scan customer QR to open profile"
              onClick={() => setScannerOpen(true)}
            >
              <ScanLine className="h-4 w-4" />
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                const currency = summary?.currency ?? 'NGN'
                const lines = [
                  'Customer,Account,Tier,Phone,Email,Lifetime spend,Outstanding,Utilisation',
                  ...visible.map((c) => [
                    c.name, c.account_code, c.tier,
                    c.phone ?? '', c.email ?? '',
                    formatCurrency(c.lifetime_spend, currency),
                    formatCurrency(c.outstanding_balance, currency),
                    `${c.utilisation_pct}%`,
                  ].join(',')),
                ]
                setExportLines(lines)
                setExportName('customers')
                toast.success('Export ready')
              }}
            >
              <Download className="h-3.5 w-3.5" /> Export
            </Button>
            <div className="ml-auto">
              <ViewSwitch value={viewMode} onChange={setViewMode} />
            </div>
          </div>

          <FilterPills options={filters} active={filter} onSelect={setFilter} />

          <div className="flex items-center justify-between px-0.5">
            <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              Customer Accounts
            </span>
            <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
              {formatNumber(visible.length)} of {formatNumber(summary?.profiles.total ?? 0)} profiles
            </span>
          </div>

          {summaryQuery.isLoading && <RosterSkeleton />}

          {!summaryQuery.isLoading && summaryQuery.isError && (
            <ErrorState error={summaryQuery.error} onRetry={() => void summaryQuery.refetch()} />
          )}

          {!summaryQuery.isLoading && !summaryQuery.isError && visible.length === 0 && viewMode === 'cards' && (
            <EmptyState
              title="No customers found"
              description={
                search || filter !== ALL
                  ? 'Try a different search or filter.'
                  : 'Add your first customer account to start tracking credit and lifetime value.'
              }
              icon={<Users className="h-6 w-6" />}
              action={
                canCreate ? (
                  <Button variant="outline" size="sm" onClick={openCreate}>
                    New customer
                  </Button>
                ) : undefined
              }
            />
          )}

          {!summaryQuery.isLoading && !summaryQuery.isError && (
            viewMode === 'cards' ? (
              visible.length > 0 && (
              <div className="space-y-2.5">
                {visible.map((card) => (
                  <CustomerAccountCard
                    key={card.id}
                    card={card}
                    canEdit={canEdit}
                    canCredit={canCredit}
                    onProfile={() => setViewing(card)}
                    onSessions={() => navigate(`/customers/sessions?customer_id=${card.id}`)}
                    onSales={() => navigate(`/customers/ledger?customer_id=${card.id}&type=charge`)}
                    onInvoices={() => navigate(`/customers/invoices?customer_id=${card.id}`)}
                    onLedger={() => navigate(`/customers/ledger?customer_id=${card.id}`)}
                    onSessionLedger={() => navigate(`/customers/ledger?customer_id=${card.id}&group=session`)}
                    onStatement={() => setViewing(card)}
                    onPayment={() => setPaying(card)}
                    onEdit={() => openEdit(card)}
                  />
                ))}
              </div>
              )
            ) : (
              <CustomersTable
                rows={visible}
                currency={summary?.currency ?? 'NGN'}
                onProfile={(card) => setViewing(card)}
                onSessions={(card) => navigate(`/customers/sessions?customer_id=${card.id}`)}
                onSales={(card) => navigate(`/customers/ledger?customer_id=${card.id}&type=charge`)}
                onInvoices={(card) => navigate(`/customers/invoices?customer_id=${card.id}`)}
                onLedger={(card) => navigate(`/customers/ledger?customer_id=${card.id}`)}
                onPayment={(card) => setPaying(card)}
                onEdit={openEdit}
                canCredit={canCredit}
                canEdit={canEdit}
              />
            )
          )}
        </TabsContent>

        <TabsContent value="sessions" className="mt-3">
          <CustomerSessionsTab
            sessions={sessionsQuery.data?.data ?? []}
            viewMode={viewMode}
            loading={sessionsQuery.isLoading}
            errored={sessionsQuery.isError}
            onRetry={() => void sessionsQuery.refetch()}
            onOpen={(id) => navigate(`/customers/sessions/${id}`)}
            onLedger={(customerId) => navigate(`/customers/ledger?customer_id=${customerId}&group=session`)}
            onCustomerSessions={(customerId) => navigate(`/customers/sessions?customer_id=${customerId}`)}
            onViewModeChange={setViewMode}
            onExport={(lines, name) => { setExportLines(lines); setExportName(name); toast.success('Export ready') }}
          />
        </TabsContent>

        {(['sales', 'payments', 'refunds', 'ledger', 'invoices'] as CustomerRecordsTabKey[]).map((key) => (
          <TabsContent key={key} value={key} className="mt-3">
            <CustomerRecordsTab
              tab={key}
              filters={{ customerId: customerFilter, branchId, from, to, viewMode }}
              onViewModeChange={setViewMode}
              onExportLines={(lines, name) => { setExportLines(lines); setExportName(name); toast.success('Export ready') }}
            />
          </TabsContent>
        ))}
      </Tabs>

      {editorOpen && (
        <CustomerEditor
          customer={editing}
          onClose={() => setEditorOpen(false)}
          onSaved={reload}
        />
      )}

      <NewDepositDialog open={depositDialogOpen} onOpenChange={setDepositDialogOpen} onSaved={reload} />

      {viewing && <StatementDialog card={viewing} onClose={() => setViewing(null)} />}

      {paying && <PaymentDialog card={paying} onClose={() => setPaying(null)} onSaved={reload} />}

      <ScannerDialog
        open={scannerOpen}
        onOpenChange={setScannerOpen}
        onBarcode={(value) => {
          setScannerOpen(false)
          setSearch(value)
          toast.info(`Searching "${value}"`)
        }}
      />
    </div>
  )
}

function TelemetryBar({
  profiles,
  outstanding,
  syncing,
  onSync,
}: {
  profiles?: number
  outstanding?: number
  syncing: boolean
  onSync: () => void
}) {
  return (
    <div className="space-y-2 rounded-xl border border-border bg-surface-sunken p-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="relative flex h-2 w-2 shrink-0">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-success opacity-75" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-success" />
          </span>
          <span className="truncate font-mono text-[10px] font-semibold uppercase tracking-wider text-secondary">
            Customer CRM &amp; Accounts
          </span>
          <span className="hidden text-muted-foreground sm:inline">•</span>
          <span className="hidden truncate font-mono text-[10px] uppercase tracking-wider text-muted-foreground sm:inline">
            Omnichannel • AR Ledger
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span className="hidden items-center gap-1 rounded bg-surface-elevated px-2 py-0.5 text-muted-foreground sm:flex">
            <Cpu className="h-3 w-3 text-primary" />
            <span className="font-mono text-[10px]">ERP LINKED</span>
          </span>
          <Button variant="ghost" size="icon-sm" aria-label="Refresh" onClick={onSync} disabled={syncing}>
            <RefreshCw className={cn('h-4 w-4', syncing && 'animate-spin')} />
          </Button>
        </div>
      </div>
      <div className="flex items-center justify-between gap-2 rounded-lg bg-surface-container-low px-2.5 py-1.5">
        <div className="flex min-w-0 items-center gap-2">
          <Link2 className="h-4 w-4 shrink-0 text-primary" />
          <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Ledger:</span>
          <span className="truncate font-mono text-[10px] font-semibold uppercase tracking-wider text-primary">
            {formatNumber(profiles ?? 0)} profiles • {formatCurrency(outstanding ?? 0)} AR outstanding
          </span>
        </div>
      </div>
    </div>
  )
}

function FilterPills({
  options,
  active,
  onSelect,
}: {
  options: FilterOption[]
  active: string
  onSelect: (key: string) => void
}) {
  return (
    <div className="visible-x-scrollbar -mx-1 flex gap-2 overflow-x-scroll px-1">
      {options.map((option) => {
        const selected = active === option.key
        return (
          <button
            key={option.key}
            type="button"
            onClick={() => onSelect(option.key)}
            className={cn(
              'flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 font-mono text-[11px] font-semibold uppercase tracking-wide transition-colors',
              selected
                ? 'border-primary bg-primary/10 text-primary'
                : 'border-border bg-surface-elevated text-muted-foreground hover:text-foreground',
            )}
          >
            {option.tone === 'warning' && <span className="h-1.5 w-1.5 rounded-full bg-warning" />}
            {option.label}
            <span
              className={cn(
                'rounded-full px-1.5 text-[10px]',
                selected ? 'bg-primary/15' : 'bg-surface-sunken',
              )}
            >
              {option.count}
            </span>
          </button>
        )
      })}
    </div>
  )
}

function CustomerAccountCard({
  card,
  canEdit,
  canCredit,
  onProfile,
  onSessions,
  onSales,
  onInvoices,
  onLedger,
  onSessionLedger,
  onStatement,
  onPayment,
  onEdit,
}: {
  card: CustomerCard
  canEdit: boolean
  canCredit: boolean
  onProfile: () => void
  onSessions: () => void
  onSales: () => void
  onInvoices: () => void
  onLedger: () => void
  onSessionLedger: () => void
  onStatement: () => void
  onPayment: () => void
  onEdit: () => void
}) {
  const stripe = card.over_limit
    ? 'bg-destructive'
    : 'bg-muted-foreground'

  const tierVariant = card.over_limit
    ? 'destructive'
    : card.tier === 'Platinum B2B'
      ? 'info'
      : 'muted'

  const barTone = card.over_limit
    ? 'bg-destructive'
    : card.utilisation_pct >= 80
      ? 'bg-warning'
      : 'bg-primary'

  return (
    <div className="relative rounded-2xl border border-border bg-surface-elevated">
      <span className={cn('absolute inset-x-0 top-0 h-1 rounded-t-2xl', stripe)} aria-hidden />

      <div className="p-3.5 pt-4">
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 items-start gap-3">
            <Avatar className="h-10 w-10 shrink-0">
              <AvatarFallback>{initials(card.name)}</AvatarFallback>
            </Avatar>
            <div className="min-w-0">
              <h2 className="truncate font-semibold tracking-tight text-foreground">{card.name}</h2>
              <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                <span className="rounded bg-surface-container px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-primary">
                  {card.account_code}
                </span>
                <Badge variant={tierVariant} className="px-1.5 py-0 text-[10px]">
                  {card.tier}
                </Badge>
              </div>
            </div>
          </div>
          {(canEdit || canCredit) && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon-sm" aria-label="Customer actions">
                  <MoreHorizontal className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={onStatement}>
                  <FileText className="h-4 w-4" />
                  Statement
                </DropdownMenuItem>
                {canCredit && (
                  <DropdownMenuItem onClick={onPayment}>
                    <Banknote className="h-4 w-4" />
                    Record payment
                  </DropdownMenuItem>
                )}
                {canEdit && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onClick={onEdit}>
                      <Pencil className="h-4 w-4" />
                      Edit customer
                    </DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>

        <div className="mt-2 flex flex-wrap items-center gap-2 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
          <span className="truncate">{card.phone ?? card.email ?? 'No contact on file'}</span>
          {card.over_limit && (
            <span className="flex items-center gap-1 rounded bg-destructive/10 px-1.5 py-0.5 text-[9px] text-destructive">
              <AlertTriangle className="h-2.5 w-2.5" />
              Over limit
            </span>
          )}
        </div>

        <div className="mt-3 rounded-lg bg-surface-sunken p-2.5">
          {card.credit_limit != null ? (
            <>
              <div className="flex items-center justify-between font-mono text-[10px] uppercase tracking-wider">
                <span className="text-muted-foreground">
                  Terms · {formatCurrency(card.credit_limit)} limit
                </span>
                <span className={cn('font-semibold', card.over_limit ? 'text-destructive' : 'text-foreground')}>
                  {card.utilisation_pct}% used
                </span>
              </div>
              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-surface-container">
                <div
                  className={cn('h-full rounded-full', barTone)}
                  style={{ width: `${Math.min(card.utilisation_pct, 100)}%` }}
                />
              </div>
              <div className="mt-1.5 flex items-center justify-between font-mono text-[10px] text-muted-foreground">
                <span>
                  Owes <span className="font-semibold text-foreground">{formatCurrency(card.outstanding_balance)}</span>
                </span>
                <span>Available {formatCurrency(Math.max(card.credit_remaining ?? 0, 0))}</span>
              </div>
            </>
          ) : (
            <div className="flex items-center justify-between font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
              <span>No credit facility · cash &amp; card only</span>
              <span>
                Spent <span className="font-semibold text-foreground">{formatCurrency(card.outstanding_balance)}</span>
              </span>
            </div>
          )}
        </div>

        <div className="mt-3 grid grid-cols-3 gap-2">
          <div className="min-w-0">
            <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Lifetime</p>
            <p className="truncate font-mono text-xs font-semibold text-foreground">
              {formatCurrency(card.lifetime_spend)}
            </p>
            <p className="font-mono text-[10px] text-muted-foreground">{formatNumber(card.orders_total)} orders</p>
          </div>
          <div className="min-w-0 border-l border-border/60 pl-2">
            <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">30D Volume</p>
            <p className="truncate font-mono text-xs font-semibold text-foreground">
              {formatCurrency(card.spend_30d)}
            </p>
            <p className="font-mono text-[10px] text-muted-foreground">{formatNumber(card.orders_30d)} orders</p>
          </div>
          <div className="min-w-0 border-l border-border/60 pl-2">
            <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Region</p>
            <p className="truncate font-mono text-xs font-semibold text-foreground">
              {card.address ? card.address.split(',')[0] : '—'}
            </p>
            <p className="font-mono text-[10px] text-muted-foreground">
              {card.last_purchase_at ? `Last ${formatRelative(card.last_purchase_at)}` : 'No purchases'}
            </p>
          </div>
        </div>

        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-3">
          <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
            Member since {card.created_at ? formatDate(card.created_at, { year: 'numeric', month: 'short' }) : '—'}
          </span>
          <CardActions
            actions={[
              { label: 'Profile', icon: <UserRound className="h-3.5 w-3.5" />, onClick: onProfile },
              { label: 'Sessions', icon: <CalendarClock className="h-3.5 w-3.5" />, onClick: onSessions },
              { label: 'Sales', icon: <ReceiptText className="h-3.5 w-3.5" />, onClick: onSales },
              { label: 'Invoices', icon: <FileText className="h-3.5 w-3.5" />, onClick: onInvoices },
              { label: 'Ledger', icon: <BookOpen className="h-3.5 w-3.5" />, onClick: onLedger },
              { label: 'Session ledger', icon: <Layers className="h-3.5 w-3.5" />, onClick: onSessionLedger },
              ...(canCredit ? [{ label: 'Payment', icon: <Banknote className="h-3.5 w-3.5" />, onClick: onPayment }] : []),
              ...(canEdit ? [{ label: 'Edit', icon: <Pencil className="h-3.5 w-3.5" />, onClick: onEdit }] : []),
            ]}
          />
        </div>
      </div>
    </div>
  )
}

function RosterSkeleton() {
  return (
    <div className="space-y-2.5">
      {[0, 1, 2].map((row) => (
        <div key={row} className="rounded-2xl border border-border bg-surface-elevated p-3.5">
          <div className="flex items-center gap-3">
            <Skeleton className="h-10 w-10 rounded-full" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-3.5 w-40" />
              <Skeleton className="h-3 w-24" />
            </div>
          </div>
          <Skeleton className="mt-3 h-14 w-full" />
          <Skeleton className="mt-3 h-12 w-full" />
        </div>
      ))}
    </div>
  )
}

const STANDARD_TIER = 'Standard'

type CustomerFormState = {
  name: string
  email: string
  phone: string
  address: string
  sex: string
  company: string
  credit_limit: string
  tier: string
}

const EMPTY_FORM: CustomerFormState = {
  name: '',
  email: '',
  phone: '',
  address: '',
  sex: '',
  company: '',
  credit_limit: String(TIER_DEFAULT_CREDIT_LIMITS[STANDARD_TIER]),
  tier: STANDARD_TIER,
}

function toInput(form: CustomerFormState): CustomerInput {
  return {
    name: form.name.trim(),
    email: form.email.trim() || undefined,
    phone: form.phone.trim() || undefined,
    address: form.address.trim() || undefined,
    sex: form.sex.trim() || undefined,
    company: form.company.trim() || undefined,
    credit_limit: form.credit_limit ? Number(form.credit_limit) : null,
    tier: form.tier,
  }
}

function CustomerEditor({
  customer,
  onClose,
  onSaved,
}: {
  customer: CustomerCard | null
  onClose: () => void
  onSaved: () => void
}) {
  const [form, setForm] = useState<CustomerFormState>(() =>
    customer
      ? {
          name: customer.name,
          email: customer.email ?? '',
          phone: customer.phone ?? '',
          address: customer.address ?? '',
          sex: customer.sex ?? '',
          company: customer.company ?? '',
          credit_limit: customer.credit_limit != null ? String(customer.credit_limit) : '',
          tier: customer.tier || STANDARD_TIER,
        }
      : EMPTY_FORM,
  )

  const set = (patch: Partial<CustomerFormState>) => setForm((prev) => ({ ...prev, ...patch }))

  const save = useMutation({
    mutationFn: (input: CustomerInput) =>
      customer ? customersApi.update(customer.id, input) : customersApi.create(input),
    onSuccess: () => {
      toast.success(customer ? 'Customer updated' : 'Customer created')
      onClose()
      onSaved()
    },
    onError: (err) => {
      toast.error('Could not save customer', {
        description: err instanceof ApiError ? err.message : undefined,
      })
    },
  })

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{customer ? 'Edit customer' : 'New customer'}</DialogTitle>
          <DialogDescription>
            Customer data is stored server-side. Credit limits are enforced by the backend.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-4">
          <div className="grid gap-2">
            <Label htmlFor="customer-name">Name</Label>
            <Input
              id="customer-name"
              value={form.name}
              onChange={(e) => set({ name: e.target.value })}
              placeholder="e.g. Amaka Foods Ltd"
              autoFocus
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="customer-phone">Phone</Label>
            <Input
              id="customer-phone"
              value={form.phone}
              onChange={(e) => set({ phone: e.target.value })}
              placeholder="+234 800 000 0000"
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="customer-email">Email</Label>
            <Input
              id="customer-email"
              type="email"
              value={form.email}
              onChange={(e) => set({ email: e.target.value })}
              placeholder="billing@example.com"
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="customer-address">Address</Label>
            <Input
              id="customer-address"
              value={form.address}
              onChange={(e) => set({ address: e.target.value })}
              placeholder="Street, city, state"
            />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="grid gap-2">
              <Label htmlFor="customer-sex">Sex</Label>
              <Input
                id="customer-sex"
                value={form.sex}
                onChange={(e) => set({ sex: e.target.value })}
                placeholder="e.g. Female"
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="customer-company">Company</Label>
              <Input
                id="customer-company"
                value={form.company}
                onChange={(e) => set({ company: e.target.value })}
                placeholder="e.g. Amaka Foods Ltd"
              />
            </div>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="customer-limit">Credit limit (₦)</Label>
            <Input
              id="customer-limit"
              type="number"
              min={0}
              value={form.credit_limit}
              onChange={(e) => set({ credit_limit: e.target.value })}
              placeholder="0"
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="customer-tier">Tier</Label>
            <Select
              value={form.tier}
              onValueChange={(value) => {
                set({ tier: value, credit_limit: String(TIER_DEFAULT_CREDIT_LIMITS[value] ?? 0) })
              }}
            >
              <SelectTrigger id="customer-tier">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {CUSTOMER_TIERS.map((tier) => (
                  <SelectItem key={tier} value={tier}>
                    {tier}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              Selecting a tier fills the credit limit with that tier's default.
            </p>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button
            size="sm"
            loading={save.isPending}
            disabled={!form.name.trim()}
            onClick={() => save.mutate(toInput(form))}
          >
            {customer ? 'Save changes' : 'Create customer'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function PaymentDialog({
  card,
  onClose,
  onSaved,
}: {
  card: CustomerCard
  onClose: () => void
  onSaved: () => void
}) {
  const [amount, setAmount] = useState('')
  const [method, setMethod] = useState('cash')
  const [reference, setReference] = useState('')

  const pay = useMutation({
    mutationFn: () =>
      customersApi.pay({
        customer_id: card.id,
        amount: Number(amount),
        method,
        reference: reference.trim() || undefined,
      }),
    onSuccess: () => {
      toast.success('Payment recorded')
      onClose()
      onSaved()
    },
    onError: (err) => {
      toast.error('Could not record payment', {
        description: err instanceof ApiError ? err.message : undefined,
      })
    },
  })

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Record payment</DialogTitle>
          <DialogDescription>
            {card.name} owes {formatCurrency(card.outstanding_balance)}.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-4">
          <div className="grid gap-2">
            <Label htmlFor="payment-amount">Amount (₦)</Label>
            <Input
              id="payment-amount"
              type="number"
              min={0}
              step="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0.00"
              autoFocus
            />
          </div>
          <div className="grid gap-2">
            <Label>Method</Label>
            <Select value={method} onValueChange={setMethod}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="cash">Cash</SelectItem>
                <SelectItem value="bank_transfer">Bank transfer</SelectItem>
                <SelectItem value="card">Card</SelectItem>
                <SelectItem value="online">Online</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="payment-reference">Reference (optional)</Label>
            <Input
              id="payment-reference"
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              placeholder="Transfer reference / receipt no."
            />
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button
            size="sm"
            loading={pay.isPending}
            disabled={!amount || Number(amount) <= 0}
            onClick={() => pay.mutate()}
          >
            <Banknote className="h-4 w-4" />
            Record payment
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function StatementDialog({ card, onClose }: { card: CustomerCard; onClose: () => void }) {
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['customers', card.id, 'statement'],
    queryFn: () => customersApi.statement(card.id),
  })

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Statement — {card.name}</DialogTitle>
          <DialogDescription>Ledger entries as calculated by the backend.</DialogDescription>
        </DialogHeader>

        {isLoading && (
          <LoadingState variant="table" rows={5} />
        )}
        {isError && <ErrorState error={error} onRetry={() => refetch()} />}

        {data && (
          <>
            <div className="grid grid-cols-3 gap-3">
              <div className="rounded-xl border border-border/70 p-3">
                <p className="text-[11px] text-muted-foreground">Opening balance</p>
                <p className="text-sm font-semibold tabular-nums text-foreground">
                  {formatCurrency(data.data.opening_balance)}
                </p>
              </div>
              <div className="rounded-xl border border-border/70 p-3">
                <p className="text-[11px] text-muted-foreground">Charges</p>
                <p className="text-sm font-semibold tabular-nums text-foreground">
                  {formatCurrency(data.data.charges)}
                </p>
              </div>
              <div className="rounded-xl border border-border/70 p-3">
                <p className="text-[11px] text-muted-foreground">Payments</p>
                <p className="text-sm font-semibold tabular-nums text-foreground">
                  {formatCurrency(data.data.payments)}
                </p>
              </div>
              <div className="col-span-3 rounded-xl border border-border/70 p-3">
                <p className="text-[11px] text-muted-foreground">{data.data.closing_balance > 0 ? 'Closing deposit' : data.data.closing_balance < 0 ? 'Closing receivable' : 'Closing balance'}</p>
                <p className={cn('text-lg font-bold tabular-nums', data.data.closing_balance < 0 ? 'text-warning' : 'text-success')}>
                  {formatCurrency(Math.abs(data.data.closing_balance))}
                </p>
              </div>
            </div>

            {data.data.entries.length === 0 ? (
              <p className="rounded-xl border border-dashed border-border/70 py-8 text-center text-sm text-muted-foreground">
                No ledger entries in the selected period.
              </p>
            ) : (
              <CardList>
                {data.data.entries.map((entry) => (
                  <ListCard
                    key={entry.id}
                    title={entry.description}
                    subtitle={formatDate(entry.date, { dateStyle: 'medium' })}
                    fields={[
                      {
                        label: 'Debit',
                        value: entry.debit ? formatCurrency(entry.debit) : '—',
                        mono: true,
                        tone: entry.debit ? 'text-destructive' : undefined,
                      },
                      {
                        label: 'Credit',
                        value: entry.credit ? formatCurrency(entry.credit) : '—',
                        mono: true,
                        tone: entry.credit ? 'text-success' : undefined,
                      },
                      {
                        label: entry.balance > 0 ? 'Deposit balance' : entry.balance < 0 ? 'Receivable' : 'Balance',
                        value: formatCurrency(Math.abs(entry.balance)),
                        mono: true,
                        tone: entry.balance < 0 ? 'font-semibold text-warning' : 'font-semibold text-success',
                      },
                    ]}
                  />
                ))}
              </CardList>
            )}
          </>
        )}

        <DialogFooter>
          <Button variant="outline" size="sm" onClick={onClose}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function DashboardStats({
  stats,
  loading,
  errored,
}: {
  stats?: CustomerDashboard['stats']
  loading: boolean
  errored: boolean
}) {
  const dim = loading ? '—' : errored ? 'n/a' : undefined
  const cards = [
    { label: 'Total Customer', value: stats?.total_customers ?? 0, format: formatNumber, icon: Users, tone: 'text-primary' },
    { label: 'Total Open Sessions', value: stats?.total_open_sessions ?? 0, format: formatNumber, icon: CalendarClock, tone: 'text-info' },
    { label: 'Total Active Customer', value: stats?.total_active_customers ?? 0, format: formatNumber, icon: Activity, tone: 'text-success' },
  ]

  return (
    <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-3">
      {cards.map((card) => (
        <div key={card.label} className="rounded-2xl border border-border bg-surface-elevated p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">{card.label}</span>
            <card.icon className={cn('h-4 w-4', card.tone)} />
          </div>
          <p className={cn('mt-2 truncate font-mono text-xl font-bold', card.tone)}>
            {dim ?? card.format(card.value)}
          </p>
          {card.label === 'Total Active Customer' && (
            <p className="mt-1 font-mono text-[9px] text-muted-foreground">Activity in last 30 days</p>
          )}
        </div>
      ))}
    </div>
  )
}

function CustomerAnalytics({
  dashboard,
  from,
  to,
  customerId,
  customerOptions,
  onFromChange,
  onToChange,
  onCustomerChange,
  loading,
  errored,
  onRetry,
  onCustomer,
}: {
  dashboard?: CustomerDashboard
  from: string
  to: string
  customerId: string
  customerOptions: CustomerCard[]
  onFromChange: (value: string) => void
  onToChange: (value: string) => void
  onCustomerChange: (value: string) => void
  loading: boolean
  errored: boolean
  onRetry: () => void
  onCustomer: (id: number) => void
}) {
  const [perfView, setPerfView] = useState<'cards' | 'table'>('cards')
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-2.5 rounded-2xl border border-border bg-surface-elevated p-3">
        <div className="grid gap-1">
          <Label className="text-[9px] uppercase tracking-wider text-muted-foreground">From</Label>
          <Input type="date" value={from} onChange={(e) => onFromChange(e.target.value)} className="h-8 w-36 font-mono text-xs" />
        </div>
        <div className="grid gap-1">
          <Label className="text-[9px] uppercase tracking-wider text-muted-foreground">To</Label>
          <Input type="date" value={to} onChange={(e) => onToChange(e.target.value)} className="h-8 w-36 font-mono text-xs" />
        </div>
        <div className="grid gap-1">
          <Label className="text-[9px] uppercase tracking-wider text-muted-foreground">Customer</Label>
          <Select value={customerId} onValueChange={onCustomerChange}>
            <SelectTrigger className="h-8 w-40 font-mono text-xs"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All customers</SelectItem>
              {customerOptions.map((c) => (
                <SelectItem key={c.id} value={String(c.id)}>{c.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <span className="ml-auto font-mono text-[10px] text-muted-foreground">
          {formatCurrency(dashboard?.performance.total_sales ?? 0)} sales ·{' '}
          {formatNumber(dashboard?.performance.total_transactions ?? 0)} transactions
        </span>
      </div>

      {errored && <ErrorState error={new Error('Could not load customer analytics')} onRetry={onRetry} />}

      {!errored && (
        <ChartCard title="Transaction Trend" subtitle="Monthly sales & payment events">
          <LineChart points={dashboard?.charts.transaction_trend ?? []} height={180} formatValue={formatNumber} />
        </ChartCard>
      )}

      <ChartCard title="Customer Performance Analysis" subtitle="Based on sales and performance by customer">
        <div className="flex items-center justify-end">
          <ViewSwitch value={perfView} onChange={setPerfView} />
        </div>
        {loading && <LoadingState rows={3} />}
        {!loading && perfView === 'cards' && (
          <CardList>
            {(dashboard?.performance.by_customer ?? []).slice(0, 12).map((row) => (
              <ListCard
                key={row.customer_id}
                title={row.customer_name}
                subtitle={`${row.tier ? ` · ${row.tier}` : ''}${row.phone ? ` · ${row.phone}` : ''}`}
                meta={
                  <button
                    type="button"
                    onClick={() => onCustomer(row.customer_id)}
                    className="font-mono text-sm font-bold text-primary hover:underline"
                  >
                    {formatCurrency(row.sales_value)}
                  </button>
                }
                fields={[
                  { label: 'Orders', value: formatNumber(row.sales_count), mono: true },
                  { label: 'Avg order', value: formatCurrency(row.average_order_value), mono: true },
                  { label: 'Payments', value: formatCurrency(row.payments_value), mono: true },
                  { label: 'Outstanding', value: formatCurrency(row.outstanding_balance), mono: true },
                  { label: 'Utilisation', value: `${row.utilisation_pct}%`, mono: true },
                ]}
                actions={
                  <Button variant="ghost" size="sm" onClick={() => onCustomer(row.customer_id)}>
                    Ledger <ArrowUpRight className="h-3.5 w-3.5" />
                  </Button>
                }
              />
            ))}
            {(dashboard?.performance.by_customer ?? []).length === 0 && (
              <p className="py-6 text-center text-xs text-muted-foreground">No customer performance data yet.</p>
            )}
          </CardList>
        )}
        {!loading && perfView === 'table' && (
          <div className="overflow-x-auto rounded-xl border border-border/80 bg-surface-elevated">
            <Table>
              <TableHeader>
                <TableRow className="bg-surface-sunken/70">
                  <TableHead>Customer</TableHead>
                  <TableHead>Tier</TableHead>
                  <TableHead className="text-right">Orders</TableHead>
                  <TableHead className="text-right">Avg order</TableHead>
                  <TableHead className="text-right">Payments</TableHead>
                  <TableHead className="text-right">Outstanding</TableHead>
                  <TableHead className="text-right">Utilisation</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(dashboard?.performance.by_customer ?? []).map((row) => (
                  <TableRow key={row.customer_id}>
                    <TableCell className="font-semibold">{row.customer_name}</TableCell>
                    <TableCell>{row.tier ?? '—'}</TableCell>
                    <TableCell className="text-right">{formatNumber(row.sales_count)}</TableCell>
                    <TableCell className="text-right">{formatCurrency(row.average_order_value)}</TableCell>
                    <TableCell className="text-right">{formatCurrency(row.payments_value)}</TableCell>
                    <TableCell className="text-right">{formatCurrency(row.outstanding_balance)}</TableCell>
                    <TableCell className="text-right">{row.utilisation_pct}%</TableCell>
                  </TableRow>
                ))}
                {(dashboard?.performance.by_customer ?? []).length === 0 && (
                  <TableRow>
                    <TableCell colSpan={7} className="py-6 text-center text-xs text-muted-foreground">No customer performance data yet.</TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        )}
      </ChartCard>
    </div>
  )
}

function CustomerSessionsTab({
  sessions,
  viewMode,
  loading,
  errored,
  onRetry,
  onOpen,
  onLedger,
  onCustomerSessions,
  onViewModeChange,
  onExport,
}: {
  sessions: CustomerSession[]
  viewMode: 'cards' | 'table'
  loading: boolean
  errored: boolean
  onRetry: () => void
  onOpen: (id: number) => void
  onLedger: (customerId: number) => void
  onCustomerSessions: (customerId: number) => void
  onViewModeChange: (mode: 'cards' | 'table') => void
  onExport: (lines: string[], name: string) => void
}) {
  const [term, setTerm] = useState('')
  if (loading) return <LoadingState rows={3} />
  if (errored) return <ErrorState error={new Error('Could not load sessions')} onRetry={onRetry} />

  const normalizedTerm = term.trim().toLowerCase()
  const visibleSessions = sessions.filter((session) => {
    if (!normalizedTerm) return true
    return [session.reference, session.customer_name ?? '', session.status]
      .some((value) => (value ?? '').toLowerCase().includes(normalizedTerm))
  })

  if (viewMode === 'table') {
    return (
      <div className="space-y-3">
        <SessionsHeader sessions={visibleSessions} />
        <div className="flex items-center gap-2">
          <div className="relative min-w-52 flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Search sessions…" className="h-9 pl-9" />
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              const lines = [
                'Reference,Customer,Branch,Opened,Sales,Payments,Tx,Net',
                ...visibleSessions.map((s) => [
                  s.reference, s.customer_name ?? '', s.branch_name ?? '', s.opened_at,
                  formatCurrency(s.total_sales), formatCurrency(s.total_payments), formatNumber(s.total_transactions), formatCurrency(s.net_position),
                ].join(',')),
              ]
              onExport(lines, 'customer-sessions')
            }}
          >
            <Download className="h-3.5 w-3.5" /> Export
          </Button>
          <div className="ml-auto">
            <ViewSwitch value={viewMode} onChange={onViewModeChange} />
          </div>
        </div>
        <CustomerSessionsTable
          rows={visibleSessions}
          onOpen={onOpen}
          onLedger={onLedger}
          onCustomerSessions={onCustomerSessions}
        />
        {visibleSessions.length === 0 && (
          <EmptyState title="No customer sessions" description="Open a session from the Customer Sessions page." icon={<CalendarClock className="h-6 w-6" />} />
        )}
      </div>
    )
  }

  return (
    <div className="space-y-3">
      <SessionsHeader sessions={visibleSessions} />
      <div className="flex items-center gap-2">
        <div className="relative min-w-52 flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Search sessions…" className="h-9 pl-9" />
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            const lines = [
              'Reference,Customer,Branch,Opened,Sales,Payments,Tx,Net',
              ...visibleSessions.map((s) => [
                s.reference, s.customer_name ?? '', s.branch_name ?? '', s.opened_at,
                formatCurrency(s.total_sales), formatCurrency(s.total_payments), formatNumber(s.total_transactions), formatCurrency(s.net_position),
              ].join(',')),
            ]
            onExport(lines, 'customer-sessions')
          }}
        >
          <Download className="h-3.5 w-3.5" /> Export
        </Button>
        <div className="ml-auto">
          <ViewSwitch value={viewMode} onChange={onViewModeChange} />
        </div>
      </div>
      {visibleSessions.length === 0 ? (
        <EmptyState
          title={sessions.length === 0 ? 'No customer sessions' : 'No matching sessions'}
          description={sessions.length === 0 ? 'Open a session from the Customer Sessions page.' : 'Try a different search.'}
          icon={<CalendarClock className="h-6 w-6" />}
        />
      ) : (
        <div className="grid gap-3 lg:grid-cols-2">
          {visibleSessions.map((session) => (
            <div
              key={session.id}
              className="relative overflow-hidden rounded-2xl border border-border/80 bg-surface-elevated p-4 pl-5 shadow-[0_14px_40px_-28px_rgba(0,0,0,0.45)]"
            >
              <span
                className={cn(
                  'absolute inset-y-0 left-0 w-1',
                  session.status === 'open'
                    ? 'bg-gradient-to-b from-success via-primary to-info'
                    : 'bg-gradient-to-b from-primary via-info to-muted-foreground',
                )}
                aria-hidden
              />
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 items-start gap-3">
                  <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-primary/12 font-mono text-xs font-bold text-primary ring-1 ring-primary/20">
                    {initials(session.customer_name ?? 'CS')}
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onOpen(session.id)}
                        className="truncate text-left font-mono text-xs font-bold text-primary hover:underline"
                      >
                        {session.reference}
                      </button>
                      <StatusBadge status={session.status} />
                    </div>
                    <p className="truncate text-xs text-muted-foreground">
                      {session.customer_name ?? 'Customer'} · {session.branch_name ?? 'Branch'}
                    </p>
                    <p className="font-mono text-[10px] text-muted-foreground">
                      {formatDate(session.opened_at)} → {session.closed_at ? formatDate(session.closed_at) : 'Open'}
                    </p>
                  </div>
                </div>
                <div className="shrink-0 text-right">
                  <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Net balance</p>
                  <p className={cn('mt-0.5 font-mono text-sm font-extrabold', -session.net_position < 0 ? 'text-warning' : 'text-success')}>
                    {formatCurrency(-session.net_position)}
                  </p>
                </div>
              </div>
              <div className="mt-3 grid grid-cols-4 divide-x divide-border/60 rounded-xl border border-border/60 bg-surface-sunken/60 px-2 py-2.5">
                {[
                  { label: 'Sales', value: formatCurrency(session.total_sales) },
                  { label: 'Payments', value: formatCurrency(session.total_payments) },
                  { label: 'Tx', value: formatNumber(session.total_transactions) },
                  { label: 'Opened by', value: session.opened_by_name?.split(' ')[0] ?? '—' },
                ].map((metric) => (
                  <div key={metric.label} className="min-w-0 px-2 text-center">
                    <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">{metric.label}</p>
                    <p className="mt-0.5 truncate font-mono text-xs font-bold">{metric.value}</p>
                  </div>
                ))}
              </div>
              <div className="mt-3 flex justify-end border-t border-border/60 pt-3">
                <CardActions
                  actions={[
                    { label: 'Open', icon: <ArrowUpRight className="h-3.5 w-3.5" />, onClick: () => onOpen(session.id) },
                    { label: 'Customer sessions', icon: <CalendarClock className="h-3.5 w-3.5" />, onClick: () => onCustomerSessions(session.customer_id) },
                    { label: 'Ledger', icon: <BookOpen className="h-3.5 w-3.5" />, onClick: () => onLedger(session.customer_id) },
                  ]}
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function SessionsHeader({ sessions }: { sessions: CustomerSession[] }) {
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-primary/12 text-primary ring-1 ring-primary/20">
            <CalendarClock className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-semibold tracking-tight text-foreground">Customer Sessions</h2>
              <span className="rounded-full bg-primary/10 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-primary">
                {formatNumber(sessions.length)}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Date-range groups of customer sales, payments, deposits and refunds
            </p>
          </div>
        </div>
      </div>

      <CustomerStatCards
        stats={[
          { label: 'Total Sessions', value: formatNumber(sessions.length), icon: CalendarClock, tone: 'text-primary' },
          { label: 'Total Opened Sessions', value: formatNumber(sessions.filter((s) => s.status === 'open').length), icon: Activity, tone: 'text-success' },
          {
            label: 'Total Session Amount',
            value: formatCurrency(sessions.reduce((s, row) => s + row.total_sales, 0)),
            icon: Wallet, tone: 'text-info',
          },
          { label: 'Total Closed Sessions', value: formatNumber(sessions.filter((s) => s.status === 'closed').length), icon: BookOpen, tone: 'text-muted-foreground' },
        ]}
      />
    </div>
  )
}
