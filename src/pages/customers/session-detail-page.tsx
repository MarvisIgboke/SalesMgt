import { useState, type ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useParams } from 'react-router-dom'
import { Activity, ArrowDownRight, ArrowLeft, ArrowUpRight, BookOpen, FileText, Plus, RotateCcw, X } from 'lucide-react'
import { PageHeader } from '@/components/common/page-header'
import { LoadingState } from '@/components/common/loading-state'
import { ErrorState } from '@/components/common/error-state'
import { EmptyState } from '@/components/common/empty-state'
import { StatusBadge } from '@/components/common/status-badge'
import { ViewSwitch } from '@/components/common/view-switch'
import { CardList, ListCard } from '@/components/common/card-list'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { SessionTransactionsTable, SessionLedgerTable, type SessionLedgerRow } from '@/features/customers/session-tables'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent } from '@/components/ui/card'
import {
  Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { customerSessionApi, type CustomerSessionEligibleItem } from '@/lib/api/endpoints/customer-sessions'
import { customerRecordsApi, type CustomerRefundRecord } from '@/lib/api/endpoints/customer-records'
import { customerDepositApi } from '@/lib/api/endpoints/customer-deposits'
import { SessionDepositPanel } from '@/features/customers/session-deposit-panel'
import { NewDebitCustomerDialog } from '@/features/customers/new-debit-customer-dialog'
import { customerInvoiceApi } from '@/lib/api/endpoints/customer-invoices'
import { usePermissions } from '@/lib/use-permissions'
import { toast } from '@/components/ui/sonner'
import { ApiError } from '@/lib/api/errors'
import { cn, formatCurrency, formatDateTime, formatNumber, saveBlob } from '@/lib/utils'

export function CustomerSessionDetailPage() {
  const { id } = useParams()
  const sessionId = Number(id)
  const navigate = useNavigate()
  const { can } = usePermissions()
  const canOperate = can('customer_session.operate')
  const canClose = can('customer_session.close')
  const canReopen = can('customer_session.reopen')
  const queryClient = useQueryClient()

  const [attachOpen, setAttachOpen] = useState(false)
  const [closeOpen, setCloseOpen] = useState(false)
  const [closeNotes, setCloseNotes] = useState('')
  const [invoiceOpen, setInvoiceOpen] = useState(false)
  const [debitOpen, setDebitOpen] = useState(false)
  const [selected, setSelected] = useState<number[]>([])
  const [tab, setTab] = useState<'transactions' | 'ledger'>('transactions')
  const [viewMode, setViewMode] = useState<'cards' | 'table'>('cards')
  const [refundsOpen, setRefundsOpen] = useState(false)

  const detail = useQuery({
    queryKey: ['customer-session', sessionId],
    queryFn: () => customerSessionApi.get(sessionId),
    refetchInterval: 20_000,
  })
  const eligible = useQuery({
    queryKey: ['customer-session', sessionId, 'eligible'],
    queryFn: () => customerSessionApi.eligibleItems(sessionId),
    enabled: attachOpen,
  })
  const session = detail.data?.data.session
  const refundsQuery = useQuery({
    queryKey: ['customer-records', 'refunds', session?.customer_id],
    queryFn: () => customerRecordsApi.refunds({ customer_id: session?.customer_id, per_page: 500 }),
    enabled: refundsOpen && !!session?.customer_id,
  })
  const depositsQuery = useQuery({
    queryKey: ['customer-deposits', 'session-ledger', session?.customer_id],
    queryFn: () => customerDepositApi.list({ customer_id: session?.customer_id, per_page: 500 }),
    enabled: !!session?.customer_id,
  })
  const eligibleCredits = useQuery({
    queryKey: ['customer-invoices', 'eligible', session?.customer_id],
    queryFn: () => customerInvoiceApi.eligibleCredits(session!.customer_id),
    enabled: invoiceOpen && !!session,
  })
  const sessionSaleIds = new Set(
    (detail.data?.data.items ?? [])
      .filter((item) => item.transaction_type === 'sale')
      .map((item) => item.source_id),
  )
  const creditItems = (eligibleCredits.data?.data ?? [])
    .filter((item) => sessionSaleIds.has(item.id))
  const selectedTotal = creditItems
    .filter((item) => selected.includes(item.source_id ?? item.id))
    .reduce((sum, item) => sum + Number(item.amount ?? 0), 0)

  const reload = () => {
    void queryClient.invalidateQueries({ queryKey: ['customer-session', sessionId] })
    void queryClient.invalidateQueries({ queryKey: ['customer-invoices'] })
    void queryClient.invalidateQueries({ queryKey: ['customer-records'] })
    void queryClient.invalidateQueries({ queryKey: ['customer-ledger'] })
  }

  const attach = useMutation({
    mutationFn: (item: CustomerSessionEligibleItem) => customerSessionApi.attach(sessionId, {
      source_type: item.source_type!, source_id: item.source_id!,
    }),
    onSuccess: () => { toast.success('Transaction grouped'); setAttachOpen(false); reload() },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not attach item'),
  })
  const detach = useMutation({
    mutationFn: (itemId: number) => customerSessionApi.detach(sessionId, itemId),
    onSuccess: () => { toast.success('Transaction removed'); reload() },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not remove item'),
  })
  const close = useMutation({
    mutationFn: () => customerSessionApi.close(sessionId, closeNotes || undefined),
    onSuccess: () => { toast.success('Session closed — report generated'); setCloseOpen(false); reload() },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not close session'),
  })
  const reopen = useMutation({
    mutationFn: () => customerSessionApi.reopen(sessionId),
    onSuccess: () => { toast.success('Session reopened'); reload() },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not reopen session'),
  })
  const invoice = useMutation({
    mutationFn: () => customerInvoiceApi.create({
      customer_id: session?.customer_id ?? 0,
      customer_session_id: sessionId,
      items: selected.map((saleId) => ({ source_type: 'sale', source_id: saleId })),
    }),
    onSuccess: (res) => {
      toast.success('Credit invoice issued')
      setInvoiceOpen(false); setSelected([]); reload()
      navigate(`/customers/invoices/${res.data.id}`)
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not issue invoice'),
  })
  const toggleCredit = (item: CustomerSessionEligibleItem) => {
    const id = item.source_id ?? item.id
    setSelected((prev) => prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id])
  }

  const csvCell = (value: unknown) => `"${String(value ?? '').replace(/"/g, '""')}"`
  const exportReport = () => {
    const report = data?.report
    if (!report) return
    const lines = [
      'CUSTOMER SESSION REPORT',
      `${report.report_no} · Revision ${report.revision}`,
      `Customer: ${report.snapshot.customer?.name ?? ''}`,
      `Period: ${report.period_from ?? ''} → ${report.period_to ?? ''}`,
      '',
      `Transactions: ${report.total_transactions}`,
      `Sales: ${formatCurrency(report.total_sales)}`,
      `Credit: ${formatCurrency(report.total_credit)}`,
      `Payments: ${formatCurrency(report.total_payments)}`,
      `Net position: ${formatCurrency(report.net_position)}`,
      `Closing balance: ${formatCurrency(report.closing_balance)}`,
      '',
      'DATE,TYPE,REFERENCE,DESCRIPTION,AMOUNT,RUNNING',
      ...(report.snapshot.lines ?? []).map((line) =>
        [line.date, line.type, line.reference, line.description, line.amount, line.running_balance].map(csvCell).join(','),
      ),
    ]
    saveBlob(new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' }), `${report.report_no}.csv`)
  }

  if (detail.isLoading) return <LoadingState rows={5} />
  if (detail.isError || !detail.data) return <ErrorState error={detail.error} onRetry={() => detail.refetch()} />

  const data = detail.data.data
  const isOpen = data.session.status === 'open'
  const saleItems = data.items.filter((item) => item.transaction_type === 'sale')

  const depositSessionItems = (depositsQuery.data?.data ?? [])
    .filter((d) => (d.opened_session_id ?? (d as unknown as { customer_session_id?: number | null }).customer_session_id ?? null) === sessionId)
    .filter((d) => !data.items.some((item) => (item.source_type as string) === 'deposit' && item.source_id === d.id))
    .map((d) => ({
      id: -d.id,
      source_type: 'deposit',
      source_id: d.id,
      source_reference: d.reference,
      description: d.notes || 'Deposit received',
      transaction_type: 'deposit',
      amount: Number(d.amount ?? 0),
      attached_at: d.created_at ?? null,
      attached_by_name: null,
    }))

  const sessionLedgerRows = [...data.items, ...depositSessionItems]
    .sort((a, b) => {
      const da = a.attached_at ? new Date(a.attached_at).getTime() : 0
      const db = b.attached_at ? new Date(b.attached_at).getTime() : 0
      return da - db || a.id - b.id
    })
    .reduce<SessionLedgerRow[]>((acc, item) => {
      const amount = Math.abs(Number(item.amount ?? 0))
      const type = (item.transaction_type || item.source_type || '').toLowerCase()
      const isDebit = ['sale', 'refund', 'debit_customer', 'manual_charge', 'charge', 'deposit_refund'].includes(type) || (type === '' && Number(item.amount) >= 0)
      const debit = isDebit ? amount : 0
      const credit = isDebit ? 0 : amount
      const prev = acc.length > 0 ? acc[acc.length - 1].balance : 0
      // Convention: Credit - Debit; negative = Receivable, positive = Deposits
      const balance = Math.round((prev - debit + credit) * 100) / 100
      acc.push({
        id: item.id,
        date: item.attached_at ?? data.session.opened_at,
        description: item.source_reference ?? item.description ?? item.source_type,
        debit,
        credit,
        balance,
        type: item.transaction_type || item.source_type,
      })
      return acc
    }, [])

  return (
    <div className="animate-fade-in space-y-4">
      <PageHeader
        title={data.session.title || data.session.reference}
        description={`${data.session.customer_name ?? 'Customer'} · ${data.session.reference}`}
      >
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={data.session.status} />
          <Button variant="outline" size="sm" onClick={() => navigate('/customers/sessions')}>
            <ArrowLeft className="h-4 w-4" /> Back
          </Button>
          {can('sales.refund') && (
            <Button variant="outline" size="sm" onClick={() => setRefundsOpen(true)}>
              <RotateCcw className="h-4 w-4" /> Debit history
            </Button>
          )}
          {can('sales.refund') && (
            <Button size="sm" onClick={() => setDebitOpen(true)}>
              <Plus className="h-4 w-4" /> New debit
            </Button>
          )}
          {isOpen && canOperate && <Button size="sm" onClick={() => setAttachOpen(true)}><Plus className="h-4 w-4" /> Attach</Button>}
          {isOpen && canClose && <Button size="sm" variant="secondary" onClick={() => setCloseOpen(true)}>Close session</Button>}
          {!isOpen && canReopen && <Button size="sm" variant="outline" onClick={() => reopen.mutate()} loading={reopen.isPending}><RotateCcw className="h-4 w-4" /> Reopen</Button>}
        </div>
      </PageHeader>

      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-5">
        <Stat label="Transactions" value={formatNumber(data.totals.transactions)} />
        <Stat label="Sales" value={formatCurrency(data.totals.sales)} tone="text-primary" />
        <Stat label="Credit" value={formatCurrency(data.totals.credit)} tone="text-warning" />
        <Stat label="Payments" value={formatCurrency(data.totals.payments)} tone="text-success" />
        <Stat label="Net" value={formatCurrency(data.totals.net)} tone="text-info" />
      </div>

      {data.report && (
        <Card className="border-primary/30 bg-primary/5">
          <CardContent className="flex flex-wrap items-center justify-between gap-3 pt-4">
            <div>
              <p className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
                <FileText className="h-4 w-4 text-primary" /> Session report · {data.report.report_no}
              </p>
              <p className="mt-1 font-mono text-[10px] text-muted-foreground">
                Revision {data.report.revision} · Generated {formatDateTime(data.report.generated_at ?? data.session.opened_at)}
              </p>
            </div>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={exportReport}>Export CSV</Button>
              <Button variant="outline" size="sm" onClick={() => navigate(`/customers/invoices?customer_id=${data.session.customer_id}`)}>
                Invoices
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      <SessionDepositPanel
        sessionId={sessionId}
        customerId={data.session.customer_id}
        branchId={data.session.branch_id}
        isOpen={isOpen}
        viewMode={viewMode}
      />

      <Tabs value={tab} onValueChange={(v) => setTab(v as 'transactions' | 'ledger')} activationMode="manual" className="space-y-3">
        <TabsList>
          <TabsTrigger value="transactions">Transactions</TabsTrigger>
          <TabsTrigger value="ledger">Ledger</TabsTrigger>
        </TabsList>
        <TabsContent value="transactions">
          <Card className="overflow-hidden border-primary/20 shadow-[0_18px_50px_-30px_rgba(0,0,0,0.45)]">
            <div className="h-1 bg-gradient-to-r from-primary via-info to-success" />
            <CardContent className="space-y-5 p-5">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex items-center gap-3.5">
                  <div className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-primary/12 text-primary ring-1 ring-primary/20">
                    <FileText className="h-5 w-5" />
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-base font-semibold tracking-tight text-foreground">Session transactions</h2>
                      <span className="rounded-full bg-primary/10 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-primary">
                        {formatNumber(data.items.length)} items
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">Grouped sales, deposits, payments and refunds in this session</p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-4">
                  <div className="text-right">
                    <p className="font-mono text-[9px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">Net balance</p>
                    <p className={cn('mt-0.5 font-mono text-2xl font-extrabold tracking-tight', (data.totals.net_balance ?? -data.totals.net) < 0 ? 'text-warning' : 'text-success')}>
                      {formatCurrency(data.totals.net_balance ?? -data.totals.net)}
                    </p>
                  </div>
                  {isOpen && can('customer_invoice.issue') && saleItems.length > 0 && (
                    <Button variant="outline" size="sm" onClick={() => { setSelected([]); setInvoiceOpen(true) }}>
                      Issue credit invoice
                    </Button>
                  )}
                  <ViewSwitch value={viewMode} onChange={setViewMode} />
                </div>
              </div>

              <div className="grid grid-cols-3 divide-x divide-border/70 rounded-2xl border border-border/70 bg-surface-sunken/70 px-4 py-3">
                <MiniMetric label="Total sales" value={formatCurrency(data.totals.sales)} tone="text-warning" icon={<ArrowUpRight className="h-3.5 w-3.5 text-warning" />} />
                <MiniMetric label="Total payments" value={formatCurrency(data.totals.payments)} tone="text-success" icon={<ArrowDownRight className="h-3.5 w-3.5 text-success" />} />
                <MiniMetric label="Transactions" value={formatNumber(data.items.length)} tone="text-foreground" icon={<Activity className="h-3.5 w-3.5 text-primary" />} />
              </div>

              <div className="flex items-center justify-between">
                <p className="text-sm font-semibold">Grouped transactions</p>
              </div>
          {viewMode === 'table' ? (
            <SessionTransactionsTable
              rows={data.items}
              canRemove={isOpen && canOperate}
              onRemove={(itemId) => detach.mutate(itemId)}
            />
          ) : data.items.length === 0 ? (
            <EmptyState title="No transactions yet" description="Attach a sale or payment to this session." />
          ) : (
            <CardList>
              {data.items.map((item) => (
                <ListCard
                  key={item.id}
                  title={item.source_reference ?? item.description ?? item.source_type}
                  subtitle={`${item.transaction_type} · ${formatDateTime(item.attached_at ?? data.session.opened_at)}`}
                  meta={<Badge variant={item.amount >= 0 ? 'default' : 'success'}>{formatCurrency(item.amount)}</Badge>}
                  fields={[
                    { label: 'Type', value: item.source_type },
                    { label: 'Attached by', value: item.attached_by_name ?? 'System' },
                  ]}
                  actions={isOpen && canOperate ? (
                    <Button variant="ghost" size="sm" onClick={() => detach.mutate(item.id)} loading={detach.isPending}>
                      <X className="h-3.5 w-3.5" /> Remove
                    </Button>
                  ) : undefined}
                />
              ))}
            </CardList>
          )}
            </CardContent>
          </Card>
        </TabsContent>
        <TabsContent value="ledger">
          <Card className="overflow-hidden border-primary/20 shadow-[0_18px_50px_-30px_rgba(0,0,0,0.45)]">
            <div className="h-1 bg-gradient-to-r from-primary via-info to-success" />
            <CardContent className="space-y-5 p-5">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex items-center gap-3.5">
                  <div className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-primary/12 text-primary ring-1 ring-primary/20">
                    <BookOpen className="h-5 w-5" />
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-base font-semibold tracking-tight text-foreground">Session ledger</h2>
                      <span className="rounded-full bg-primary/10 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-primary">
                        {formatNumber(sessionLedgerRows.length)} entries
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">Sales/Refunds as Debit (Dr) · Deposits/Payments as Credit (Cr)</p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-4">
                  <div className="text-right">
                    <p className="font-mono text-[9px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">Closing balance</p>
                    <p className={cn('mt-0.5 font-mono text-2xl font-extrabold tracking-tight', (sessionLedgerRows.at(-1)?.balance ?? 0) < 0 ? 'text-warning' : 'text-success')}>
                      {formatCurrency(sessionLedgerRows.at(-1)?.balance ?? 0)}
                    </p>
                  </div>
                  <ViewSwitch value={viewMode} onChange={setViewMode} />
                </div>
              </div>

              <div className="grid grid-cols-3 divide-x divide-border/70 rounded-2xl border border-border/70 bg-surface-sunken/70 px-4 py-3">
                <MiniMetric label="Total Debit" value={formatCurrency(sessionLedgerRows.reduce((s, r) => s + r.debit, 0))} tone="text-warning" icon={<ArrowUpRight className="h-3.5 w-3.5 text-warning" />} />
                <MiniMetric label="Total Credit" value={formatCurrency(sessionLedgerRows.reduce((s, r) => s + r.credit, 0))} tone="text-success" icon={<ArrowDownRight className="h-3.5 w-3.5 text-success" />} />
                <MiniMetric label="Entries" value={formatNumber(sessionLedgerRows.length)} tone="text-foreground" icon={<Activity className="h-3.5 w-3.5 text-primary" />} />
              </div>
          {sessionLedgerRows.length === 0 ? (
            <EmptyState title="No ledger entries" description="Grouped transactions for this session will appear here as ledger entries." />
          ) : viewMode === 'table' ? (
            <SessionLedgerTable rows={sessionLedgerRows} />
          ) : (
            <CardList>
              {sessionLedgerRows.map((row) => (
                <ListCard
                  key={row.id}
                  title={row.description}
                  subtitle={`${row.type} · ${formatDateTime(row.date)}`}
                  meta={<Badge variant={row.debit > 0 ? 'warning' : 'success'}>{row.debit > 0 ? 'Debit' : 'Credit'}</Badge>}
                  fields={[
                    { label: 'Debit', value: row.debit > 0 ? formatCurrency(row.debit) : '—', mono: true },
                    { label: 'Credit', value: row.credit > 0 ? formatCurrency(row.credit) : '—', mono: true },
                    { label: 'Balance', value: formatCurrency(row.balance), mono: true },
                  ]}
                />
              ))}
            </CardList>
          )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <Dialog open={attachOpen} onOpenChange={setAttachOpen}>
        <DialogContent className="max-h-[80vh] max-w-lg overflow-y-auto">
          <DialogHeader><DialogTitle>Attach a transaction</DialogTitle></DialogHeader>
          {eligible.isLoading && <LoadingState rows={3} />}
          <div className="space-y-2">
            {(eligible.data?.data ?? []).map((item, index) => (
              <button
                key={`${item.source_type}-${item.source_id}-${index}`}
                type="button"
                onClick={() => attach.mutate(item)}
                className="flex w-full items-center justify-between gap-3 rounded-xl border border-border/70 bg-surface p-3 text-left transition-colors hover:border-primary/50"
              >
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium">{item.reference}</span>
                  <span className="block font-mono text-[10px] text-muted-foreground">{item.source_type} · {item.description}</span>
                </span>
                <span className={cn('shrink-0 font-mono text-sm font-bold', item.amount >= 0 ? 'text-foreground' : 'text-success')}>
                  {formatCurrency(item.amount)}
                </span>
              </button>
            ))}
            {eligible.data?.data.length === 0 && <p className="text-sm text-muted-foreground">No ungrouped transactions for this customer.</p>}
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={closeOpen} onOpenChange={setCloseOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>Close customer session</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">This freezes the session report. No further transactions can be attached.</p>
          <div className="grid gap-1.5">
            <Label>Notes (optional)</Label>
            <Input value={closeNotes} onChange={(e) => setCloseNotes(e.target.value)} placeholder="Closing remark" />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCloseOpen(false)}>Cancel</Button>
            <Button loading={close.isPending} onClick={() => close.mutate()}>Close &amp; generate report</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={invoiceOpen} onOpenChange={setInvoiceOpen}>
        <DialogContent className="max-h-[85vh] max-w-xl overflow-y-auto">
          <DialogHeader><DialogTitle>Issue credit invoice</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">Select outstanding credit sales from this session to invoice.</p>
          {eligibleCredits.isLoading && <LoadingState rows={3} />}
          <div className="space-y-2">
            {creditItems.length > 0 && (
              <div className="flex justify-end">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setSelected(selected.length === creditItems.length ? [] : creditItems.map((item) => item.source_id ?? item.id))}
                >
                  {selected.length === creditItems.length ? 'Clear selection' : 'Select all'}
                </Button>
              </div>
            )}
            {creditItems.map((item) => {
              const id = item.source_id ?? item.id
              const checked = selected.includes(id)
              return (
                <label
                  key={id}
                  className={`flex cursor-pointer items-center justify-between gap-3 rounded-xl border p-3 text-sm ${checked ? 'border-primary bg-primary/10' : 'border-border bg-surface'}`}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <input type="checkbox" checked={checked} onChange={() => toggleCredit(item)} className="accent-primary" />
                    <span className="min-w-0">
                      <span className="block truncate font-mono text-xs">{item.reference}</span>
                      <span className="block truncate text-[10px] text-muted-foreground">{item.description}</span>
                    </span>
                  </span>
                  <span className="shrink-0 font-mono text-xs font-semibold">{formatCurrency(item.amount)}</span>
                </label>
              )
            })}
            {!eligibleCredits.isLoading && creditItems.length === 0 && (
              <p className="rounded-xl border border-dashed border-border p-4 text-center text-sm text-muted-foreground">
                No outstanding credit sales in this session. Only unpaid credit sales can be invoiced.
              </p>
            )}
          </div>
          <p className="text-right font-mono text-sm font-bold">Selected: {formatCurrency(selectedTotal)} · {selected.length} items</p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setInvoiceOpen(false)}>Cancel</Button>
            <Button loading={invoice.isPending} disabled={selected.length === 0} onClick={() => invoice.mutate()}>
              Issue invoice
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={refundsOpen} onOpenChange={setRefundsOpen}>
        <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
          <DialogHeader><DialogTitle>Debit Customer</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">Debit Customer transactions (Refund to Customer / Charge Customer) for {data.session.customer_name ?? 'this customer'}.</p>
          {refundsQuery.isLoading && <LoadingState rows={3} />}
          {refundsQuery.isError && <ErrorState error={refundsQuery.error} onRetry={() => refundsQuery.refetch()} />}
          {!refundsQuery.isLoading && (refundsQuery.data?.data ?? []).length === 0 && (
            <EmptyState title="No Debit Customer transactions" description="No requests recorded for this customer." icon={<RotateCcw className="h-6 w-6" />} />
          )}
          <div className="space-y-2">
            {(refundsQuery.data?.data ?? []).map((refund: CustomerRefundRecord) => (
              <div key={refund.id} className="flex items-center justify-between gap-3 rounded-xl border border-border/70 bg-surface p-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold">
                    {refund.reference} <Badge variant="outline">{refund.type === 'charge_customer' ? 'Charge Customer' : 'Refund to Customer'}</Badge>
                  </p>
                  <p className="font-mono text-[10px] text-muted-foreground">
                    {refund.sale_reference ?? `Sale #${refund.sale_id}`} · {refund.reason ?? '—'} · {formatDateTime(refund.created_at)}
                  </p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="font-mono text-sm font-bold">{formatCurrency(refund.total)}</p>
                  <StatusBadge status={refund.status} />
                </div>
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      <NewDebitCustomerDialog
        open={debitOpen}
        onOpenChange={setDebitOpen}
        defaultCustomerId={String(data.session.customer_id)}
        defaultSessionId={sessionId}
        onSaved={reload}
      />
    </div>
  )
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="rounded-2xl border border-border bg-surface-elevated p-3.5">
      <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className={cn('mt-1 font-mono text-sm font-bold', tone ?? 'text-foreground')}>{value}</p>
    </div>
  )
}

function MiniMetric({
  label,
  value,
  tone,
  icon,
}: {
  label: string
  value: string
  tone: string
  icon: ReactNode
}) {
  return (
    <div className="flex items-center justify-center gap-2 px-2">
      {icon}
      <div className="min-w-0 text-center">
        <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">{label}</p>
        <p className={cn('mt-0.5 truncate font-mono text-sm font-bold', tone)}>{value}</p>
      </div>
    </div>
  )
}
