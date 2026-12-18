import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { ArrowRight, Plus, Users } from 'lucide-react'
import { PageHeader } from '@/components/common/page-header'
import { LoadingState } from '@/components/common/loading-state'
import { ErrorState } from '@/components/common/error-state'
import { EmptyState } from '@/components/common/empty-state'
import { StatusBadge } from '@/components/common/status-badge'
import { CardList, ListCard, LIST_PAGE_SIZE } from '@/components/common/card-list'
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
import { usePermissions } from '@/lib/use-permissions'
import { toast } from '@/components/ui/sonner'
import { ApiError } from '@/lib/api/errors'
import { cn, formatCurrency, formatDateTime, formatNumber } from '@/lib/utils'

export function CustomerSessionsPage() {
  const navigate = useNavigate()
  const { can } = usePermissions()
  const canOperate = can('customer_session.operate')
  const queryClient = useQueryClient()

  const [page, setPage] = useState(1)
  const [status, setStatus] = useState('')
  const [customerId, setCustomerId] = useState('')
  const [open, setOpen] = useState(false)
  const [newCustomer, setNewCustomer] = useState('')
  const [newTitle, setNewTitle] = useState('')
  const [newNotes, setNewNotes] = useState('')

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
      notes: newNotes || undefined,
    }),
    onSuccess: (res) => {
      toast.success('Customer session opened')
      setOpen(false)
      setNewCustomer('')
      setNewTitle('')
      setNewNotes('')
      void queryClient.invalidateQueries({ queryKey: ['customer-sessions'] })
      navigate(`/customers/sessions/${res.data.id}`)
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not open session'),
  })

  const rows = sessions.data?.data ?? []
  const openCount = rows.filter((row) => row.status === 'open').length

  return (
    <div className="animate-fade-in space-y-4">
      <PageHeader
        title="Customer Sessions"
        description="Group every sale and payment for a customer into one reviewable window."
      >
        {canOperate && (
          <Button size="sm" onClick={() => setOpen(true)}>
            <Plus className="h-4 w-4" /> Open session
          </Button>
        )}
      </PageHeader>

      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-3">
        <MiniStat label="Shown" value={formatNumber(sessions.data?.meta?.total ?? rows.length)} />
        <MiniStat label="Open here" value={formatNumber(openCount)} tone="text-success" />
        <MiniStat label="Page size" value={`${LIST_PAGE_SIZE}`} />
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
        </CardContent>
      </Card>

      {sessions.isLoading && <LoadingState rows={4} />}
      {sessions.isError && <ErrorState error={sessions.error} onRetry={() => sessions.refetch()} />}
      {!sessions.isLoading && rows.length === 0 && (
        <EmptyState title="No sessions" description="Open a session to start grouping a customer's transactions." icon={<Users className="h-6 w-6" />} />
      )}

      <CardList>
        {rows.map((session) => (
          <ListCard
            key={session.id}
            title={
              <button
                type="button"
                className="text-left hover:text-primary hover:underline"
                onClick={() => navigate(`/customers/sessions/${session.id}`)}
              >
                {session.title || session.reference}
              </button>
            }
            subtitle={`${session.customer_name ?? 'Customer'} · ${session.reference}`}
            meta={<StatusBadge status={session.status} />}
            fields={[
              { label: 'Branch', value: session.branch_name ?? 'All branches' },
              { label: 'Opened', value: formatDateTime(session.opened_at) },
              { label: 'Transactions', value: formatNumber(session.total_transactions), mono: true },
              { label: 'Net', value: formatCurrency(session.net_position), mono: true },
            ]}
            actions={
              <Button variant="ghost" size="sm" onClick={() => navigate(`/customers/sessions/${session.id}`)}>
                Open <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            }
          />
        ))}
      </CardList>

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

function MiniStat({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="rounded-2xl border border-border bg-surface-elevated p-3.5">
      <p className={cn('font-mono text-[9px] uppercase tracking-wider text-muted-foreground', tone)}>{label}</p>
      <p className={cn('mt-1 font-mono text-sm font-bold', tone ?? 'text-foreground')}>{value}</p>
    </div>
  )
}
