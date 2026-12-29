import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useSearchParams } from 'react-router-dom'
import {
  Activity, ArrowUpRight, BookOpen, CalendarClock, Download, Plus, Search, Users, Wallet,
} from 'lucide-react'
import { LoadingState } from '@/components/common/loading-state'
import { ErrorState } from '@/components/common/error-state'
import { EmptyState } from '@/components/common/empty-state'
import { StatusBadge } from '@/components/common/status-badge'
import { ViewSwitch } from '@/components/common/view-switch'
import { CardActions } from '@/components/common/card-actions'
import { LIST_PAGE_SIZE } from '@/components/common/card-list'
import { CustomerStatCards } from '@/features/customers/customer-stat-cards'
import { CustomerSessionsTable } from '@/features/customers/customers-tables'
import { Pagination } from '@/components/common/pagination'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent } from '@/components/ui/card'
import {
  Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { customerSessionApi } from '@/lib/api/endpoints/customer-sessions'
import { customersApi } from '@/lib/api/endpoints/customers'
import { departmentsApi } from '@/lib/api/endpoints/departments'
import { usePermissions } from '@/lib/use-permissions'
import { toast } from '@/components/ui/sonner'
import { ApiError } from '@/lib/api/errors'
import { cn, formatCurrency, formatDate, formatNumber, initials } from '@/lib/utils'

export function CustomerSessionsPage() {
  const navigate = useNavigate()
  const { can } = usePermissions()
  const canOpen = can('customer_session.open')
  const queryClient = useQueryClient()
  const [params] = useSearchParams()

  const [page, setPage] = useState(1)
  const [status, setStatus] = useState('')
  const [term, setTerm] = useState('')
  const [viewMode, setViewMode] = useState<'cards' | 'table'>('cards')
  const [customerId, setCustomerId] = useState(params.get('customer_id') ?? '')
  const [open, setOpen] = useState(params.get('new') === '1')
  const [newCustomer, setNewCustomer] = useState(params.get('customer_id') ?? '')
  const [newTitle, setNewTitle] = useState('')
  const [saleLimit, setSaleLimit] = useState('')
  const [allowedDepartments, setAllowedDepartments] = useState<number[]>([])
  const [newNotes, setNewNotes] = useState('')

  const departments = useQuery({
    queryKey: ['departments', 'picker'],
    queryFn: () => departmentsApi.list(),
    enabled: open,
  })

  const sessions = useQuery({
    queryKey: ['customer-sessions', page, status, customerId],
    queryFn: () => customerSessionApi.list({
      page,
      per_page: LIST_PAGE_SIZE,
      status: status || undefined,
      customer_id: customerId ? Number(customerId) : undefined,
    }),
    placeholderData: (prev) => prev,
  })
  const customers = useQuery({
    queryKey: ['customers', 'picker'],
    queryFn: () => customersApi.list({ per_page: 100 }),
  })

  const create = useMutation({
    mutationFn: () => customerSessionApi.create({
      customer_id: Number(newCustomer),
      title: newTitle || undefined,
      sale_limit: saleLimit ? Number(saleLimit) : undefined,
      allowed_department_ids: allowedDepartments.length > 0 ? allowedDepartments : undefined,
      notes: newNotes || undefined,
    }),
    onSuccess: (res) => {
      toast.success('Customer session opened')
      setOpen(false)
      setNewCustomer('')
      setNewTitle('')
      setSaleLimit('')
      setAllowedDepartments([])
      setNewNotes('')
      void queryClient.invalidateQueries({ queryKey: ['customer-sessions'] })
      navigate(`/customers/sessions/${res.data.id}`)
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not open session'),
  })

  const rows = sessions.data?.data ?? []
  const normalizedTerm = term.trim().toLowerCase()
  const visibleRows = rows.filter((row) => {
    if (!normalizedTerm) return true
    return [row.reference, row.title ?? '', row.customer_name ?? '', row.status]
      .some((value) => (value ?? '').toLowerCase().includes(normalizedTerm))
  })
  const total = sessions.data?.meta?.total ?? rows.length

  return (
    <div className="animate-fade-in space-y-4">
      <div className="space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-primary/12 text-primary ring-1 ring-primary/20">
              <CalendarClock className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-semibold tracking-tight text-foreground">Customer Sessions</h2>
                <span className="rounded-full bg-primary/10 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-primary">
                  {formatNumber(total)}
                </span>
              </div>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Date-range groups of customer sales, payments, deposits and refunds
              </p>
            </div>
          </div>
          {canOpen && (
            <Button size="sm" onClick={() => setOpen(true)}>
              <Plus className="h-4 w-4" /> Open session
            </Button>
          )}
        </div>

        <CustomerStatCards
          stats={[
            { label: 'Total Sessions', value: formatNumber(total), icon: CalendarClock, tone: 'text-primary' },
            { label: 'Open (this page)', value: formatNumber(rows.filter((r) => r.status === 'open').length), icon: Activity, tone: 'text-success' },
            { label: 'Sales amount (this page)', value: formatCurrency(rows.reduce((s, r) => s + Number(r.total_sales ?? 0), 0)), icon: Wallet, tone: 'text-info' },
            { label: 'Closed (this page)', value: formatNumber(rows.filter((r) => r.status === 'closed').length), icon: BookOpen, tone: 'text-muted-foreground' },
          ]}
        />
      </div>

      <Card>
        <CardContent className="flex flex-wrap items-end gap-3 pt-4">
          <div className="grid gap-1.5">
            <Label className="text-[10px] uppercase tracking-wider text-muted-foreground">Customer</Label>
            <select
              value={customerId}
              onChange={(e) => { setCustomerId(e.target.value); setPage(1) }}
              className="h-9 w-52 rounded-lg border border-input bg-background px-3 text-sm"
            >
              <option value="">All customers</option>
              {(customers.data?.data ?? []).map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>
          <div className="grid gap-1.5">
            <Label className="text-[10px] uppercase tracking-wider text-muted-foreground">Status</Label>
            <select
              value={status}
              onChange={(e) => { setStatus(e.target.value); setPage(1) }}
              className="h-9 w-36 rounded-lg border border-input bg-background px-3 text-sm"
            >
              <option value="">All statuses</option>
              <option value="open">Open</option>
              <option value="closed">Closed</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </div>
          <div className="relative min-w-52 flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={term}
              onChange={(e) => setTerm(e.target.value)}
              placeholder="Search sessions…"
              className="h-9 pl-9"
            />
          </div>
          <Button
            variant="outline"
            size="sm"
            disabled={visibleRows.length === 0}
            onClick={() => {
              const lines = [
                'Reference,Customer,Branch,Opened,Sales,Payments,Tx,Net',
                ...visibleRows.map((s) => [
                  s.reference, s.customer_name ?? '', s.branch_name ?? '', s.opened_at,
                  formatNumber(s.total_sales), formatNumber(s.total_payments), formatNumber(s.total_transactions), formatCurrency(s.net_position),
                ].join(',')),
              ]
              const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' })
              const url = URL.createObjectURL(blob)
              const anchor = document.createElement('a')
              anchor.href = url
              anchor.download = 'customer-sessions.csv'
              anchor.click()
              URL.revokeObjectURL(url)
            }}
          >
            <Download className="h-3.5 w-3.5" /> Export
          </Button>
          <ViewSwitch value={viewMode} onChange={setViewMode} />
        </CardContent>
      </Card>

      {sessions.isLoading && <LoadingState rows={4} />}
      {sessions.isError && <ErrorState error={sessions.error} onRetry={() => sessions.refetch()} />}
      {!sessions.isLoading && !sessions.isError && visibleRows.length === 0 && (
        <EmptyState
          title={rows.length === 0 ? 'No sessions' : 'No matching sessions'}
          description={rows.length === 0 ? "Open a session to start grouping a customer's transactions." : 'Try a different search or filter.'}
          icon={<Users className="h-6 w-6" />}
        />
      )}

      {!sessions.isLoading && !sessions.isError && visibleRows.length > 0 && (
        viewMode === 'table' ? (
          <CustomerSessionsTable
            rows={visibleRows}
            onOpen={(id) => navigate(`/customers/sessions/${id}`)}
            onLedger={(customerId) => navigate(`/customers/ledger?customer_id=${customerId}&group=session`)}
            onCustomerSessions={(customerId) => navigate(`/customers/sessions?customer_id=${customerId}`)}
          />
        ) : (
          <div className="grid gap-3 lg:grid-cols-2">
            {visibleRows.map((session) => (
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
                          onClick={() => navigate(`/customers/sessions/${session.id}`)}
                          className="truncate text-left font-mono text-xs font-bold text-primary hover:underline"
                        >
                          {session.title || session.reference}
                        </button>
                        <StatusBadge status={session.status} />
                      </div>
                      <p className="truncate text-xs text-muted-foreground">
                        {session.customer_name ?? 'Customer'} · {session.reference}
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
                      { label: 'Open', icon: <ArrowUpRight className="h-3.5 w-3.5" />, onClick: () => navigate(`/customers/sessions/${session.id}`) },
                      { label: 'Customer sessions', icon: <CalendarClock className="h-3.5 w-3.5" />, onClick: () => navigate(`/customers/sessions?customer_id=${session.customer_id}`) },
                      { label: 'Ledger', icon: <BookOpen className="h-3.5 w-3.5" />, onClick: () => navigate(`/customers/ledger?customer_id=${session.customer_id}&group=session`) },
                    ]}
                  />
                </div>
              </div>
            ))}
          </div>
        )
      )}

      <Pagination
        page={page}
        lastPage={sessions.data?.meta?.last_page ?? 1}
        total={sessions.data?.meta?.total}
        totalLabel="sessions"
        isFetching={sessions.isFetching}
        onPageChange={setPage}
      />

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>Open customer session</DialogTitle></DialogHeader>
          <div className="grid gap-3">
            <div className="grid gap-1.5">
              <Label>Customer</Label>
              <select
                value={newCustomer}
                onChange={(e) => setNewCustomer(e.target.value)}
                className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm"
              >
                <option value="">Select a customer</option>
                {(customers.data?.data ?? []).map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
            <div className="grid gap-1.5">
              <Label>Title (optional)</Label>
              <Input value={newTitle} onChange={(e) => setNewTitle(e.target.value)} placeholder="e.g. October restock" />
            </div>
            <div className="grid gap-1.5">
              <Label>Sale limit (optional)</Label>
              <Input
                type="number"
                min="0"
                step="0.01"
                value={saleLimit}
                onChange={(e) => setSaleLimit(e.target.value)}
                placeholder="No limit"
              />
              <p className="text-[10px] text-muted-foreground">Hard block POS sales once session sales reach this amount.</p>
            </div>
            <div className="grid gap-1.5">
              <Label>Allowed departments (optional)</Label>
              <div className="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto rounded-lg border border-border p-2">
                {(departments.data?.data ?? []).map((dept) => {
                  const selected = allowedDepartments.includes(dept.id)
                  return (
                    <button
                      key={dept.id}
                      type="button"
                      onClick={() => setAllowedDepartments((prev) => selected
                        ? prev.filter((id) => id !== dept.id)
                        : [...prev, dept.id])}
                      className={cn(
                        'rounded-full border px-2.5 py-1 font-mono text-[10px] transition-colors',
                        selected ? 'border-primary bg-primary/15 text-primary' : 'border-border text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {dept.name}
                    </button>
                  )
                })}
              </div>
              <p className="text-[10px] text-muted-foreground">Leave empty to allow all departments.</p>
            </div>
            <div className="grid gap-1.5">
              <Label>Notes (optional)</Label>
              <Input value={newNotes} onChange={(e) => setNewNotes(e.target.value)} placeholder="Context for this session" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button loading={create.isPending} disabled={!newCustomer} onClick={() => create.mutate()}>
              Open session
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
