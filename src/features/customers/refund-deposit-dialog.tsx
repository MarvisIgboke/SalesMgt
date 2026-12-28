import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { customerDepositApi } from '@/lib/api/endpoints/customer-deposits'
import type { CustomerDepositRecord } from '@/lib/api/endpoints/customer-records'
import { toast } from '@/components/ui/sonner'
import { ApiError } from '@/lib/api/errors'
import { formatCurrency } from '@/lib/utils'

export function RefundDepositDialog({
  deposit,
  onClose,
  onSaved,
}: {
  deposit: CustomerDepositRecord | null
  onClose: () => void
  onSaved: () => void
}) {
  const [amount, setAmount] = useState('')
  const [description, setDescription] = useState('')

  const refund = useMutation({
    mutationFn: () => customerDepositApi.refund(deposit!.id, {
      amount: Number(amount),
      description: description || undefined,
    }),
    onSuccess: (res) => {
      toast.success(`Refund receipt ${res.data.receipt_reference} issued.`)
      close()
      onSaved()
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not refund deposit'),
  })

  const available = Number(deposit?.available_balance ?? 0)

  const close = () => {
    setAmount('')
    setDescription('')
    onClose()
  }

  return (
    <Dialog open={deposit !== null} onOpenChange={(open) => !open && close()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Refund deposit {deposit?.reference}</DialogTitle>
          <DialogDescription>
            Returns unused funds to {deposit?.customer_name ?? 'the customer'} and issues a refund receipt.
            Available: {formatCurrency(available)}.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="grid gap-1.5">
            <Label>Refund amount</Label>
            <Input
              type="number"
              min="0.01"
              max={available}
              step="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0.00"
            />
          </div>
          <div className="grid gap-1.5">
            <Label>Description (optional)</Label>
            <Input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="e.g. Unused deposit returned" />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={close}>Cancel</Button>
          <Button
            loading={refund.isPending}
            disabled={Number(amount) <= 0 || Number(amount) > available}
            onClick={() => refund.mutate()}
          >
            Issue refund
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
