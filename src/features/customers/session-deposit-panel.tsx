import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import {
  BookOpen,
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

  return (
    <div className="space-y-3">
      <Card>
        <CardContent className="px-0 pt-4">
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 pb-3">
            <div className="flex items-center gap-2">
              <Wallet className="h-4 w-4 text-primary" />
              <p className="text-sm font-semibold">Customer deposits</p>
              <span className="font-mono text-sm font-bold text-success">{formatCurrency(available)}</span>
              <span className="font-mono text-[10px] text-muted-foreground">({formatNumber(rows.length)} active)</span>
            </div>
            {isOpen && canCreate && (
              <Button size="sm" onClick={() => { setAmount(''); setMethod('cash'); setDescription(''); setCreateOpen(true) }}>
                <Plus className="h-4 w-4" /> Record deposit
              </Button>
            )}
          </div>

          {deposits.isLoading ? (
            <div className="px-4"><LoadingState rows={2} /></div>
          ) : rows.length === 0 ? (
            <div className="px-4 pb-2">
              <EmptyState
                title="No active deposits"
                description={isOpen ? 'Record prepaid funds for this customer; a receipt is issued immediately.' : 'Open the session to record or deduct deposits.'}
                icon={<Wallet className="h-6 w-6" />}
              />
            </div>
          ) : (
            <div className="space-y-2.5 px-4 pb-3">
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
                return (
                  <Card key={deposit.id} className="bg-surface-elevated/70">
                    <CardContent className="flex flex-wrap items-center justify-between gap-3 p-3.5">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-bold text-primary">{deposit.reference}</span>
                          <StatusBadge status={deposit.status} />
                          {deposit.method && <span className="font-mono text-[10px] uppercase text-muted-foreground">{deposit.method}</span>}
                        </div>
                        <p className="font-mono text-[10px] text-muted-foreground">
                          Deposited {formatCurrency(deposit.amount)} · Deducted {formatCurrency(deposit.total_deducted)} · Refunded {formatCurrency(deposit.total_refunded)} · {formatDate(deposit.created_at)}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-3">
                        <div className="text-right">
                          <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Available</p>
                          <p className="font-mono text-base font-bold text-success">{formatCurrency(deposit.available_balance)}</p>
                        </div>
                        <CardActions actions={actions} />
                      </div>
                    </CardContent>
                  </Card>
                )
              })}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardContent className="px-0 pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 pb-3">
            <p className="flex items-center gap-2 text-sm font-semibold">
              <BookOpen className="h-4 w-4 text-primary" /> Deposit ledger · this session
              <span className="font-mono text-[10px] text-muted-foreground">({formatNumber(ledger.data?.meta.total ?? 0)})</span>
            </p>
            <Button variant="outline" size="sm" onClick={() => navigate('/customers/deposits')}>
              Full deposit ledger
            </Button>
          </div>
          {entries.length === 0 ? (
            <p className="px-4 pb-3 text-xs text-muted-foreground">No deposit ledger entries in this session yet.</p>
          ) : (
            <div className="space-y-2 px-4 pb-3">
              {entries.map((entry) => (
                <div key={entry.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/70 bg-surface p-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-[10px] uppercase font-semibold text-foreground">{entry.type}</span>
                      <span className="font-mono text-[10px] text-primary">{entry.deposit_reference ?? '—'}</span>
                      <span className="font-mono text-[10px] text-muted-foreground">{formatDateTime(entry.happened_at)}</span>
                    </div>
                    <p className="mt-0.5 truncate text-xs text-muted-foreground">
                      {entry.description ?? entry.reference ?? 'Deposit ledger entry'}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className={cn('font-mono text-sm font-bold', entry.amount >= 0 ? 'text-success' : 'text-destructive')}>
                      {entry.amount >= 0 ? '+' : ''}{formatCurrency(entry.amount)}
                    </span>
                    <span className="font-mono text-[10px] text-muted-foreground">Bal {formatCurrency(entry.balance_after)}</span>
                    {entry.receipt_id && (
                      <Button variant="ghost" size="sm" onClick={() => navigate(`/customers/receipts/${entry.receipt_id}`)}>
                        <ReceiptText className="h-3.5 w-3.5" /> Receipt
                      </Button>
                    )}
                  </div>
                </div>
              ))}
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
