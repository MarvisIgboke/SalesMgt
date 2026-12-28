import { useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import { customersApi } from '@/lib/api/endpoints/customers'
import { customerSessionApi } from '@/lib/api/endpoints/customer-sessions'
import { customerRecordsApi } from '@/lib/api/endpoints/customer-records'
import { toast } from '@/components/ui/sonner'
import { ApiError } from '@/lib/api/errors'
import { formatCurrency } from '@/lib/utils'

export function NewDebitCustomerDialog({
  open,
  onOpenChange,
  defaultCustomerId,
  defaultSessionId,
  defaultType,
  onSaved,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  defaultCustomerId?: string
  defaultSessionId?: number
  defaultType?: 'refund_to_customer' | 'charge_customer'
  onSaved: () => void
}) {
  const [customerId, setCustomerId] = useState(defaultCustomerId && defaultCustomerId !== 'all' ? defaultCustomerId : '')
  const [type, setType] = useState<'refund_to_customer' | 'charge_customer'>(defaultType ?? 'charge_customer')
  const [sessionId, setSessionId] = useState(defaultSessionId ? String(defaultSessionId) : '')
  const [amount, setAmount] = useState('')
  const [reason, setReason] = useState('')

  const customers = useQuery({
    queryKey: ['customers', 'picker'],
    queryFn: () => customersApi.list({ per_page: 100 }),
    enabled: open,
  })

  const sessions = useQuery({
    queryKey: ['customer-sessions', 'open-picker', customerId],
    queryFn: () => customerSessionApi.list({ customer_id: Number(customerId), status: 'open', per_page: 50 }),
    enabled: open && customerId !== '',
  })

  const close = () => {
    setCustomerId(defaultCustomerId && defaultCustomerId !== 'all' ? defaultCustomerId : '')
    setType(defaultType ?? 'charge_customer')
    setSessionId(defaultSessionId ? String(defaultSessionId) : '')
    setAmount('')
    setReason('')
    onOpenChange(false)
  }

  const create = useMutation({
    mutationFn: () => customerRecordsApi.createDebit({
      customer_id: Number(customerId),
      type,
      amount: Number(amount),
      customer_session_id: sessionId ? Number(sessionId) : undefined,
      reason: reason || undefined,
    }),
    onSuccess: (res) => {
      toast.success(`Debit Customer ${res.data.reference} queued for finance approval`)
      close()
      onSaved()
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not record Debit Customer'),
  })

  const selectedCustomer = (customers.data?.data ?? []).find((c) => String(c.id) === customerId)

  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>New Debit Customer</DialogTitle>
          <DialogDescription>
            Records a standalone Debit transaction on the customer's session ledger after Finance approves.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="grid gap-1.5">
            <Label>Customer</Label>
            <Select value={customerId} onValueChange={(v) => { setCustomerId(v); setSessionId('') }}>
              <SelectTrigger><SelectValue placeholder="Select customer" /></SelectTrigger>
              <SelectContent>
                {(customers.data?.data ?? []).map((c) => (
                  <SelectItem key={c.id} value={String(c.id)}>{c.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-1.5">
            <Label>Type</Label>
            <Select value={type} onValueChange={(v) => setType(v as 'refund_to_customer' | 'charge_customer')}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="refund_to_customer">Refund to Customer</SelectItem>
                <SelectItem value="charge_customer">Charge Customer</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-1.5">
            <Label>Open session (optional)</Label>
            <Select value={sessionId} onValueChange={setSessionId}>
              <SelectTrigger><SelectValue placeholder="Auto-select open session" /></SelectTrigger>
              <SelectContent>
                {(sessions.data?.data ?? []).map((s) => (
                  <SelectItem key={s.id} value={String(s.id)}>{s.reference} · {s.branch_name ?? 'Branch'}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-1.5">
            <Label>Amount (₦)</Label>
            <Input
              type="number"
              min="0.01"
              step="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0.00"
            />
          </div>
          <div className="grid gap-1.5">
            <Label>Reason (optional)</Label>
            <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Service charge" />
          </div>
          <div className="flex items-center justify-between rounded-xl bg-surface-sunken/60 px-3 py-2">
            <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
              {selectedCustomer?.name ?? 'Debit'} · {type === 'charge_customer' ? 'Charge Customer' : 'Refund to Customer'}
            </span>
            <span className="font-mono text-sm font-extrabold">{formatCurrency(Number(amount) || 0)}</span>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={close}>Cancel</Button>
          <Button
            loading={create.isPending}
            disabled={customerId === '' || Number(amount) <= 0}
            onClick={() => create.mutate()}
          >
            Request Debit Customer
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
