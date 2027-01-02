import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  BadgeCheck,
  BadgeDollarSign,
  CheckSquare,
  ChevronRight,
  Clock,
  FileText,
  Fingerprint,
  HandCoins,
  Landmark,
  ReceiptText,
  ShieldCheck,
  Square,
  X,
  XCircle,
} from 'lucide-react'
import {
  financeApi,
  type FinanceApprovalSummary,
  type FinanceQueueItem,
} from '@/lib/api/endpoints/finance'
import { hrApi, type StaffSalaryAdjustment } from '@/lib/api/endpoints/hr'
import { usePermissions } from '@/lib/use-permissions'
import { ApiError } from '@/lib/api/errors'
import { toast } from '@/components/ui/sonner'
import { SearchInput } from '@/components/common/search-input'
import { Pagination } from '@/components/common/pagination'
import { CardList, ListCard, LIST_PAGE_SIZE } from '@/components/common/card-list'
import { LoadingState } from '@/components/common/loading-state'
import { ErrorState } from '@/components/common/error-state'
import { EmptyState } from '@/components/common/empty-state'
import { StatusBadge } from '@/components/common/status-badge'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { formatCurrency, formatDateTime, formatNumber, formatRelative, cn } from '@/lib/utils'
import { PosInvoiceApprovals } from '@/features/finance/pos-invoice-approvals'
import { BankPaymentInstructionPanel } from '@/features/staff/bank-payment-instruction'
import { useAppStore } from '@/stores/app'
import { useAuthStore } from '@/stores/auth'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'

type FinanceSection = 'approvals' | 'pos-invoices' | 'staff-adjustments' | 'bank-instruction' | 'product-price-requests' | 'receivables' | 'reconciliation'

const KIND_LABEL: Record<string, string> = {
  credit: 'Credit Limit',
  void: 'Void / Refund',
  refund: 'Void / Refund',
  purchase: 'PO Disbursal',
  po: 'PO Disbursal',
  flagged: 'Flagged',
  sale_verification: 'Sale Verification',
  credit_sale: 'Credit Sale',
  discount_sale: 'Discount Sale',
  price_change: 'Price Change',
  expense: 'Expense',
  sale_session_close: 'Sale Session Close',
  shift_close: 'Shift Close',
  income: 'Income',
  salary_expense: 'Salary Expense',
  sale_income: 'Sale Income',
  pos_invoice_approval: 'POS Invoice',
}

const STATUS_TABS: { value: string; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'pending', label: 'Pending' },
  { value: 'approved', label: 'Approved' },
  { value: 'rejected', label: 'Rejected' },
]

function humanize(value?: string | null): string {
  if (!value) return '—'
  return value
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (char) => char.toUpperCase())
}

function kindLabel(kind?: string | null): string {
  if (!kind) return 'Payment'
  return KIND_LABEL[kind] ?? humanize(kind)
}

function isOverdue(iso?: string | null): boolean {
  if (!iso) return false
  return Date.now() - new Date(iso).getTime() > 24 * 60 * 60 * 1000
}

const EMPTY_SUMMARY: FinanceApprovalSummary = {
  pending_count: 0,
  pending_amount: 0,
  approved_count: 0,
  rejected_count: 0,
  overdue_count: 0,
  oldest_pending_at: null,
  cleared_today_count: 0,
  cleared_today_amount: 0,
  rejected_today_count: 0,
  rejected_today_amount: 0,
}

