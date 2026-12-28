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
import { salesApi } from '@/lib/api/endpoints/sales'
import { toast } from '@/components/ui/sonner'
import { ApiError } from '@/lib/api/errors'
import { cn, formatCurrency, formatNumber } from '@/lib/utils'

export function NewRefundDialog({
  open,
  onOpenChange,
  onSaved,
  initialSaleId,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onSaved: () => void
  initialSaleId?: number | null
}) {
  const [saleId, setSaleId] = useState(initialSaleId ? String(initialSaleId) : '')
  const [type, setType] = useState<'refund_to_customer' | 'charge_customer'>('refund_to_customer')
  const [reason, setReason] = useState('')
  const [quantities, setQuantities] = useState<Record<number, string>>({})

  const sales = useQuery({
    queryKey: ['refund', 'eligible-sales'],
    queryFn: () => salesApi.list({ per_page: 100 }),
    enabled: open,
  })

  const eligible = (sales.data?.data ?? []).filter((sale) =>
    ['completed', 'verified', 'partially_refunded'].includes(sale.status),
  )

  const detail = useQuery({
    queryKey: ['sales', 'refund-detail', saleId],
    queryFn: () => salesApi.get(Number(saleId)),
    enabled: open && saleId !== '',
  })

  const items = detail.data?.data.items ?? []
  const total = items.reduce((sum, item) => {
    const qty = Number(quantities[item.id] ?? 0)
    return sum + (Number.isFinite(qty) && qty > 0 ? qty * item.unit_price : 0)
  }, 0)

  const close = () => {
    setSaleId('')
    setType('refund_to_customer')
    setReason('')
    setQuantities({})
    onOpenChange(false)
  }

  const create = useMutation({
    mutationFn: () => salesApi.refund(Number(saleId), {
      type,
      reason: reason || undefined,
      items: items
        .map((item) => ({ sale_item_id: item.id, quantity: Number(quantities[item.id] ?? 0) }))
        .filter((item) => item.quantity > 0),
    }),
    onSuccess: () => {
      toast.success('Debit Customer request recorded; awaiting finance approval')
      close()
      onSaved()
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not record Debit Customer'),
  })

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Debit Customer</DialogTitle>
          <DialogDescription>
            Select a type and sale. The Debit entry is posted to the customer's session ledger only after Finance approves.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="grid gap-1.5">
            <Label>Type</Label>
            <Select value={type} onValueChange={(value) => setType(value as 'refund_to_customer' | 'charge_customer')}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="refund_to_customer">Refund to Customer</SelectItem>
                <SelectItem value="charge_customer">Charge Customer</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-1.5">
            <Label>Sale</Label>
            <Select value={saleId} onValueChange={(value) => { setSaleId(value); setQuantities({}) }}>
              <SelectTrigger><SelectValue placeholder="Select sale" /></SelectTrigger>
              <SelectContent>
                {eligible.map((sale) => (
                  <SelectItem key={sale.id} value={String(sale.id)}>
                    {sale.reference} · {sale.customer_name ?? 'Walk-in'} · {formatCurrency(sale.total)} ({sale.status.replace(/_/g, ' ')})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {saleId !== '' && detail.isLoading && <p className="text-xs text-muted-foreground">Loading sale items…</p>}
          {saleId !== '' && !detail.isLoading && (
            <div className="max-h-64 space-y-1.5 overflow-y-auto rounded-xl border border-border/70 p-3">
              {items.map((item) => {
                const refundable = Math.max(0, item.quantity - item.refunded_quantity)
                return (
                  <div key={item.id} className="flex items-center gap-3 rounded-lg px-2 py-1.5 text-xs hover:bg-surface-sunken/60">
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold">{item.name}</p>
                      <p className="font-mono text-[10px] text-muted-foreground">
                        Refundable {formatNumber(refundable)} · {formatCurrency(item.unit_price)} each
                      </p>
                    </div>
                    <Input
                      type="number"
                      min="0"
                      max={refundable}
                      step="0.01"
                      disabled={refundable <= 0}
                      value={quantities[item.id] ?? '0'}
                      onChange={(e) => setQuantities((prev) => ({ ...prev, [item.id]: e.target.value }))}
                      className="h-8 w-20 text-right font-mono text-xs"
                    />
                  </div>
                )
              })}
              {items.length === 0 && (
                <p className="py-4 text-center text-xs text-muted-foreground">No items on this sale.</p>
              )}
            </div>
          )}

          <div className="grid gap-1.5">
            <Label>Reason (optional)</Label>
            <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Damaged goods" />
          </div>

          <div className={cn('flex items-center justify-between rounded-xl bg-surface-sunken/60 px-3 py-2')}>
            <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Debit total</span>
            <span className="font-mono text-sm font-extrabold text-foreground">{formatCurrency(total)}</span>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={close}>Cancel</Button>
          <Button
            loading={create.isPending}
            disabled={saleId === '' || total <= 0}
            onClick={() => create.mutate()}
          >
            Request Debit Customer
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
