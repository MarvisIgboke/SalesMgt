import { useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import { customerInvoiceApi } from '@/lib/api/endpoints/customer-invoices'
import { type CustomerCard } from '@/lib/api/endpoints/customers'
import { toast } from '@/components/ui/sonner'
import { ApiError } from '@/lib/api/errors'

interface EligibleCredit {
  id: number
  reference: string
  description: string
  amount: number
}

export function NewInvoiceDialog({
  open,
  onOpenChange,
  customerOptions,
  defaultCustomerId,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  customerOptions: CustomerCard[]
  defaultCustomerId: string
}) {
  const [selectedCustomerId, setSelectedCustomerId] = useState(
    defaultCustomerId && defaultCustomerId !== 'all' ? defaultCustomerId : 'all',
  )
  const [selectedSaleIds, setSelectedSaleIds] = useState<number[]>([])
  const selectCustomer = (id: string) => {
    setSelectedCustomerId(id)
    setSelectedSaleIds([])
  }

  const eligibleQuery = useQueryEligible(selectedCustomerId !== 'all' ? Number(selectedCustomerId) : null, open)

  const create = useMutation({
    mutationFn: () => customerInvoiceApi.create({
      customer_id: Number(selectedCustomerId),
      items: selectedSaleIds.map((id) => ({ source_type: 'sale', source_id: id })),
    }),
    onSuccess: () => {
      toast.success('Invoice created from selected credit sales.')
      setSelectedSaleIds([])
      onOpenChange(false)
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not create invoice'),
  })

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>New customer invoice</DialogTitle>
          <DialogDescription>
            Select a customer, then tick the credit sales to place on the invoice.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="grid gap-1.5">
            <Label>Customer</Label>
            <Select value={selectedCustomerId} onValueChange={selectCustomer}>
              <SelectTrigger><SelectValue placeholder="Select customer" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Select customer</SelectItem>
                {customerOptions.map((c) => (
                  <SelectItem key={c.id} value={String(c.id)}>{c.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {selectedCustomerId !== 'all' && eligibleQuery.data?.data && (
            <div className="max-h-72 space-y-1.5 overflow-y-auto rounded-xl border border-border/70 p-3">
              {(eligibleQuery.data.data as EligibleCredit[]).map((sale) => {
                const checked = selectedSaleIds.includes(sale.id)
                return (
                  <label key={sale.id} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-xs hover:bg-surface-sunken/60">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => setSelectedSaleIds((prev) => checked ? prev.filter((id) => id !== sale.id) : [...prev, sale.id])}
                    />
                    <span className="min-w-0 flex-1 truncate">
                      {sale.reference} · {sale.description}
                    </span>
                    <span className="font-mono font-semibold">₦{sale.amount.toLocaleString()}</span>
                  </label>
                )
              })}
              {(eligibleQuery.data.data as EligibleCredit[]).length === 0 && (
                <p className="py-4 text-center text-xs text-muted-foreground">No eligible credit sales for this customer.</p>
              )}
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button
            loading={create.isPending}
            disabled={selectedCustomerId === 'all' || selectedSaleIds.length === 0}
            onClick={() => create.mutate()}
          >
            Create invoice
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function useQueryEligible(customerId: number | null, enabled: boolean) {
  return useQuery({
    queryKey: ['customer-invoices', 'eligible', customerId],
    queryFn: () => customerInvoiceApi.eligibleCredits(customerId as number),
    enabled,
  })
}
