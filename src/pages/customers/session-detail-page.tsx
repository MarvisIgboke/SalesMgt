import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, FileText, Plus, RotateCcw, X } from 'lucide-react'
import { PageHeader } from '@/components/common/page-header'
import { LoadingState } from '@/components/common/loading-state'
import { ErrorState } from '@/components/common/error-state'
import { EmptyState } from '@/components/common/empty-state'
import { StatusBadge } from '@/components/common/status-badge'
import { CardList, ListCard } from '@/components/common/card-list'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent } from '@/components/ui/card'
import {
  Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { customerSessionApi, type CustomerSessionEligibleItem } from '@/lib/api/endpoints/customer-sessions'
import { SessionDepositPanel } from '@/features/customers/session-deposit-panel'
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
  const [selected, setSelected] = useState<number[]>([])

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
  const eligibleCredits = useQuery({
    queryKey: ['invoice', 'eligible', session?.customer_id],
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
        `"${line.date}","${line.type}","${line.reference}","${line.description}","${line.amount}","${line.running_balance}"`,
      ),
    ]
    saveBlob(new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' }), `${report.report_no}.csv`)
  }

  if (detail.isLoading) return <LoadingState rows={5} />
  if (detail.isError || !detail.data) return <ErrorState error={detail.error} onRetry={() => detail.refetch()} />

  const data = detail.data.data
  const isOpen = data.session.status === 'open'
  const saleItems = data.items.filter((item) => item.transaction_type === 'sale')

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
      />

      <Card>
        <CardContent className="px-0 pt-4">
          <div className="flex items-center justify-between px-4 pb-3">
            <p className="text-sm font-semibold">Grouped transactions</p>
            {isOpen && can('customer_invoice.issue') && saleItems.length > 0 && (
              <Button variant="outline" size="sm" onClick={() => { setSelected([]); setInvoiceOpen(true) }}>
                Issue credit invoice
              </Button>
            )}
          </div>
          {data.items.length === 0 ? (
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
