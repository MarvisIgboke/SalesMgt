import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { CalendarRange, Clock3, Eye, Layers, ReceiptText, Store, UserRound, Wallet } from 'lucide-react'
import { saleSessionApi, type SaleSessionSummary } from '@/lib/api/endpoints/shifts'
import { staffApi } from '@/lib/api/endpoints/staff'
import { PageHeader } from '@/components/common/page-header'
import { ErrorState } from '@/components/common/error-state'
import { StatusBadge } from '@/components/common/status-badge'
import { Pagination } from '@/components/common/pagination'
import { StaffDataPanel } from '@/features/staff/staff-data-panel'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { formatCurrency, formatDateTime, formatNumber } from '@/lib/utils'

type StatusFilter = 'all' | 'open' | 'closed'

const PAGE_SIZE = 20

function varianceTone(value: number | null | undefined) {
  if (value == null) return 'text-muted-foreground'
  if (Math.abs(value) < 0.005) return 'text-success'
  return value > 0 ? 'text-warning' : 'text-destructive'
}

function inDateRange(dateStr: string | null | undefined, from: string, to: string) {
  if (!from && !to) return true
  if (!dateStr) return false
  const d = dateStr.slice(0, 10)
  if (from && d < from) return false
  if (to && d > to) return false
  return true
}