export function FinancePage() {
  const [section, setSection] = useState<FinanceSection>('approvals')
  const [reconPage, setReconPage] = useState(1)
  const branchName = useAppStore((state) => state.context?.branch?.name)

  const sections: { value: FinanceSection; label: string }[] = [
    { value: 'approvals', label: 'Approvals' },
    { value: 'pos-invoices', label: 'POS Invoice Approvals' },
    { value: 'staff-adjustments', label: 'Staff Bonuses & Deductions' },
    { value: 'bank-instruction', label: 'Bank Payment Instruction' },
    { value: 'product-price-requests', label: 'Product Price Requests' },
    { value: 'receivables', label: 'Receivables & Payables' },
    { value: 'reconciliation', label: 'Reconciliation' },
  ]

  return (
    <div className="animate-fade-in space-y-5">
      <DeskHeader branchName={branchName} />

      <div className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-border bg-surface-elevated p-1">
        {sections.map((item) => (
          <button
            key={item.value}
            type="button"
            onClick={() => setSection(item.value)}
            className={cn(
              'rounded-xl px-3.5 py-1.5 text-xs font-medium transition-colors',
              section === item.value
                ? 'bg-primary/15 text-primary'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {item.label}
          </button>
        ))}
      </div>

      {section === 'approvals' && <ApprovalsDesk />}
      {section === 'pos-invoices' && <PosInvoiceApprovals />}
      {section === 'staff-adjustments' && <StaffAdjustmentsDesk />}
      {section === 'bank-instruction' && <BankPaymentInstructionPanel />}
      {section === 'product-price-requests' && <ProductPriceRequestsDesk />}
      {section === 'receivables' && <ReceivablesPayablesTab />}
      {section === 'reconciliation' && (
        <ReconciliationTab page={reconPage} setPage={setReconPage} />
      )}
    </div>
  )
}

function DeskHeader({ branchName }: { branchName?: string | null }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0">
        <div className="mb-2 inline-flex items-center gap-2 rounded-full border border-success/30 bg-success/10 px-3 py-1 text-[11px] font-medium text-success">
          <span className="relative flex h-2 w-2">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-success opacity-60" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-success" />
          </span>
          Dual-Key Escrow Active
        </div>
        <h1 className="text-xl font-bold tracking-tight text-foreground sm:text-2xl">
          Finance Authorization Desk
        </h1>
        <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
          Ledger &amp; Finance control — two-factor clearance, payment authorization and
          reconciliation of store operations.
        </p>
      </div>

      <div className="rounded-2xl border border-border bg-surface-elevated px-4 py-3 text-right">
        <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
          Settlement Node
        </p>
        <p className="font-mono text-sm font-semibold text-foreground">
          {branchName ?? 'All branches'}
        </p>
        <p className="text-[11px] text-muted-foreground">Ledger &amp; Finance · Terminal 04</p>
      </div>
    </div>
  )
}

function ApprovalsDesk() {
  const queryClient = useQueryClient()
  const { can } = usePermissions()
  const canApprove = can('finance.payment_approve')
  const canReject = can('finance.payment_reject')
  const [status, setStatus] = useState('all')
  const [page, setPage] = useState(1)
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [detail, setDetail] = useState<FinanceQueueItem | null>(null)
  const [viewMode, setViewMode] = useState<'cards' | 'table'>('cards')

  const roles = useAuthStore((s) => s.session?.user.roles ?? [])
  const canChangeMode = can('finance.reconcile') || roles.includes('Business Admin')

  const setMode = useMutation({
    mutationFn: (next: 'full_gate' | 'verification_only') => financeApi.updateMode(next),
    onSuccess: () => {
      toast.success('Finance approval mode updated')
      void queryClient.invalidateQueries({ queryKey: ['finance', 'approvals'] })
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not update mode'),
  })

  const { data, isFetching, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['finance', 'approvals', { page, status }],
    queryFn: () =>
      financeApi.approvalsQueue({
        page,
        per_page: LIST_PAGE_SIZE,
        status: status === 'all' ? undefined : status,
      }),
    placeholderData: (prev) => prev,
  })

  const mode = data?.meta?.mode ?? 'full_gate'
  const rows = useMemo(() => data?.data ?? [], [data])
  const summary = data?.meta?.summary ?? EMPTY_SUMMARY

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase()
    // POS invoices are handled in the dedicated POS Invoice Approvals section
    // where finance confirms the payment method.
    const base = rows.filter((r) => r.subject_type !== 'pos_invoice' && r.kind !== 'pos_invoice_approval')
    if (!term) return base
    return base.filter((row) =>
      [row.sale_reference, row.customer_name, row.sales_rep, row.branch_name, row.payment_method, row.kind, row.status].some(
        (value) => (value ?? '').toLowerCase().includes(term),
      ),
    )
  }, [rows, query])

  const selectedRows = useMemo(() => rows.filter((row) => selected.has(row.id)), [rows, selected])
  const selectedTotal = useMemo(() => selectedRows.reduce((sum, row) => sum + row.amount, 0), [selectedRows])

  const decide = useMutation({
    mutationFn: ({ id, decision, notes }: { id: number; decision: 'approved' | 'rejected'; notes?: string }) =>
      financeApi.approve(id, decision, notes),
  })

  function changeStatus(value: string) {
    setPage(1)
    setStatus(value)
    setSelected(new Set())
  }

  async function decideOne(id: number, decision: 'approved' | 'rejected', notes?: string) {
    try {
      await decide.mutateAsync({ id, decision, notes })
      toast.success(decision === 'approved' ? 'Authorization cleared' : 'Request declined')
      setSelected((prev) => { const next = new Set(prev); next.delete(id); return next })
      void queryClient.invalidateQueries({ queryKey: ['finance'] })
    } catch (err) {
      toast.error('Could not record decision', { description: err instanceof ApiError ? err.message : undefined })
    }
  }

  async function decideBatch(decision: 'approved' | 'rejected') {
    const ids = [...selected]
    if (ids.length === 0) return
    let failures = 0
    for (const id of ids) {
      try { await decide.mutateAsync({ id, decision }) } catch { failures += 1 }
    }
    const succeeded = ids.length - failures
    if (succeeded > 0) toast.success(`${succeeded} ${succeeded === 1 ? 'request' : 'requests'} ${decision === 'approved' ? 'authorized' : 'declined'}`)
    if (failures > 0) toast.error(`${failures} could not be processed`)
    setSelected(new Set())
    setDetail(null)
    void queryClient.invalidateQueries({ queryKey: ['finance'] })
  }

  function toggle(id: number) {
    setSelected((prev) => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next })
  }

  const allCount = summary.pending_count + summary.approved_count + summary.rejected_count
  const statusCount: Record<string, number> = { all: allCount, pending: summary.pending_count, approved: summary.approved_count, rejected: summary.rejected_count }

  const statCards = [
    { label: 'Pending Queue', value: formatNumber(summary.pending_count), secondary: formatCurrency(summary.pending_amount), hint: 'Awaiting finance decision', icon: Clock, tone: 'text-warning', border: 'border-warning/25', bg: 'bg-warning/5' },
    { label: 'SLA Breach', value: formatNumber(summary.overdue_count), secondary: summary.oldest_pending_at ? `Oldest ${formatRelative(summary.oldest_pending_at)}` : 'Queue on track', hint: 'Over 24 hours pending', icon: AlertTriangle, tone: 'text-destructive', border: 'border-destructive/25', bg: 'bg-destructive/5' },
    { label: 'Cleared Today', value: formatNumber(summary.cleared_today_count), secondary: formatCurrency(summary.cleared_today_amount), hint: 'Approved today', icon: BadgeCheck, tone: 'text-success', border: 'border-success/25', bg: 'bg-success/5' },
    { label: 'Declined Today', value: formatNumber(summary.rejected_today_count), secondary: formatCurrency(summary.rejected_today_amount), hint: 'Rejected today', icon: XCircle, tone: 'text-muted-foreground', border: 'border-border', bg: 'bg-surface-elevated' },
  ]

  return (
    <div className="space-y-5">
      {canChangeMode && (
        <Card className="border-primary/20 bg-primary/[0.03]">
          <CardContent className="flex flex-wrap items-center justify-between gap-3 py-4">
            <div className="flex items-start gap-3">
              <div className="mt-0.5 rounded-xl border border-primary/20 bg-primary/10 p-2 text-primary"><ShieldCheck className="h-4 w-4" /></div>
              <div>
                <p className="text-sm font-semibold text-foreground">Finance approval mode</p>
                <p className="mt-0.5 max-w-2xl text-xs text-muted-foreground">Full gate waits for finance before stock and payments are finalized. Verification only completes the sale immediately and records a finance verification request.</p>
              </div>
            </div>
            <Select value={mode} onValueChange={(value) => setMode.mutate(value as 'full_gate' | 'verification_only')}>
              <SelectTrigger className="h-10 w-[220px] rounded-xl"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="full_gate">Full gate (default)</SelectItem>
                <SelectItem value="verification_only">Verification only</SelectItem>
              </SelectContent>
            </Select>
          </CardContent>
        </Card>
      )}

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {statCards.map((card) => (
          <div key={card.label} className={cn('relative overflow-hidden rounded-2xl border p-4 shadow-sm', card.border, card.bg)}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">{card.label}</p>
                <p className={cn('mt-2 font-mono text-2xl font-bold tabular-nums', card.tone)}>{card.value}</p>
                <p className="mt-1 text-xs font-medium text-foreground/80">{card.secondary}</p>
                <p className="mt-2 text-[11px] text-muted-foreground">{card.hint}</p>
              </div>
              <div className={cn('rounded-2xl border border-border/50 bg-background/70 p-2.5', card.tone)}>
                <card.icon className="h-4 w-4" />
              </div>
            </div>
          </div>
        ))}
      </div>

      <div className="rounded-2xl border border-border/70 bg-card/60 p-4 shadow-sm">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-end xl:justify-between">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {STATUS_TABS.map((tab) => (
                <button
                  key={tab.value}
                  type="button"
                  onClick={() => changeStatus(tab.value)}
                  className={cn(
                    'inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold transition-all',
                    status === tab.value ? 'border-primary/40 bg-primary/10 text-primary shadow-sm' : 'border-border bg-background/60 text-muted-foreground hover:text-foreground',
                  )}
                >
                  {tab.label}
                  <span className="rounded-full bg-muted px-1.5 text-[10px] tabular-nums text-muted-foreground">{statusCount[tab.value] ?? 0}</span>
                </button>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">Review sales awaiting finance authorization. Approvals update the sale state and audit trail.</p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <SearchInput className="w-full sm:w-72" placeholder="Search sale, party, rep, branch..." onSearch={(v) => { setPage(1); setQuery(v) }} />
            <div className="inline-flex items-center rounded-xl border border-border bg-background/70 p-1">
              <Button type="button" size="sm" variant={viewMode === 'cards' ? 'default' : 'ghost'} className="h-8 px-3" onClick={() => setViewMode('cards')}>Cards</Button>
              <Button type="button" size="sm" variant={viewMode === 'table' ? 'default' : 'ghost'} className="h-8 px-3" onClick={() => setViewMode('table')}>Table</Button>
            </div>
          </div>
        </div>

        {selected.size > 0 && canApprove && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/20 bg-primary/[0.04] px-4 py-3">
            <p className="text-sm font-medium text-foreground"><span className="font-mono text-primary">{selected.size}</span> selected · <span className="font-mono">{formatCurrency(selectedTotal)}</span></p>
            <div className="flex items-center gap-2">
              <Button size="sm" loading={decide.isPending} onClick={() => void decideBatch('approved')}><CheckSquare className="h-3.5 w-3.5" /> Authorize</Button>
              {canReject && <Button variant="outline" size="sm" className="border-destructive/40 text-destructive hover:bg-destructive/10" disabled={decide.isPending} onClick={() => void decideBatch('rejected')}>Decline</Button>}
              <Button variant="ghost" size="sm" onClick={() => setSelected(new Set())}>Clear</Button>
            </div>
          </div>
        )}

        {isLoading && <div className="mt-4"><LoadingState variant="table" rows={6} /></div>}
        {isError && <div className="mt-4"><ErrorState error={error} onRetry={() => refetch()} /></div>}
        {!isLoading && !isError && filtered.length === 0 && (
          <div className="mt-4">
            <EmptyState icon={<BadgeCheck className="h-6 w-6" />} title="Queue is clear" description={status === 'pending' ? 'No sale requests are waiting for finance right now.' : 'No requests match this filter.'} />
          </div>
        )}

        {!isLoading && !isError && filtered.length > 0 && viewMode === 'cards' && (
          <div className="mt-4 grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
            {filtered.map((item) => (
              <ApprovalCard
                key={item.id}
                item={item}
                selected={selected.has(item.id)}
                onToggle={() => toggle(item.id)}
                onInspect={() => setDetail(item)}
                onDecide={(decision) => void decideOne(item.id, decision)}
                canApprove={canApprove}
                canReject={canReject}
                busy={decide.isPending && decide.variables?.id === item.id}
              />
            ))}
          </div>
        )}

        {!isLoading && !isError && filtered.length > 0 && viewMode === 'table' && (
          <div className="mt-4 overflow-x-auto rounded-xl border border-border/70">
            <table className="w-full min-w-[920px] text-sm">
              <thead className="bg-surface-sunken/60">
                <tr className="border-b border-border/70 text-left">
                  <th className="px-3 py-3 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Select</th>
                  <th className="px-3 py-3 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Reference</th>
                  <th className="px-3 py-3 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Customer / Rep</th>
                  <th className="px-3 py-3 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Type</th>
                  <th className="px-3 py-3 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Amount</th>
                  <th className="px-3 py-3 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Status</th>
                  <th className="px-3 py-3 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Created</th>
                  <th className="px-3 py-3 text-right font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Action</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((item) => {
                  const overdue = item.status === 'pending' && isOverdue(item.created_at)
                  return (
                    <tr key={item.id} className="border-b border-border/50 hover:bg-muted/20">
                      <td className="px-3 py-3">
                        {item.status === 'pending' && canApprove ? (
                          <button type="button" onClick={() => toggle(item.id)} className="text-muted-foreground hover:text-primary" aria-label={selected.has(item.id) ? 'Deselect' : 'Select'}>
                            {selected.has(item.id) ? <CheckSquare className="h-4 w-4 text-primary" /> : <Square className="h-4 w-4" />}
                          </button>
                        ) : <span className="inline-block h-4 w-4" />}
                      </td>
                      <td className="px-3 py-3">
                        <p className="font-mono text-xs font-semibold text-primary">{item.sale_reference}</p>
                        <p className="text-[11px] text-muted-foreground">{item.branch_name || '—'}</p>
                      </td>
                      <td className="px-3 py-3">
                        <p className="text-xs font-medium text-foreground">{item.customer_name || 'Walk-in / Unassigned'}</p>
                        <p className="text-[11px] text-muted-foreground">{item.sales_rep || '—'}</p>
                      </td>
                      <td className="px-3 py-3 text-xs text-muted-foreground">{kindLabel(item.kind ?? item.payment_method)}</td>
                      <td className="px-3 py-3 font-mono text-xs font-semibold text-foreground">{formatCurrency(item.amount)}</td>
                      <td className="px-3 py-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <StatusBadge status={item.status} />
                          {overdue && <Badge variant="warning">SLA</Badge>}
                        </div>
                      </td>
                      <td className="px-3 py-3 text-xs text-muted-foreground">{formatRelative(item.created_at)}</td>
                      <td className="px-3 py-3">
                        <div className="flex justify-end gap-2">
                          <Button size="sm" variant="ghost" onClick={() => setDetail(item)}>Review</Button>
                          {item.status === 'pending' && canApprove && <Button size="sm" className="h-8" loading={decide.isPending && decide.variables?.id === item.id} onClick={() => void decideOne(item.id, 'approved')}>Authorize</Button>}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {!isLoading && !isError && (
        <Pagination page={data?.meta?.current_page ?? page} lastPage={data?.meta?.last_page ?? 1} total={data?.meta?.total} totalLabel="requests" isFetching={isFetching} onPageChange={setPage} />
      )}

      <ApprovalDetailDialog
        item={detail}
        onClose={() => setDetail(null)}
        onApprove={() => { if (!detail) return; void decideOne(detail.id, 'approved').then(() => setDetail(null)) }}
        onReject={() => { if (!detail) return; void decideOne(detail.id, 'rejected').then(() => setDetail(null)) }}
        canApprove={canApprove}
        canReject={canReject}
        busy={decide.isPending}
      />
    </div>
  )
}

function ApprovalCard({
  item,
  selected,
  busy,
  canApprove,
  canReject,
  onToggle,
  onInspect,
  onDecide,
}: {
  item: FinanceQueueItem
  selected: boolean
  busy: boolean
  canApprove: boolean
  canReject: boolean
  onToggle: () => void
  onInspect: () => void
  onDecide: (decision: 'approved' | 'rejected') => void
}) {
  const pending = item.status === 'pending'
  const overdue = pending && isOverdue(item.created_at)
  const canDecide = canApprove || canReject

  return (
    <div className={cn('group relative overflow-hidden rounded-2xl border bg-card shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-md', selected ? 'border-primary/40 ring-1 ring-primary/20' : 'border-border/70')}>
      <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-primary/70 via-primary/20 to-transparent" />
      <div className="flex items-center gap-2 border-b border-border/60 px-4 py-3">
        {pending && canDecide && (
          <button type="button" onClick={onToggle} role="checkbox" aria-checked={selected} aria-label="Select request" className="text-muted-foreground transition-colors hover:text-primary">
            {selected ? <CheckSquare className="h-4 w-4 text-primary" /> : <Square className="h-4 w-4" />}
          </button>
        )}
        <Badge variant={pending ? 'warning' : item.status === 'approved' ? 'success' : 'muted'}>{kindLabel(item.kind ?? item.payment_method)}</Badge>
        <span className="font-mono text-[10px] text-muted-foreground">#AP-{item.id}</span>
        <span className={cn('ml-auto inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold', overdue ? 'bg-destructive/10 text-destructive' : 'bg-muted text-muted-foreground')}>
          <Clock className="h-3 w-3" />
          {overdue ? 'SLA breach' : formatRelative(item.created_at)}
        </span>
      </div>

      <div className="space-y-4 p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold tracking-tight text-foreground">{item.sale_reference || `Request #${item.id}`}</p>
            <p className="mt-0.5 truncate text-xs text-muted-foreground">{item.customer_name ?? 'Walk-in / Unassigned'}</p>
          </div>
          <div className="text-right">
            <p className="font-mono text-lg font-bold tabular-nums text-foreground">{formatCurrency(item.amount)}</p>
            <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Amount</p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-xl border border-border/60 bg-surface-sunken/50 p-3">
            <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Requester</p>
            <p className="mt-1 truncate text-xs font-medium text-foreground">{item.sales_rep || '—'}</p>
            <p className="truncate text-[11px] text-muted-foreground">{item.branch_name || '—'}</p>
          </div>
          <div className="rounded-xl border border-border/60 bg-surface-sunken/50 p-3">
            <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Method / Kind</p>
            <p className="mt-1 truncate text-xs font-medium text-foreground">{humanize(item.payment_method)}</p>
            <p className="truncate text-[11px] text-muted-foreground">{kindLabel(item.kind ?? item.payment_method)}</p>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <Detail label="Status" value={humanize(item.status)} />
          <Detail label="Raised" value={formatRelative(item.created_at)} />
          <Detail label="Decided" value={item.decided_at ? formatRelative(item.decided_at) : 'Pending'} />
        </div>

        <GovernanceChain item={item} />

        {item.reason && (
          <p className="rounded-xl border border-border/60 bg-surface-sunken/40 px-3 py-2 text-[11px] text-muted-foreground">
            <span className="font-medium text-foreground">Reason:</span> {item.reason}
          </p>
        )}

        {pending ? (
          <div className="flex items-center gap-2 border-t border-border/60 pt-3">
            <Button variant="ghost" size="sm" onClick={onInspect}><FileText className="h-4 w-4" /> Details</Button>
            <div className="ml-auto flex items-center gap-2">
              {canReject && <Button variant="outline" size="sm" className="border-destructive/40 text-destructive hover:bg-destructive/10" disabled={busy} onClick={() => onDecide('rejected')}><X className="h-4 w-4" /> Decline</Button>}
              {canApprove && <Button size="sm" disabled={busy} onClick={() => onDecide('approved')}><ShieldCheck className="h-4 w-4" /> Authorize</Button>}
            </div>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-2 border-t border-border/60 pt-3">
            <span className="text-[11px] text-muted-foreground">Decided {formatRelative(item.decided_at)}</span>
            <div className="flex items-center gap-2">
              <Button variant="ghost" size="sm" onClick={onInspect}><FileText className="h-4 w-4" /> Details</Button>
              <StatusBadge status={item.status} />
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-border/60 px-2.5 py-1.5">
      <p className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className="truncate text-xs font-medium text-foreground">{value}</p>
    </div>
  )
}

function GovernanceChain({ item }: { item: FinanceQueueItem }) {
  const pending = item.status === 'pending'
  const failed = item.status === 'rejected'
  const decided = !pending

  const steps = [
    {
      label: 'Requested',
      sub: formatRelative(item.created_at),
      tone: 'done' as const,
    },
    {
      label: 'Finance Clearance',
      sub: pending ? 'Awaiting dual-key' : formatRelative(item.decided_at),
      tone: pending ? ('current' as const) : failed ? ('failed' as const) : ('done' as const),
    },
  ]

  const toneClass = (tone: 'done' | 'current' | 'failed') =>
    ({
      done: 'bg-success/15 text-success',
      current: 'bg-warning/15 text-warning',
      failed: 'bg-destructive/15 text-destructive',
    })[tone]

  return (
    <div className="flex items-center gap-2 rounded-xl border border-border/60 bg-card px-3 py-2">
      <div className="flex flex-1 items-center gap-2">
        {steps.map((step, index) => (
          <div key={step.label} className="flex flex-1 items-center gap-2">
            <span
              className={cn(
                'flex h-7 w-7 shrink-0 items-center justify-center rounded-lg',
                toneClass(step.tone),
              )}
            >
              {step.tone === 'failed' ? (
                <X className="h-3.5 w-3.5" />
              ) : step.tone === 'current' ? (
                <Fingerprint className="h-3.5 w-3.5" />
              ) : (
                <ShieldCheck className="h-3.5 w-3.5" />
              )}
            </span>
            <div className="min-w-0">
              <p className="truncate text-[11px] font-medium text-foreground">{step.label}</p>
              <p className="truncate text-[10px] text-muted-foreground">{step.sub}</p>
            </div>
            {index < steps.length - 1 && (
              <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            )}
          </div>
        ))}
      </div>
      {decided && <StatusBadge status={item.status} />}
    </div>
  )
}

function ApprovalDetailDialog({
  item,
  busy,
  canApprove,
  canReject,
  onClose,
  onApprove,
  onReject,
}: {
  item: FinanceQueueItem | null
  busy: boolean
  canApprove: boolean
  canReject: boolean
  onClose: () => void
  onApprove: () => void
  onReject: () => void
}) {
  const pending = item?.status === 'pending'

  return (
    <Dialog open={item !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        {item && (
          <>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                {kindLabel(item.kind)} Authorization
                <StatusBadge status={item.status} />
              </DialogTitle>
              <DialogDescription>
                <span className="font-mono text-xs">{item.sale_reference}</span> · #AP-{item.id}
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-3">
              <div className="rounded-xl bg-surface-sunken p-4 text-center">
                <p className="text-[11px] uppercase tracking-wider text-muted-foreground">
                  Escrow Amount
                </p>
                <p className="mt-1 text-2xl font-bold tabular-nums text-warning">
                  {formatCurrency(item.amount)}
                </p>
              </div>

              <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
                <Field label="Customer" value={item.customer_name ?? 'Walk-in'} />
                <Field label="Payment Method" value={humanize(item.payment_method)} />
                <Field label="Requested By" value={item.sales_rep} />
                <Field label="Branch" value={item.branch_name} />
                <Field label="Raised" value={formatDateTime(item.created_at)} />
                <Field
                  label="Decided"
                  value={item.decided_at ? formatDateTime(item.decided_at) : 'Pending'}
                />
              </dl>

              {item.subject?.receipt_path && (
                <div className="rounded-lg border border-primary/30 bg-primary/5 p-3 text-sm">
                  <p className="text-[11px] uppercase tracking-wider text-muted-foreground">
                    Payment evidence
                  </p>
                  <a
                    href={item.subject.receipt_path}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-1 inline-block text-primary underline"
                  >
                    View receipt uploaded by the sales representative
                  </a>
                </div>
              )}

              {item.reason && (
                <div className="rounded-lg border border-border/60 p-3 text-sm">
                  <p className="text-[11px] uppercase tracking-wider text-muted-foreground">
                    Reason
                  </p>
                  <p className="mt-0.5 text-foreground">{item.reason}</p>
                </div>
              )}

              {item.notes && (
                <div className="rounded-lg border border-border/60 p-3 text-sm">
                  <p className="text-[11px] uppercase tracking-wider text-muted-foreground">
                    Notes
                  </p>
                  <p className="mt-0.5 text-foreground">{item.notes}</p>
                </div>
              )}
            </div>

            {pending && (canApprove || canReject) && (
              <DialogFooter>
                {canReject && (
                  <Button variant="destructive" disabled={busy} onClick={onReject}>
                    <X /> Decline
                  </Button>
                )}
                {canApprove && (
                  <Button variant="success" disabled={busy} onClick={onApprove}>
                    <ShieldCheck /> Authorize
                  </Button>
                )}
              </DialogFooter>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-[11px] uppercase tracking-wider text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 text-foreground">{value}</dd>
    </div>
  )
}

function ReceivablesPayablesTab() {
  const [viewMode, setViewMode] = useState<'cards' | 'table'>('cards')
  const receivables = useQuery({ queryKey: ['finance', 'receivables'], queryFn: () => financeApi.receivables(), placeholderData: (prev) => prev })
  const payables = useQuery({ queryKey: ['finance', 'payables'], queryFn: () => financeApi.payables(), placeholderData: (prev) => prev })

  if (receivables.isError || payables.isError) {
    return <ErrorState error={receivables.error ?? payables.error} onRetry={() => { void receivables.refetch(); void payables.refetch() }} />
  }

  const sections = [
    { key: 'receivables', title: 'Receivables', desc: 'Customer credit owed to the business', icon: HandCoins, tone: 'text-warning', bg: 'bg-warning/15', data: receivables.data?.data, loading: receivables.isLoading },
    { key: 'payables', title: 'Payables', desc: 'Money owed to suppliers', icon: Landmark, tone: 'text-info', bg: 'bg-info/15', data: payables.data?.data, loading: payables.isLoading },
  ] as const

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <div className="inline-flex items-center rounded-xl border border-border bg-background/70 p-1">
          <Button type="button" size="sm" variant={viewMode === 'cards' ? 'default' : 'ghost'} className="h-8 px-3" onClick={() => setViewMode('cards')}>Cards</Button>
          <Button type="button" size="sm" variant={viewMode === 'table' ? 'default' : 'ghost'} className="h-8 px-3" onClick={() => setViewMode('table')}>Table</Button>
        </div>
      </div>

      {viewMode === 'cards' ? (
        <div className="grid gap-5 lg:grid-cols-2">
          {sections.map((s) => (
            <Card key={s.key}>
              <CardContent className="p-5">
                <div className="mb-4 flex items-center gap-2">
                  <span className={cn('flex h-9 w-9 items-center justify-center rounded-xl', s.bg, s.tone)}><s.icon className="h-4 w-4" /></span>
                  <div>
                    <p className="text-sm font-semibold text-foreground">{s.title}</p>
                    <p className="text-[11px] text-muted-foreground">{s.desc}</p>
                  </div>
                </div>
                <SummaryFigure loading={s.loading} data={s.data} />
              </CardContent>
            </Card>
          ))}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border/70 bg-card">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="bg-surface-sunken/60">
              <tr className="border-b border-border/70 text-left">
                <th className="px-3 py-3 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Section</th>
                <th className="px-3 py-3 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Total</th>
                <th className="px-3 py-3 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Outstanding</th>
                <th className="px-3 py-3 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Overdue</th>
              </tr>
            </thead>
            <tbody>
              {sections.map((s) => (
                <tr key={s.key} className="border-b border-border/50 hover:bg-muted/20">
                  <td className="px-3 py-3"><div className="flex items-center gap-2"><span className={cn('flex h-8 w-8 items-center justify-center rounded-lg', s.bg, s.tone)}><s.icon className="h-4 w-4" /></span><div><p className="text-xs font-medium text-foreground">{s.title}</p><p className="text-[11px] text-muted-foreground">{s.desc}</p></div></div></td>
                  <td className="px-3 py-3 font-mono text-xs font-semibold">{s.loading ? '...' : formatCurrency(s.data?.total ?? 0)}</td>
                  <td className="px-3 py-3 font-mono text-xs font-semibold">{s.loading ? '...' : formatCurrency(s.data?.outstanding ?? 0)}</td>
                  <td className={cn('px-3 py-3 font-mono text-xs font-semibold', (s.data?.overdue ?? 0) > 0 ? 'text-warning' : 'text-foreground')}>{s.loading ? '...' : formatCurrency(s.data?.overdue ?? 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

function SummaryFigure({ loading, data }: { loading: boolean; data?: { total: number; outstanding: number; overdue: number } }) {
  if (loading) return <LoadingState rows={2} />
  if (!data) return <p className="rounded-xl border border-dashed border-border/70 py-8 text-center text-sm text-muted-foreground">No data reported.</p>
  const figures = [
    { label: 'Total', value: data.total },
    { label: 'Outstanding', value: data.outstanding },
    { label: 'Overdue', value: data.overdue, warn: data.overdue > 0 },
  ]
  return (
    <div className="grid grid-cols-3 gap-3">
      {figures.map((figure) => (
        <div key={figure.label} className="rounded-xl border border-border/70 p-4">
          <p className="text-[11px] text-muted-foreground">{figure.label}</p>
          <p className={cn('mt-1 text-lg font-bold tabular-nums', figure.warn ? 'text-warning' : 'text-foreground')}>{formatCurrency(figure.value)}</p>
        </div>
      ))}
    </div>
  )
}

interface ReconciliationRow {
  id: number
  date: string
  reference?: string
  description?: string
  amount: number
  status: string
}

function ReconciliationTab({
  page,
  setPage,
}: {
  page: number
  setPage: (page: number) => void
}) {
  const [viewMode, setViewMode] = useState<'cards' | 'table'>('cards')
  const { data, isFetching, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['finance', 'reconciliation', { page }],
    queryFn: () => financeApi.reconciliation({ page, per_page: LIST_PAGE_SIZE }),
    placeholderData: (prev) => prev,
  })

  const rows = (data?.data as unknown as ReconciliationRow[] | undefined) ?? []
  const meta = data?.meta

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <div className="inline-flex items-center rounded-xl border border-border bg-background/70 p-1">
          <Button type="button" size="sm" variant={viewMode === 'cards' ? 'default' : 'ghost'} className="h-8 px-3" onClick={() => setViewMode('cards')}>Cards</Button>
          <Button type="button" size="sm" variant={viewMode === 'table' ? 'default' : 'ghost'} className="h-8 px-3" onClick={() => setViewMode('table')}>Table</Button>
        </div>
      </div>

      {isLoading && <LoadingState variant="cards" rows={8} />}
      {isError && <ErrorState error={error} onRetry={() => refetch()} />}

      {!isLoading && !isError && rows.length === 0 && (
        <EmptyState title="Nothing to reconcile" description="Reconciliation records will appear here." icon={<ReceiptText className="h-6 w-6" />} />
      )}

      {!isLoading && !isError && rows.length > 0 && viewMode === 'cards' && (
        <>
          <CardList>
            {rows.map((row) => (
              <ListCard
                key={row.id}
                title={<span className="font-mono">{row.reference ?? `#${row.id}`}</span>}
                subtitle={row.description ?? '—'}
                meta={<StatusBadge status={row.status} />}
                fields={[
                  { label: 'Amount', value: formatCurrency(row.amount), mono: true },
                  { label: 'Date', value: formatDateTime(row.date) },
                ]}
              />
            ))}
          </CardList>
          <Pagination page={meta?.current_page ?? page} lastPage={meta?.last_page ?? 1} total={meta?.total} totalLabel="records" isFetching={isFetching} onPageChange={setPage} />
        </>
      )}

      {!isLoading && !isError && rows.length > 0 && viewMode === 'table' && (
        <>
          <div className="overflow-x-auto rounded-xl border border-border/70 bg-card">
            <table className="w-full min-w-[760px] text-sm">
              <thead className="bg-surface-sunken/60">
                <tr className="border-b border-border/70 text-left">
                  <th className="px-3 py-3 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Reference</th>
                  <th className="px-3 py-3 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Description</th>
                  <th className="px-3 py-3 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Amount</th>
                  <th className="px-3 py-3 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Date</th>
                  <th className="px-3 py-3 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Status</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id} className="border-b border-border/50 hover:bg-muted/20">
                    <td className="px-3 py-3 font-mono text-xs font-semibold text-foreground">{row.reference ?? `#${row.id}`}</td>
                    <td className="px-3 py-3 text-xs text-muted-foreground">{row.description ?? '—'}</td>
                    <td className="px-3 py-3 font-mono text-xs font-semibold">{formatCurrency(row.amount)}</td>
                    <td className="px-3 py-3 text-xs text-muted-foreground">{formatDateTime(row.date)}</td>
                    <td className="px-3 py-3"><StatusBadge status={row.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination page={meta?.current_page ?? page} lastPage={meta?.last_page ?? 1} total={meta?.total} totalLabel="records" isFetching={isFetching} onPageChange={setPage} />
        </>
      )}
    </div>
  )
}

function StaffAdjustmentsDesk() {
  const queryClient = useQueryClient()
  const { can } = usePermissions()
  const canApprove = can('finance.payment_approve')
  const [status, setStatus] = useState<'pending' | 'approved' | 'rejected' | 'all'>('pending')
  const [viewMode, setViewMode] = useState<'cards' | 'table'>('cards')

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['finance', 'staff-adjustments', status],
    queryFn: () => hrApi.salaryAdjustments(),
  })

  const rows = useMemo(() => {
    const all = (data?.data ?? []) as StaffSalaryAdjustment[]
    return status === 'all' ? all : all.filter((r) => (r.status ?? 'pending') === status)
  }, [data, status])

  const approve = useMutation({
    mutationFn: (id: number) => hrApi.approveSalaryAdjustment(id),
    onSuccess: () => { toast.success('Adjustment approved. It will be applied in payroll.'); void queryClient.invalidateQueries({ queryKey: ['finance', 'staff-adjustments'] }); void queryClient.invalidateQueries({ queryKey: ['hr'] }) },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not approve adjustment'),
  })
  const reject = useMutation({
    mutationFn: (id: number) => hrApi.rejectSalaryAdjustment(id),
    onSuccess: () => { toast.success('Adjustment rejected.'); void queryClient.invalidateQueries({ queryKey: ['finance', 'staff-adjustments'] }); void queryClient.invalidateQueries({ queryKey: ['hr'] }) },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not reject adjustment'),
  })

  const counts = useMemo(() => {
    const all = (data?.data ?? []) as StaffSalaryAdjustment[]
    const bonuses = all.filter((r) => r.type === 'bonus')
    const deductions = all.filter((r) => r.type === 'deduction')
    return {
      pending: all.filter((r) => (r.status ?? 'pending') === 'pending').length,
      approved: all.filter((r) => r.status === 'approved').length,
      rejected: all.filter((r) => r.status === 'rejected').length,
      all: all.length,
      bonusCount: bonuses.length,
      bonusAmount: bonuses.reduce((s, r) => s + Number(r.amount || 0), 0),
      deductionCount: deductions.length,
      deductionAmount: deductions.reduce((s, r) => s + Number(r.amount || 0), 0),
    }
  }, [data])

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="rounded-2xl border border-success/30 bg-success/5 p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Total bonuses</p>
            <BadgeCheck className="h-4 w-4 text-success" />
          </div>
          <p className="mt-2 text-2xl font-bold tabular-nums text-foreground">{formatCurrency(counts.bonusAmount)}</p>
          <p className="mt-1 text-xs text-muted-foreground">{counts.bonusCount} bonus {counts.bonusCount === 1 ? 'entry' : 'entries'}</p>
        </div>
        <div className="rounded-2xl border border-destructive/30 bg-destructive/5 p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Total deductions</p>
            <XCircle className="h-4 w-4 text-destructive" />
          </div>
          <p className="mt-2 text-2xl font-bold tabular-nums text-foreground">{formatCurrency(counts.deductionAmount)}</p>
          <p className="mt-1 text-xs text-muted-foreground">{counts.deductionCount} deduction {counts.deductionCount === 1 ? 'entry' : 'entries'}</p>
        </div>
      </div>

      <Card>
        <CardContent className="p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-foreground">Staff bonus & deduction approvals</p>
              <p className="mt-1 text-xs text-muted-foreground">Leave allowances and manual adjustments land here as pending. Finance approval makes them visible for payroll.</p>
            </div>
            <Badge variant="warning">{counts.pending} pending</Badge>
          </div>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-2">
              {(['pending','approved','rejected','all'] as const).map((s) => (
                <button key={s} type="button" onClick={() => setStatus(s)} className={cn('inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors', status === s ? 'border-primary bg-primary/10 text-primary' : 'border-border text-muted-foreground hover:text-foreground')}>
                  <span className="capitalize">{s}</span>
                  <span className="rounded-full bg-muted px-1.5 text-[10px] tabular-nums text-muted-foreground">{counts[s]}</span>
                </button>
              ))}
            </div>
            <div className="inline-flex items-center rounded-xl border border-border bg-background/70 p-1">
              <Button type="button" size="sm" variant={viewMode === 'cards' ? 'default' : 'ghost'} className="h-8 px-3" onClick={() => setViewMode('cards')}>Cards</Button>
              <Button type="button" size="sm" variant={viewMode === 'table' ? 'default' : 'ghost'} className="h-8 px-3" onClick={() => setViewMode('table')}>Table</Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {isLoading && <LoadingState variant="table" rows={6} />}
      {isError && <ErrorState error={error} onRetry={() => refetch()} />}
      {!isLoading && !isError && rows.length === 0 && (
        <EmptyState icon={<HandCoins className="h-6 w-6" />} title="No staff adjustments" description={status === 'pending' ? 'No pending bonus/deduction requests.' : 'No adjustments match this filter.'} />
      )}
      {!isLoading && !isError && rows.length > 0 && viewMode === 'cards' && (
        <div className="grid gap-3 md:grid-cols-2">
          {rows.map((r) => {
            const pending = (r.status ?? 'pending') === 'pending'
            return (
              <div key={r.id} className="rounded-2xl border border-border bg-card p-4 shadow-card">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-foreground">{r.user_name ?? 'Staff'}</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">{r.label}</p>
                  </div>
                  <Badge variant={r.type === 'bonus' ? 'success' : 'destructive'}>{r.type}</Badge>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded-xl border border-border/60 bg-surface-sunken/50 px-3 py-2"><p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Amount</p><p className="mt-1 font-mono font-semibold text-foreground">{formatCurrency(r.amount)}</p></div>
                  <div className="rounded-xl border border-border/60 bg-surface-sunken/50 px-3 py-2"><p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Month</p><p className="mt-1 font-semibold text-foreground">{r.month ?? '—'}</p></div>
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <Badge variant={r.status === 'approved' ? 'success' : r.status === 'rejected' ? 'destructive' : 'warning'}>{r.status ?? 'pending'}</Badge>
                  {r.source_type === 'leave_request' && <Badge variant="outline">Leave allowance</Badge>}
                  {r.note ? <span className="truncate text-[11px] text-muted-foreground">{r.note}</span> : null}
                </div>
                {pending && canApprove && (
                  <div className="mt-4 flex items-center gap-2 border-t border-border/60 pt-3">
                    <Button size="sm" className="flex-1" loading={approve.isPending} onClick={() => approve.mutate(r.id)}><BadgeCheck className="h-4 w-4" /> Approve</Button>
                    <Button size="sm" variant="outline" className="flex-1" loading={reject.isPending} onClick={() => reject.mutate(r.id)}><XCircle className="h-4 w-4" /> Reject</Button>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
      {!isLoading && !isError && rows.length > 0 && viewMode === 'table' && (
        <div className="mt-4 overflow-x-auto rounded-xl border border-border/70">
          <table className="w-full min-w-[860px] text-sm">
            <thead className="bg-surface-sunken/60">
              <tr className="border-b border-border/70 text-left">
                <th className="px-3 py-3 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Staff</th>
                <th className="px-3 py-3 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Type</th>
                <th className="px-3 py-3 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Label</th>
                <th className="px-3 py-3 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Amount</th>
                <th className="px-3 py-3 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Month</th>
                <th className="px-3 py-3 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Status</th>
                <th className="px-3 py-3 text-right font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Action</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const pending = (r.status ?? 'pending') === 'pending'
                return (
                  <tr key={r.id} className="border-b border-border/50 hover:bg-muted/20">
                    <td className="px-3 py-3">
                      <p className="text-xs font-medium text-foreground">{r.user_name ?? 'Staff'}</p>
                      <p className="text-[11px] text-muted-foreground">{r.note || (r.source_type === 'leave_request' ? 'Leave allowance' : '—')}</p>
                    </td>
                    <td className="px-3 py-3"><Badge variant={r.type === 'bonus' ? 'success' : 'destructive'}>{r.type}</Badge></td>
                    <td className="px-3 py-3 text-xs text-muted-foreground">{r.label}</td>
                    <td className="px-3 py-3 font-mono text-xs font-semibold">{formatCurrency(r.amount)}</td>
                    <td className="px-3 py-3 text-xs text-muted-foreground">{r.month ?? '—'}</td>
                    <td className="px-3 py-3"><Badge variant={r.status === 'approved' ? 'success' : r.status === 'rejected' ? 'destructive' : 'warning'}>{r.status ?? 'pending'}</Badge></td>
                    <td className="px-3 py-3">
                      <div className="flex justify-end gap-2">
                        {pending && canApprove ? (<>
                          <Button size="sm" variant="ghost" loading={approve.isPending} onClick={() => approve.mutate(r.id)}>Approve</Button>
                          <Button size="sm" variant="ghost" className="text-destructive" loading={reject.isPending} onClick={() => reject.mutate(r.id)}>Reject</Button>
                        </>) : <span className="text-xs text-muted-foreground">—</span>}
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}


function ProductPriceRequestsDesk() {
  const queryClient = useQueryClient()
  const { can } = usePermissions()
  const canApprove = can('finance.payment_approve')
  const [status, setStatus] = useState<'pending' | 'approved' | 'rejected' | 'all'>('pending')
  const [productFilter, setProductFilter] = useState('all')
  const [viewMode, setViewMode] = useState<'cards' | 'table'>('cards')

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['finance', 'product-price-requests', status],
    queryFn: () => financeApi.approvalsQueue({ status, per_page: 100 }),
  })

  const allRows = useMemo(() => {
    const rows = (data?.data ?? []) as FinanceQueueItem[]
    return rows.filter((r) => r.subject_type === 'product' && (r.kind === 'price_change' || r.kind === 'product_price_change'))
  }, [data])

  const productOptions = useMemo(() => {
    const map = new Map<string, string>()
    for (const r of allRows) {
      const name = String(r.subject?.description ?? r.new_values?.product_name ?? `Product #${r.subject_id ?? ''}`)
      const key = String(r.subject_id ?? name)
      if (!map.has(key)) map.set(key, name)
    }
    return Array.from(map.entries()).map(([value, label]) => ({ value, label }))
  }, [allRows])

  const rows = useMemo(() => {
    return productFilter === 'all' ? allRows : allRows.filter((r) => String(r.subject_id) === productFilter)
  }, [allRows, productFilter])

  const stats = useMemo(() => {
    const pending = allRows.filter((r) => r.status === 'pending').length
    const approved = allRows.filter((r) => r.status === 'approved').length
    const rejected = allRows.filter((r) => r.status === 'rejected').length
    return { pending, approved, rejected, total: allRows.length }
  }, [allRows])

  const decide = useMutation({
    mutationFn: ({ id, decision }: { id: number; decision: 'approved' | 'rejected' }) => financeApi.approve(id, decision),
    onSuccess: (_res, vars) => {
      toast.success(vars.decision === 'approved' ? 'Price change approved' : 'Price change rejected')
      void queryClient.invalidateQueries({ queryKey: ['finance'] })
      void queryClient.invalidateQueries({ queryKey: ['products'] })
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not submit decision'),
  })

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { label: 'Pending', value: stats.pending, tone: 'text-warning', icon: Clock },
          { label: 'Approved', value: stats.approved, tone: 'text-success', icon: BadgeCheck },
          { label: 'Rejected', value: stats.rejected, tone: 'text-destructive', icon: XCircle },
          { label: 'Total Requests', value: stats.total, tone: 'text-primary', icon: FileText },
        ].map((card) => (
          <div key={card.label} className="rounded-2xl border border-border bg-surface-elevated p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">{card.label}</span>
              <card.icon className={`h-4 w-4 ${card.tone}`} />
            </div>
            <p className={`mt-2 font-mono text-xl font-bold ${card.tone}`}>{formatNumber(card.value)}</p>
          </div>
        ))}
      </div>

      <Card>
        <CardContent className="p-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="flex flex-wrap items-end gap-2">
              <div className="grid gap-1">
                <span className="font-mono text-[9px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Status</span>
                <div className="flex flex-wrap gap-2">
                  {(['pending', 'approved', 'rejected', 'all'] as const).map((s) => (
                    <button key={s} type="button" onClick={() => setStatus(s)} className={cn('inline-flex items-center rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors capitalize', status === s ? 'border-primary bg-primary/10 text-primary' : 'border-border text-muted-foreground hover:text-foreground')}>
                      {s}
                    </button>
                  ))}
                </div>
              </div>
              <label className="grid gap-1">
                <span className="font-mono text-[9px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Product</span>
                <select value={productFilter} onChange={(e) => setProductFilter(e.target.value)} className="h-9 min-w-52 rounded-xl border border-input bg-background px-3 text-xs">
                  <option value="all">All products</option>
                  {productOptions.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
                </select>
              </label>
            </div>
            <div className="flex items-center gap-2">
              <p className="text-xs text-muted-foreground">{rows.length} request{rows.length === 1 ? '' : 's'}</p>
              <div className="inline-flex items-center rounded-xl border border-border bg-background/70 p-1">
                <Button type="button" size="sm" variant={viewMode === 'cards' ? 'default' : 'ghost'} className="h-8 px-3" onClick={() => setViewMode('cards')}>Cards</Button>
                <Button type="button" size="sm" variant={viewMode === 'table' ? 'default' : 'ghost'} className="h-8 px-3" onClick={() => setViewMode('table')}>Table</Button>
              </div>
            </div>
          </div>

          {isLoading && <div className="mt-4"><LoadingState variant="table" rows={6} /></div>}
          {isError && <div className="mt-4"><ErrorState error={error} onRetry={() => refetch()} /></div>}
          {!isLoading && !isError && rows.length === 0 && (
            <div className="mt-4"><EmptyState icon={<BadgeDollarSign className="h-6 w-6" />} title="No product price requests" description="Price change requests will appear here for finance review." /></div>
          )}
          {!isLoading && !isError && rows.length > 0 && viewMode === 'cards' && (
            <div className="mt-4 grid gap-3 md:grid-cols-2">
              {rows.map((r) => {
                const oldCost = Number(r.old_values?.cost_price ?? 0)
                const oldPrice = Number(r.old_values?.selling_price ?? 0)
                const newCost = Number(r.new_values?.cost_price ?? 0)
                const newPrice = Number(r.new_values?.selling_price ?? 0)
                const oldMargin = oldPrice > 0 ? ((oldPrice - oldCost) / oldPrice) * 100 : null
                const newMargin = newPrice > 0 ? ((newPrice - newCost) / newPrice) * 100 : null
                const productName = String(r.subject?.description ?? r.new_values?.product_name ?? `Product #${r.subject_id ?? ''}`)
                const pending = r.status === 'pending'
                return (
                  <div key={r.id} className="rounded-2xl border border-border bg-card p-4 shadow-card">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-foreground">{productName}</p>
                        <p className="mt-0.5 text-xs text-muted-foreground">SKU: {String(r.subject?.reference ?? r.new_values?.sku ?? '—')} · Requested by {r.requested_by_name ?? '—'}</p>
                      </div>
                      <Badge variant={r.status === 'approved' ? 'success' : r.status === 'rejected' ? 'destructive' : 'warning'}>{r.status}</Badge>
                    </div>
                    <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                      <div className="rounded-xl border border-border/60 bg-surface-sunken/50 px-3 py-2">
                        <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Current</p>
                        <p className="mt-1">Cost: <span className="font-semibold">{formatCurrency(oldCost)}</span></p>
                        <p>Price: <span className="font-semibold">{formatCurrency(oldPrice)}</span></p>
                        <p>Margin: <span className="font-semibold">{oldMargin == null ? '—' : `${oldMargin.toFixed(1)}%`}</span></p>
                      </div>
                      <div className="rounded-xl border border-primary/20 bg-primary/5 px-3 py-2">
                        <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Requested</p>
                        <p className="mt-1">Cost: <span className="font-semibold">{formatCurrency(newCost)}</span></p>
                        <p>Price: <span className="font-semibold">{formatCurrency(newPrice)}</span></p>
                        <p>Margin: <span className="font-semibold">{newMargin == null ? '—' : `${newMargin.toFixed(1)}%`}</span></p>
                      </div>
                    </div>
                    {r.reason ? <p className="mt-2 text-[11px] text-muted-foreground">Reason: {r.reason}</p> : null}
                    {pending && canApprove && (
                      <div className="mt-4 flex items-center gap-2 border-t border-border/60 pt-3">
                        <Button size="sm" className="flex-1" loading={decide.isPending} onClick={() => decide.mutate({ id: r.id, decision: 'approved' })}><BadgeCheck className="h-4 w-4" /> Approve</Button>
                        <Button size="sm" variant="outline" className="flex-1" loading={decide.isPending} onClick={() => decide.mutate({ id: r.id, decision: 'rejected' })}><XCircle className="h-4 w-4" /> Reject</Button>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}

          {!isLoading && !isError && rows.length > 0 && viewMode === 'table' && (
            <div className="mt-4 overflow-x-auto rounded-xl border border-border/70">
              <table className="w-full min-w-[980px] text-sm">
                <thead className="bg-surface-sunken/60">
                  <tr className="border-b border-border/70 text-left">
                    <th className="px-3 py-3 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Product</th>
                    <th className="px-3 py-3 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Current</th>
                    <th className="px-3 py-3 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Requested</th>
                    <th className="px-3 py-3 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Requested by</th>
                    <th className="px-3 py-3 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Status</th>
                    <th className="px-3 py-3 text-right font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const oldCost = Number(r.old_values?.cost_price ?? 0)
                    const oldPrice = Number(r.old_values?.selling_price ?? 0)
                    const newCost = Number(r.new_values?.cost_price ?? 0)
                    const newPrice = Number(r.new_values?.selling_price ?? 0)
                    const productName = String(r.subject?.description ?? r.new_values?.product_name ?? `Product #${r.subject_id ?? ''}`)
                    const pending = r.status === 'pending'
                    return (
                      <tr key={r.id} className="border-b border-border/50 hover:bg-muted/20">
                        <td className="px-3 py-3"><p className="text-xs font-medium text-foreground">{productName}</p><p className="text-[11px] text-muted-foreground">SKU: {String(r.subject?.reference ?? r.new_values?.sku ?? '-')}</p></td>
                        <td className="px-3 py-3 text-xs text-muted-foreground">Cost {formatCurrency(oldCost)}<br/>Price {formatCurrency(oldPrice)}</td>
                        <td className="px-3 py-3 text-xs text-muted-foreground">Cost {formatCurrency(newCost)}<br/>Price {formatCurrency(newPrice)}</td>
                        <td className="px-3 py-3 text-xs text-muted-foreground">{r.requested_by_name ?? '-'}</td>
                        <td className="px-3 py-3"><Badge variant={r.status === 'approved' ? 'success' : r.status === 'rejected' ? 'destructive' : 'warning'}>{r.status}</Badge></td>
                        <td className="px-3 py-3"><div className="flex justify-end gap-2">{pending && canApprove ? (<><Button size="sm" variant="ghost" loading={decide.isPending} onClick={() => decide.mutate({ id: r.id, decision: 'approved' })}>Approve</Button><Button size="sm" variant="ghost" className="text-destructive" loading={decide.isPending} onClick={() => decide.mutate({ id: r.id, decision: 'rejected' })}>Reject</Button></>) : <span className="text-xs text-muted-foreground">—</span>}</div></td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
