import { useState, type ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import {
  ArrowDownRight,
  ArrowUpRight,
  Banknote,
  BookOpen,
  Building2,
  Clock3,
  CreditCard,
  Globe,
  MinusCircle,
  Plus,
  ReceiptText,
  RotateCcw,
  Wallet,
} from 'lucide-react'
import { CardActions, type CardAction } from '@/components/common/card-actions'
import { EmptyState } from '@/components/common/empty-state'
import { LoadingState } from '@/components/common/loading-state'
import { StatusBadge } from '@/components/common/status-badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import {
  customerDepositApi,
  type CustomerDeposit,
} from '@/lib/api/endpoints/customer-deposits'
import { usePermissions } from '@/lib/use-permissions'
import { toast } from '@/components/ui/sonner'
import { ApiError } from '@/lib/api/errors'
import { cn, formatCurrency, formatDate, formatDateTime, formatNumber } from '@/lib/utils'

interface Props {
  sessionId: number
  customerId: number
  branchId?: number | null
  isOpen: boolean
}

export function SessionDepositPanel({ sessionId, customerId, branchId, isOpen }: Props) {
  const { can } = usePermissions()
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const canView = can('customer_deposit.view')
  const canCreate = can('customer_deposit.create')
  const canDeduct = can('customer_deposit.deduct')
  const canRefund = can('customer_deposit.refund')

  const [createOpen, setCreateOpen] = useState(false)
  const [deducting, setDeducting] = useState<CustomerDeposit | null>(null)
  const [refunding, setRefunding] = useState<CustomerDeposit | null>(null)
  const [amount, setAmount] = useState('')
  const [method, setMethod] = useState('cash')
  const [description, setDescription] = useState('')

  const panelKey = ['customer-session', sessionId, 'deposits']
  const deposits = useQuery({
    queryKey: [...panelKey, 'active'],
    queryFn: () => customerDepositApi.list({ customer_id: customerId, status: 'active', per_page: 50 }),
    enabled: canView,
  })
  const ledger = useQuery({
    queryKey: [...panelKey, 'ledger'],
    queryFn: () => customerDepositApi.ledger({ customer_session_id: sessionId, per_page: 10 }),
    enabled: canView,
  })

  const reload = () => {
    void queryClient.invalidateQueries({ queryKey: panelKey })
    void queryClient.invalidateQueries({ queryKey: ['customer-deposits'] })
    void queryClient.invalidateQueries({ queryKey: ['customer-session', sessionId] })
  }

  const create = useMutation({
    mutationFn: () => customerDepositApi.create({
      customer_id: customerId,
      branch_id: branchId ?? undefined,
      customer_session_id: sessionId,
      amount: Number(amount),
      method,
      notes: description || undefined,
    }),
    onSuccess: (res) => {
      toast.success(`Deposit ${res.data.reference} recorded and receipt issued.`)
      setCreateOpen(false); setAmount(''); setDescription('')
      reload()
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not record deposit'),
  })

  const deduct = useMutation({
    mutationFn: () => customerDepositApi.deduct(deducting!.id, {
      amount: Number(amount),
      customer_session_id: sessionId,
      description: description || undefined,
    }),
    onSuccess: () => {
      toast.success('Deposit deduction applied to this session.')
      setDeducting(null); setAmount(''); setDescription('')
      reload()
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not deduct deposit'),
  })

  const refund = useMutation({
    mutationFn: () => customerDepositApi.refund(refunding!.id, {
      amount: Number(amount),
      customer_session_id: sessionId,
      description: description || undefined,
    }),
    onSuccess: (res) => {
      toast.success(`Refund receipt ${res.data.receipt_reference} issued.`)
      setRefunding(null); setAmount(''); setDescription('')
      reload()
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not refund deposit'),
  })

  if (! canView) return null

  const rows = deposits.data?.data ?? []
  const entries = ledger.data?.data ?? []
  const available = rows.reduce((sum, row) => sum + Number(row.available_balance ?? 0), 0)

  const totalDeposited = rows.reduce((sum, row) => sum + Number(row.amount ?? 0), 0)
  const totalDeducted = rows.reduce((sum, row) => sum + Number(row.total_deducted ?? 0), 0)
  const totalRefunded = rows.reduce((sum, row) => sum + Number(row.total_refunded ?? 0), 0)

  return (
    <div className="space-y-4">
      <Card className="overflow-hidden border-primary/20 shadow-[0_18px_50px_-30px_rgba(0,0,0,0.45)]">
        <div className="h-1 bg-gradient-to-r from-primary via-info to-success" />
        <CardContent className="space-y-5 p-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <div className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-primary/12 text-primary ring-1 ring-primary/20">
                <Wallet className="h-5 w-5" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-base font-semibold tracking-tight text-foreground">Customer deposits</h2>
                  <span className="rounded-full bg-primary/10 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-primary">
                    {formatNumber(rows.length)} active
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-muted-foreground">Prepaid wallet · entries pinned to this session</p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-4">
              <div className="text-right">
                <p className="font-mono text-[9px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">Available balance</p>
                <p className="mt-0.5 font-mono text-2xl font-extrabold tracking-tight text-success">{formatCurrency(available)}</p>
              </div>
              {isOpen && canCreate && (
                <Button size="sm" className="shadow-sm" onClick={() => { setAmount(''); setMethod('cash'); setDescription(''); setCreateOpen(true) }}>
                  <Plus className="h-4 w-4" /> Record deposit
                </Button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-3 divide-x divide-border/70 rounded-2xl border border-border/70 bg-surface-sunken/70 px-4 py-3">
            <MiniMetric label="Total deposited" value={formatCurrency(totalDeposited)} tone="text-foreground" icon={<ArrowUpRight className="h-3.5 w-3.5 text-success" />} />
            <MiniMetric label="Total deducted" value={formatCurrency(totalDeducted)} tone="text-warning" icon={<ArrowDownRight className="h-3.5 w-3.5 text-warning" />} />
            <MiniMetric label="Total refunded" value={formatCurrency(totalRefunded)} tone="text-muted-foreground" icon={<RotateCcw className="h-3.5 w-3.5 text-muted-foreground" />} />
          </div>

          {deposits.isLoading ? (
            <LoadingState rows={2} />
          ) : rows.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border bg-surface-sunken/40 py-6">
              <EmptyState
                title="No active deposits"
                description={isOpen ? 'Record prepaid funds for this customer; a receipt is issued immediately.' : 'Open the session to record or deduct deposits.'}
                icon={<Wallet className="h-6 w-6" />}
              />
            </div>
          ) : (
            <div className="grid gap-3.5 md:grid-cols-2">
              {rows.map((deposit) => {
                const actions: CardAction[] = []
                if (isOpen && canDeduct && deposit.available_balance > 0) {
                  actions.push({
                    label: 'Deduct', icon: <MinusCircle className="h-3.5 w-3.5" />,
                    onClick: () => { setDeducting(deposit); setAmount(''); setDescription('') },
                  })
                }
                if (isOpen && canRefund && deposit.available_balance > 0) {
                  actions.push({
                    label: 'Refund', icon: <RotateCcw className="h-3.5 w-3.5" />,
                    onClick: () => { setRefunding(deposit); setAmount(String(deposit.available_balance)); setDescription('') },
                  })
                }
                if (deposit.receipts?.[0]) {
                  actions.push({
                    label: 'Receipt', icon: <ReceiptText className="h-3.5 w-3.5" />,
                    onClick: () => navigate(`/customers/receipts/${deposit.receipts![0].id}`),
                  })
                }
                const base = Math.max(Number(deposit.amount ?? 0), 0.01)
                const deductedPct = Math.min(100, (Number(deposit.total_deducted ?? 0) / base) * 100)
                const refundedPct = Math.min(100 - deductedPct, (Number(deposit.total_refunded ?? 0) / base) * 100)
                const method = METHOD_META[(deposit.method ?? '').toLowerCase()] ?? METHOD_META.cash

                return (
                  <div
                    key={deposit.id}
                    className="group flex flex-col rounded-2xl border border-border/80 bg-surface-elevated p-4 shadow-[0_10px_30px_-20px_rgba(0,0,0,0.4)] transition-colors hover:border-primary/40"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="font-mono text-xs font-bold tracking-tight text-primary">{deposit.reference}</span>
                        <StatusBadge status={deposit.status} />
                      </div>
                      <span className="inline-flex items-center gap-1.5 rounded-lg bg-surface-sunken px-2 py-1 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                        <method.icon className="h-3.5 w-3.5 text-primary" /> {method.label}
                      </span>
                    </div>

                    <div className="mt-4 flex items-end justify-between gap-3">
                      <div>
                        <p className="font-mono text-[9px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">Available</p>
                        <p className="mt-1 font-mono text-xl font-extrabold tracking-tight text-success">{formatCurrency(deposit.available_balance)}</p>
                      </div>
                      <span className="inline-flex items-center gap-1 font-mono text-[10px] text-muted-foreground">
                        <Clock3 className="h-3 w-3" /> {formatDate(deposit.created_at)}
                      </span>
                    </div>

                    <div className="mt-3 flex h-1.5 w-full overflow-hidden rounded-full bg-surface-sunken" title="Deposit utilisation">
                      <div className="bg-warning transition-all" style={{ width: `${deductedPct}%` }} />
                      <div className="bg-info/70 transition-all" style={{ width: `${refundedPct}%` }} />
                      <div className="flex-1 bg-success/80" />
                    </div>

                    <dl className="mt-3 grid grid-cols-3 gap-2 rounded-xl border border-border/60 bg-surface-sunken/60 px-3 py-2.5">
                      <MiniStat label="Deposited" value={formatCurrency(deposit.amount)} />
                      <MiniStat label="Deducted" value={formatCurrency(deposit.total_deducted)} tone="text-warning" />
                      <MiniStat label="Refunded" value={formatCurrency(deposit.total_refunded)} />
                    </dl>

                    <div className="mt-3 flex flex-wrap items-center justify-end gap-1 border-t border-border/60 pt-3">
                      <CardActions actions={actions} />
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </CardContent>
      </Card>

      <Card className="overflow-hidden shadow-[0_14px_40px_-28px_rgba(0,0,0,0.4)]">
        <CardContent className="space-y-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-info/12 text-info ring-1 ring-info/20">
                <BookOpen className="h-5 w-5" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-base font-semibold tracking-tight text-foreground">Deposit ledger</h2>
                  <span className="rounded-full bg-surface-sunken px-2 py-0.5 font-mono text-[10px] text-muted-foreground">
                    {formatNumber(ledger.data?.meta.total ?? 0)} entries · this session
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-muted-foreground">Chronological audit of deposits, deductions and refunds</p>
              </div>
            </div>
            <Button variant="outline" size="sm" onClick={() => navigate('/customers/deposits')}>
              Full deposit ledger
            </Button>
          </div>

          {entries.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border bg-surface-sunken/40 py-6 text-center text-xs text-muted-foreground">
              No deposit ledger entries in this session yet.
            </div>
          ) : (
            <div className="space-y-2.5">
              {entries.map((entry) => {
                const meta = LEDGER_META[entry.type] ?? LEDGER_META.deposit
                return (
                  <div
                    key={entry.id}
                    className="relative overflow-hidden rounded-2xl border border-border/70 bg-surface-elevated p-3.5 transition-colors hover:border-primary/30"
                  >
                    <div className={cn('absolute inset-y-0 left-0 w-1', meta.rail)} />
                    <div className="flex flex-wrap items-center justify-between gap-3 pl-2">
                      <div className="flex min-w-0 items-center gap-3">
                        <div className={cn('grid h-9 w-9 shrink-0 place-items-center rounded-xl', meta.chip)}>
                          <meta.icon className="h-4 w-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className={cn('font-mono text-[10px] font-bold uppercase tracking-wider', meta.tone)}>{meta.label}</span>
                            <span className="font-mono text-[10px] text-primary">{entry.deposit_reference ?? '—'}</span>
                            <span className="font-mono text-[10px] text-muted-foreground">{formatDateTime(entry.happened_at)}</span>
                          </div>
                          <p className="mt-0.5 truncate text-xs text-muted-foreground">
                            {entry.description ?? entry.reference ?? 'Deposit ledger entry'}
                          </p>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-3">
                        <div className="text-right">
                          <p className={cn('font-mono text-sm font-extrabold', entry.amount >= 0 ? 'text-success' : 'text-destructive')}>
                            {entry.amount >= 0 ? '+' : ''}{formatCurrency(entry.amount)}
                          </p>
                          <p className="font-mono text-[10px] text-muted-foreground">Balance {formatCurrency(entry.balance_after)}</p>
                        </div>
                        {entry.receipt_id && (
                          <Button variant="ghost" size="sm" onClick={() => navigate(`/customers/receipts/${entry.receipt_id}`)}>
                            <ReceiptText className="h-3.5 w-3.5" /> Receipt
                          </Button>
                        )}
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Record customer deposit</DialogTitle>
            <DialogDescription>Prepaid funds for this session. A deposit receipt is issued immediately.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5">
                <Label>Amount</Label>
                <Input type="number" min="0.01" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" />
              </div>
              <div className="grid gap-1.5">
                <Label>Method</Label>
                <Select value={method} onValueChange={setMethod}>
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
              <Input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Reason or reference" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button loading={create.isPending} disabled={Number(amount) <= 0} onClick={() => create.mutate()}>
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
              Applied within this open session. Available: {formatCurrency(deducting?.available_balance ?? 0)}.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="grid gap-1.5">
              <Label>Deduction amount</Label>
              <Input type="number" min="0.01" max={deducting?.available_balance} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} />
            </div>
            <div className="grid gap-1.5">
              <Label>Description (optional)</Label>
              <Input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="e.g. Applied to store purchase" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeducting(null)}>Cancel</Button>
            <Button loading={deduct.isPending} disabled={Number(amount) <= 0 || Number(amount) > (deducting?.available_balance ?? 0)} onClick={() => deduct.mutate()}>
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
              <Input type="number" min="0.01" max={refunding?.available_balance} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} />
            </div>
            <div className="grid gap-1.5">
              <Label>Description (optional)</Label>
              <Input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="e.g. Unused deposit returned" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRefunding(null)}>Cancel</Button>
            <Button loading={refund.isPending} disabled={Number(amount) <= 0 || Number(amount) > (refunding?.available_balance ?? 0)} onClick={() => refund.mutate()}>
              Issue refund
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

const METHOD_META: Record<string, { label: string; icon: typeof Banknote }> = {
  cash: { label: 'Cash', icon: Banknote },
  bank_transfer: { label: 'Bank transfer', icon: Building2 },
  card: { label: 'Card', icon: CreditCard },
  online: { label: 'Online', icon: Globe },
}

const LEDGER_META = {
  deposit: {
    label: 'Deposit received', rail: 'bg-success', chip: 'bg-success/12 text-success',
    tone: 'text-success', icon: ArrowUpRight,
  },
  deduction: {
    label: 'Deduction', rail: 'bg-warning', chip: 'bg-warning/12 text-warning',
    tone: 'text-warning', icon: ArrowDownRight,
  },
  refund: {
    label: 'Refund', rail: 'bg-destructive', chip: 'bg-destructive/12 text-destructive',
    tone: 'text-destructive', icon: RotateCcw,
  },
  reversal: {
    label: 'Reversal', rail: 'bg-info', chip: 'bg-info/12 text-info',
    tone: 'text-info', icon: RotateCcw,
  },
} as const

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

function MiniStat({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="min-w-0">
      <dt className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">{label}</dt>
      <dd className={cn('mt-0.5 truncate font-mono text-xs font-bold', tone ?? 'text-foreground')}>{value}</dd>
    </div>
  )
}