export function SaleSessionsPage() {
  const navigate = useNavigate()
  const [page, setPage] = useState(1)
  const [status, setStatus] = useState<StatusFilter>('all')
  const [staffId, setStaffId] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [viewMode, setViewMode] = useState<'cards' | 'table'>('table')

  const staffQuery = useQuery({
    queryKey: ['staff', 'list', 'sale-sessions-filter'],
    queryFn: () => staffApi.list({ per_page: 200 }),
  })
  const staffOptions = staffQuery.data?.data ?? []

  const query = useQuery({
    queryKey: ['sale-sessions', 'list', { page, status, staffId }],
    queryFn: () => saleSessionApi.list({
      page,
      per_page: PAGE_SIZE,
      status: status === 'all' ? undefined : status,
      user_id: staffId ? Number(staffId) : undefined,
    }),
    placeholderData: (prev) => prev,
  })

  const rows = useMemo(() => {
    const all = query.data?.data ?? []
    return all.filter((r) => inDateRange(r.opened_at, from, to))
  }, [query.data?.data, from, to])
  const meta = query.data?.meta

  const stats = useMemo(() => {
    const total = meta?.total ?? rows.length
    const open = rows.filter((r) => r.status === 'open').length
    const closed = rows.filter((r) => r.status === 'closed').length
    const salesTotal = rows.reduce((sum, r) => sum + Number(r.sales_total ?? 0), 0)
    return { total, open, closed, salesTotal }
  }, [rows, meta?.total])

  const ribbon = [
    { label: 'Sale Sessions', value: formatNumber(stats.total), hint: status === 'all' ? 'All sessions' : `${status} filter`, icon: Layers, tone: 'text-primary' },
    { label: 'Open', value: formatNumber(stats.open), hint: 'Visible rows', icon: Clock3, tone: 'text-warning' },
    { label: 'Closed', value: formatNumber(stats.closed), hint: 'Visible rows', icon: ReceiptText, tone: 'text-success' },
    { label: 'Sales Total', value: formatCurrency(stats.salesTotal), hint: 'Visible rows', icon: Wallet, tone: 'text-info' },
  ]

  return (
    <div className="animate-fade-in space-y-5">
      <PageHeader
        title="Sale Sessions"
        description="All sale sessions across shifts. Open a session to view full details, reconciliation, and sales."
      />

      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        {ribbon.map((card) => (
          <div key={card.label} className="rounded-2xl border border-border bg-surface-elevated p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">{card.label}</span>
              <card.icon className={`h-4 w-4 ${card.tone}`} />
            </div>
            <p className={`mt-2 font-mono text-xl font-bold ${card.tone}`}>{card.value}</p>
            <p className="mt-1 font-mono text-[9px] text-muted-foreground">{card.hint}</p>
          </div>
        ))}
      </div>

      <Card>
        <CardContent className="p-4 sm:p-5">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="flex flex-wrap items-end gap-2">
              <div className="grid gap-1">
                <span className="font-mono text-[9px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Status</span>
                <div className="flex flex-wrap items-center gap-2">
                  {(['all', 'open', 'closed'] as StatusFilter[]).map((value) => (
                    <Button
                      key={value}
                      type="button"
                      size="sm"
                      variant={status === value ? 'default' : 'outline'}
                      onClick={() => { setStatus(value); setPage(1) }}
                      className="capitalize"
                    >
                      {value}
                    </Button>
                  ))}
                </div>
              </div>

              <label className="grid gap-1">
                <span className="font-mono text-[9px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Staff</span>
                <select
                  value={staffId}
                  onChange={(e) => { setStaffId(e.target.value); setPage(1) }}
                  className="h-9 min-w-44 rounded-xl border border-input bg-background px-3 text-xs"
                >
                  <option value="">All staff</option>
                  {staffOptions.map((s) => (
                    <option key={s.id} value={s.user_id ?? s.id}>{s.name}</option>
                  ))}
                </select>
              </label>

              <label className="grid gap-1">
                <span className="font-mono text-[9px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">From</span>
                <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-9 w-40" />
              </label>
              <label className="grid gap-1">
                <span className="font-mono text-[9px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">To</span>
                <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="h-9 w-40" />
              </label>
              {(from || to || staffId || status !== 'all') && (
                <Button type="button" size="sm" variant="ghost" onClick={() => { setStatus('all'); setStaffId(''); setFrom(''); setTo(''); setPage(1) }}>
                  Clear
                </Button>
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              Showing {rows.length} of {formatNumber(meta?.total ?? rows.length)} sessions
            </p>
          </div>

          {query.isError ? (
            <div className="mt-4"><ErrorState error={query.error} onRetry={() => void query.refetch()} /></div>
          ) : (
            <div className="mt-4">
              <StaffDataPanel
                title="Sale session records"
                subtitle="All sale sessions with staff, shift, cash, and variance details."
                rows={rows}
                loading={query.isLoading}
                viewMode={viewMode}
                onViewModeChange={setViewMode}
                columns={[
                  {
                    key: 'session', label: 'Session', render: (row: SaleSessionSummary) => (
                      <div>
                        <p className="font-mono text-xs font-semibold text-foreground">{row.reference || `#${row.id}`}</p>
                        <p className="text-[11px] text-muted-foreground">ID {row.id}</p>
                      </div>
                    ),
                  },
                  {
                    key: 'staff', label: 'Staff / Branch', render: (row) => (
                      <div className="space-y-0.5">
                        <p className="flex items-center gap-1.5 text-xs font-medium text-foreground"><UserRound className="h-3.5 w-3.5 text-muted-foreground" />{row.user_name}</p>
                        <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground"><Store className="h-3.5 w-3.5" />{row.branch_name}</p>
                      </div>
                    ),
                  },
                  { key: 'shift', label: 'Shift', render: (row) => <span className="text-xs text-muted-foreground">{row.shift_reference ?? '—'}</span> },
                  {
                    key: 'opened', label: 'Opened', render: (row) => (
                      <div className="text-xs text-muted-foreground">
                        <p className="flex items-center gap-1.5"><CalendarRange className="h-3.5 w-3.5" />{formatDateTime(row.opened_at)}</p>
                        {row.closed_at ? <p className="mt-0.5">Closed {formatDateTime(row.closed_at)}</p> : <p className="mt-0.5 text-warning">Still open</p>}
                      </div>
                    ),
                  },
                  {
                    key: 'sales', label: 'Sales', align: 'right', render: (row) => (
                      <div>
                        <p className="font-mono text-xs font-semibold">{formatCurrency(row.sales_total)}</p>
                        <p className="text-[11px] text-muted-foreground">{formatNumber(row.sales_count)} sales</p>
                      </div>
                    ),
                  },
                  { key: 'expected', label: 'Expected cash', align: 'right', render: (row) => <span className="font-mono text-xs">{formatCurrency(row.expected_cash)}</span> },
                  { key: 'variance', label: 'Variance', align: 'right', render: (row) => <span className={`font-mono text-xs font-semibold ${varianceTone(row.variance)}`}>{row.variance == null ? '—' : formatCurrency(row.variance)}</span> },
                  { key: 'status', label: 'Status', render: (row) => <StatusBadge status={row.status} /> },
                  {
                    key: 'action', label: 'Action', align: 'right', render: (row) => (
                      <Button type="button" size="sm" variant="ghost" onClick={(e) => { e.stopPropagation(); navigate(`/sales/sessions/${row.id}`) }}>
                        <Eye className="h-4 w-4" /> View
                      </Button>
                    ),
                  },
                ]}
                cardTitle={(row) => row.reference || `Session #${row.id}`}
                cardSubtitle={(row) => `${row.user_name} · ${row.branch_name}`}
                cardMeta={(row) => <StatusBadge status={row.status} />}
                cardFields={(row) => [
                  { label: 'Shift', value: row.shift_reference ?? '—' },
                  { label: 'Opened', value: row.opened_at ? formatDateTime(row.opened_at) : '—' },
                  { label: 'Closed', value: row.closed_at ? formatDateTime(row.closed_at) : 'Still open' },
                  { label: 'Sales', value: `${formatCurrency(row.sales_total)} (${formatNumber(row.sales_count)})` },
                  { label: 'Expected cash', value: formatCurrency(row.expected_cash) },
                  { label: 'Variance', value: row.variance == null ? '—' : formatCurrency(row.variance) },
                ]}
                cardActions={(row) => (
                  <Button type="button" size="sm" variant="outline" className="w-full" onClick={() => navigate(`/sales/sessions/${row.id}`)}>
                    <Eye className="h-4 w-4" /> View details
                  </Button>
                )}
                emptyTitle="No sale sessions found"
                emptyDescription="Sale sessions will appear here when staff open a session."
              />
              <Pagination
                page={meta?.current_page ?? page}
                lastPage={meta?.last_page ?? 1}
                total={meta?.total ?? rows.length}
                totalLabel="sessions"
                onPageChange={setPage}
              />
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
