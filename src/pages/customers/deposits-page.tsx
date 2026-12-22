import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import {
  ArrowDownRight,
  ArrowUpRight,
  BookOpen,
  Download,
  MinusCircle,
  Plus,
  ReceiptText,
  RotateCcw,
  Search,
  Wallet,
} from 'lucide-react'
import { PageHeader } from '@/components/common/page-header'
import { CardActions, type CardAction } from '@/components/common/card-actions'
import { LoadingState } from '@/components/common/loading-state'
import { ErrorState } from '@/components/common/error-state'
import { EmptyState } from '@/components/common/empty-state'
import { Pagination } from '@/components/common/pagination'
import { StatusBadge } from '@/components/common/status-badge'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent } from '@/components/ui/card'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import { customerDepositApi, type CustomerDeposit } from '@/lib/api/endpoints/customer-deposits'
import { customersApi } from '@/lib/api/endpoints/customers'
import { customerSessionApi } from '@/lib/api/endpoints/customer-sessions'
import { usePermissions } from '@/lib/use-permissions'
import { toast } from '@/components/ui/sonner'
import { ApiError } from '@/lib/api/errors'
import { cn, formatCurrency, formatDate, formatDateTime, formatNumber, triggerDownload } from '@/lib/utils'

export function CustomerDepositsPage() {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const { can } = usePermissions()
  const canCreate = can('customer_deposit.create')
  const canDeduct = can('customer_deposit.deduct')
  const canRefund = can('customer_deposit.refund')

  const [tab, setTab] = useState('deposits')
  const [page, setPage] = useState(1)
  const [ledgerPage, setLedgerPage] = useState(1)
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('all')
  const [ledgerType, setLedgerType] = useState('all')
  const [createOpen, setCreateOpen] = useState(false)
  const [deducting, setDeducting] = useState<CustomerDeposit | null>(null)
  const [refunding, setRefunding] = useState<CustomerDeposit | null>(null)
  const [ledgerDeposit, setLedgerDeposit] = useState<CustomerDeposit | null>(null)

  const [newCustomer, setNewCustomer] = useState('')
  const [newAmount, setNewAmount] = useState('')
  const [newMethod, setNewMethod] = useState('cash')
  const [newNotes, setNewNotes] = useState('')
  const [deductAmount, setDeductAmount] = useState('')
  const [deductNote, setDeductNote] = useState('')
  const [refundAmount, setRefundAmount] = useState('')
  const [refundNote, setRefundNote] = useState('')

  const reload = () => {
    void queryClient.invalidateQueries({ queryKey: ['customer-deposits'] })
  }

  const summary = useQuery({
    queryKey: ['customer-deposits', 'summary'],
    queryFn: () => customerDepositApi.summary(),
  })
  const deposits = useQuery({
    queryKey: ['customer-deposits', 'list', page, search, status],
    queryFn: () => customerDepositApi.list({
      page, per_page: 15,
      search: search || undefined,
      status: status === 'all' ? undefined : status,
    }),
    placeholderData: (prev) => prev,
  })
  const ledger = useQuery({
    queryKey: ['customer-deposits', 'ledger', ledgerPage, ledgerType, ledgerDeposit?.id],
    queryFn: () => customerDepositApi.ledger({
      page: ledgerPage, per_page: 25,
      customer_deposit_id: ledgerDeposit?.id,
      type: ledgerType === 'all' ? undefined : ledgerType,
    }),
    placeholderData: (prev) => prev,
  })
  const customers = useQuery({
    queryKey: ['customers', 'picker'],
    queryFn: () => customersApi.list({ per_page: 100 }),
    enabled: createOpen,
  })
  const openSessions = useQuery({
    queryKey: ['customer-sessions', 'open'],
    queryFn: () => customerSessionApi.list({ status: 'open', per_page: 100 }),
    enabled: createOpen,
  })

  const create = useMutation({
    mutationFn: () => customerDepositApi.create({
      customer_id: Number(newCustomer),
      amount: Number(newAmount),
      method: newMethod,
      notes: newNotes || undefined,
    }),
    onSuccess: (res) => {
      toast.success(`Deposit ${res.data.reference} recorded and receipt issued.`)
      setCreateOpen(false)
      setNewCustomer(''); setNewAmount(''); setNewNotes('')
      reload()
      setTab('deposits')
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not record deposit'),
  })

  const deduct = useMutation({
    mutationFn: () => customerDepositApi.deduct(deducting!.id, {
      amount: Number(deductAmount),
      description: deductNote || undefined,
    }),
    onSuccess: () => {
      toast.success('Deposit deduction applied.')
      setDeducting(null); setDeductAmount(''); setDeductNote('')
      reload()
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not deduct deposit'),
  })

  const refund = useMutation({
    mutationFn: () => customerDepositApi.refund(refunding!.id, {
      amount: Number(refundAmount),
      description: refundNote || undefined,
    }),
    onSuccess: (res) => {
      toast.success(`Refund receipt ${res.data.receipt_reference} issued.`)
      setRefunding(null); setRefundAmount(''); setRefundNote('')
      reload()
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not refund deposit'),
  })

  const rows = deposits.data?.data ?? []
  const stats = summary.data?.data

  const exportLedger = () => {
    const entries = ledger.data?.data ?? []
    const lines = [
      'DATE,DEPOSIT,CUSTOMER,SESSION,TYPE,AMOUNT,BALANCE AFTER,REFERENCE,DESCRIPTION',
      ...entries.map((row) => [
        row.happened_at ?? '',
        row.deposit_reference ?? '',
        row.customer_name ?? '',
        row.session_reference ?? '',
        row.type,
        row.amount,
        row.balance_after,
        row.reference ?? '',
        row.description ?? '',
      ].map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(',')),
    ]
    triggerDownload(new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' }), 'customer-deposit-ledger.csv')
    toast.success('Deposit ledger exported')
  }

  const headerActions: CardAction[] = [
    { label: 'Print', icon: <ReceiptText className="h-3.5 w-3.5" />, onClick: () => window.print() },
    { label: 'Export ledger', icon: <Download className="h-3.5 w-3.5" />, onClick: exportLedger },
  ]

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Customer Relations"
        title="Customer Deposits"
        description="Prepaid customer funds with dedicated deposit ledger, receipt issuance and session-bound deductions."
      >
        <CardActions actions={headerActions} />
        {canCreate && (
          <Button size="sm" onClick={() => setCreateOpen(true)}>
            <Plus className="h-4 w-4" /> New deposit
          </Button>
        )}
      </PageHeader>

      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <StatCard label="Total Deposited" value={formatCurrency(stats?.total_deposited ?? 0)} icon={ArrowUpRight} tone="text-primary" />
        <StatCard label="Total Deducted" value={formatCurrency(stats?.total_deducted ?? 0)} icon={ArrowDownRight} tone="text-warning" />
        <StatCard label="Available Balance" value={formatCurrency(stats?.available_balance ?? 0)} icon={Wallet} tone="text-success" />
        <StatCard label="Active Deposits" value={formatNumber(stats?.active_deposits ?? 0)} icon={ReceiptText} tone="text-info" />
      </div>

      <Tabs value={tab} onValueChange={setTab}>
        <div className="visible-x-scrollbar overflow-x-auto rounded-xl border border-border bg-surface-elevated px-2 pt-2">
          <TabsList className="w-max min-w-full justify-start">
            <TabsTrigger value="deposits">
              Deposits
              <span className="ml-1.5 rounded-full bg-surface-sunken px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                {formatNumber(deposits.data?.meta.total ?? 0)}
              </span>
            </TabsTrigger>
            <TabsTrigger value="ledger">
              Deposit Ledger
              <span className="ml-1.5 rounded-full bg-surface-sunken px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                {formatNumber(ledger.data?.meta.total ?? 0)}
              </span>
            </TabsTrigger>
          </TabsList>
        </div>

        <TabsContent value="deposits" className="mt-3 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-52 flex-1">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input className="pl-9" value={search} onChange={(e) => { setPage(1); setSearch(e.target.value) }} placeholder="Search deposit ref or customer…" />
            </div>
            <Select value={status} onValueChange={(value) => { setPage(1); setStatus(value) }}>
              <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All statuses</SelectItem>
                <SelectItem value="active">Active</SelectItem>
                <SelectItem value="depleted">Depleted</SelectItem>
                <SelectItem value="closed">Closed</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {deposits.isLoading && <LoadingState rows={4} />}
          {deposits.isError && <ErrorState error={deposits.error} onRetry={() => void deposits.refetch()} />}
          {!deposits.isLoading && rows.length === 0 && (
            <EmptyState title="No deposits" description="Record a deposit while a customer has an open session." icon={<Wallet className="h-6 w-6" />} />
          )}

          <div className="space-y-2.5">
            {rows.map((deposit) => (
              <Card key={deposit.id}>
                <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold text-primary">{deposit.reference}</span>
                      <StatusBadge status={deposit.status} />
                      {deposit.opened_session_reference && (
                        <span className="font-mono text-[10px] text-muted-foreground">Opened in {deposit.opened_session_reference}</span>
                      )}
                    </div>
                    <p className="text-sm font-semibold text-foreground">{deposit.customer_name ?? 'Customer'}</p>
                    <p className="font-mono text-[10px] text-muted-foreground">
                      Deposited {formatCurrency(deposit.amount)} · Deducted {formatCurrency(deposit.total_deducted)} · Refunded {formatCurrency(deposit.total_refunded)} · {formatDate(deposit.created_at)}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="text-right">
                      <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Available</p>
                      <p className="font-mono text-base font-bold text-success">{formatCurrency(deposit.available_balance)}</p>
                    </div>
                    <CardActions
                      actions={[
                        {
                          label: 'Ledger', icon: <BookOpen className="h-3.5 w-3.5" />,
                          onClick: () => { setLedgerDeposit(deposit); setTab('ledger') },
                        },
                        ...(canDeduct && deposit.available_balance > 0 ? [{
                          label: 'Deduct', icon: <MinusCircle className="h-3.5 w-3.5" />,
                          onClick: () => { setDeducting(deposit); setDeductAmount(''); setDeductNote('') },
                        }] : []),
                        ...(canRefund && deposit.available_balance > 0 ? [{
                          label: 'Refund', icon: <RotateCcw className="h-3.5 w-3.5" />,
                          onClick: () => { setRefunding(deposit); setRefundAmount(String(deposit.available_balance)); setRefundNote('') },
                        }] : []),
                        ...(deposit.receipts?.[0] ? [{
                          label: 'Receipt', icon: <ReceiptText className="h-3.5 w-3.5" />,
                          onClick: () => navigate(`/customers/receipts/${deposit.receipts![0].id}`),
                        }] : []),
                      ]}
                    />
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>

          <Pagination
            page={deposits.data?.meta.current_page ?? page}
            lastPage={deposits.data?.meta.last_page ?? 1}
            total={deposits.data?.meta.total}
            totalLabel="deposits"
            isFetching={deposits.isFetching}
            onPageChange={setPage}
          />
        </TabsContent>

        <TabsContent value="ledger" className="mt-3 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            {ledgerDeposit && (
              <Button variant="outline" size="sm" onClick={() => { setLedgerDeposit(null); setLedgerPage(1) }}>
                Deposit {ledgerDeposit.reference} ×
              </Button>
            )}
            <Select value={ledgerType} onValueChange={(value) => { setLedgerPage(1); setLedgerType(value) }}>
              <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All entries</SelectItem>
                <SelectItem value="deposit">Deposits</SelectItem>
                <SelectItem value="deduction">Deductions</SelectItem>
                <SelectItem value="refund">Refunds</SelectItem>
              </SelectContent>
            </Select>
            <span className="ml-auto font-mono text-[10px] text-muted-foreground">
              {formatNumber(ledger.data?.meta.total ?? 0)} entries
            </span>
          </div>

          <div className="overflow-x-auto rounded-xl border border-border bg-surface-elevated">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>When</TableHead>
                  <TableHead>Deposit</TableHead>
                  <TableHead>Customer</TableHead>
                  <TableHead>Session</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Reference</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                  <TableHead className="text-right">Deposit balance</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(ledger.data?.data ?? []).map((entry) => (
                  <TableRow key={entry.id}>
                    <TableCell className="font-mono text-[10px] text-muted-foreground">{formatDateTime(entry.happened_at)}</TableCell>
                    <TableCell className="font-mono text-[10px] text-primary">{entry.deposit_reference ?? '—'}</TableCell>
                    <TableCell className="text-xs">{entry.customer_name ?? '—'}</TableCell>
                    <TableCell className="font-mono text-[10px] text-muted-foreground">{entry.session_reference ?? '—'}</TableCell>
                    <TableCell className="font-mono text-[10px] uppercase">{entry.type}</TableCell>
                    <TableCell className="font-mono text-[10px] text-muted-foreground">{entry.reference ?? '—'}</TableCell>
                    <TableCell className={cn('text-right font-mono text-xs', entry.amount >= 0 ? 'text-success' : 'text-destructive')}>
                      {entry.amount >= 0 ? '+' : ''}{formatCurrency(entry.amount)}
                    </TableCell>
                    <TableCell className="text-right font-mono text-xs font-semibold">{formatCurrency(entry.balance_after)}</TableCell>
                  </TableRow>
                ))}
                {(ledger.data?.data ?? []).length === 0 && (
                  <TableRow><TableCell colSpan={8} className="py-6 text-center text-xs text-muted-foreground">No deposit ledger entries.</TableCell></TableRow>
                )}
              </TableBody>
            </Table>
          </div>

          <Pagination
            page={ledger.data?.meta.current_page ?? ledgerPage}
            lastPage={ledger.data?.meta.last_page ?? 1}
            total={ledger.data?.meta.total}
            totalLabel="entries"
            isFetching={ledger.isFetching}
            onPageChange={setLedgerPage}
          />
        </TabsContent>
      </Tabs>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>New customer deposit</DialogTitle>
            <DialogDescription>
              Requires an open session for the customer. A deposit receipt is issued immediately.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="grid gap-1.5">
              <Label>Customer</Label>
              <Select value={newCustomer} onValueChange={setNewCustomer}>
                <SelectTrigger><SelectValue placeholder="Select customer" /></SelectTrigger>
                <SelectContent>
                  {(customers.data?.data ?? []).map((customer) => (
                    <SelectItem key={customer.id} value={String(customer.id)}>{customer.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {newCustomer && !(openSessions.data?.data ?? []).some((s) => s.customer_id === Number(newCustomer)) && (
                <p className="text-[10px] text-warning">This customer has no open session. Open a session first.</p>
              )}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5">
                <Label>Amount</Label>
                <Input type="number" min="0.01" step="0.01" value={newAmount} onChange={(e) => setNewAmount(e.target.value)} placeholder="0.00" />
              </div>
              <div className="grid gap-1.5">
                <Label>Method</Label>
                <Select value={newMethod} onValueChange={setNewMethod}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="cash">Cash</SelectItem>
                    <SelectItem value="bank_transfer">Bank transfer</SelectItem>
                    <SelectItem value="card">Card</SelectItem>
                    <SelectItem value="online">Online</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid gap-1.5">
              <Label>Notes (optional)</Label>
              <Input value={newNotes} onChange={(e) => setNewNotes(e.target.value)} placeholder="Reason or reference" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button loading={create.isPending} disabled={!newCustomer || Number(newAmount) <= 0} onClick={() => create.mutate()}>
              Record deposit
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={deducting !== null} onOpenChange={(open) => !open && setDeducting(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Deduct from {deducting?.reference}</DialogTitle>
            <DialogDescription>
              Initiate a deduction within an open session for {deducting?.customer_name}. Available: {formatCurrency(deducting?.available_balance ?? 0)}.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="grid gap-1.5">
              <Label>Deduction amount</Label>
              <Input type="number" min="0.01" max={deducting?.available_balance} step="0.01" value={deductAmount} onChange={(e) => setDeductAmount(e.target.value)} />
            </div>
            <div className="grid gap-1.5">
              <Label>Description (optional)</Label>
              <Input value={deductNote} onChange={(e) => setDeductNote(e.target.value)} placeholder="e.g. Applied to POS sale" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeducting(null)}>Cancel</Button>
            <Button loading={deduct.isPending} disabled={Number(deductAmount) <= 0 || Number(deductAmount) > (deducting?.available_balance ?? 0)} onClick={() => deduct.mutate()}>
              Apply deduction
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={refunding !== null} onOpenChange={(open) => !open && setRefunding(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Refund {refunding?.reference}</DialogTitle>
            <DialogDescription>Returns funds to the customer and issues a refund receipt.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="grid gap-1.5">
              <Label>Refund amount</Label>
              <Input type="number" min="0.01" max={refunding?.available_balance} step="0.01" value={refundAmount} onChange={(e) => setRefundAmount(e.target.value)} />
            </div>
            <div className="grid gap-1.5">
              <Label>Description (optional)</Label>
              <Input value={refundNote} onChange={(e) => setRefundNote(e.target.value)} placeholder="e.g. Unused deposit returned" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRefunding(null)}>Cancel</Button>
            <Button loading={refund.isPending} disabled={Number(refundAmount) <= 0 || Number(refundAmount) > (refunding?.available_balance ?? 0)} onClick={() => refund.mutate()}>
              Issue refund receipt
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function StatCard({ label, value, icon: Icon, tone }: { label: string; value: string; icon: typeof Wallet; tone: string }) {
  return (
    <div className="rounded-2xl border border-border bg-surface-elevated p-4">
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">{label}</span>
        <Icon className={cn('h-4 w-4', tone)} />
      </div>
      <p className={cn('mt-2 font-mono text-xl font-bold', tone)}>{value}</p>
    </div>
  )
}
