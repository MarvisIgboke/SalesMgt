import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { salesApi, type SaleListItem } from '@/lib/api/endpoints/sales'
import { toast } from '@/components/ui/sonner'
import { ApiError } from '@/lib/api/errors'
import { formatCurrency } from '@/lib/utils'

export function CancelSaleDialog({
  sale,
  onClose,
  onSaved,
}: {
  sale: SaleListItem | null
  onClose: () => void
  onSaved: () => void
}) {
  const [reason, setReason] = useState('')

  const cancel = useMutation({
    mutationFn: () => salesApi.cancel(sale!.id, reason || undefined),
    onSuccess: () => {
      toast.success(`Sale ${sale?.reference} cancelled.`)
      setReason('')
      onClose()
      onSaved()
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not cancel sale'),
  })

  return (
    <Dialog open={sale !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Cancel sale {sale?.reference}</DialogTitle>
          <DialogDescription>
            This reverses stock and marks the sale cancelled. Amount: {formatCurrency(sale?.total ?? 0)}.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-1.5">
          <Label>Reason (optional)</Label>
          <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Entered in error" />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Keep sale</Button>
          <Button variant="destructive" loading={cancel.isPending} onClick={() => cancel.mutate()}>
            Cancel sale
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
