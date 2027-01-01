import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { FileText, Printer } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { customersApi } from '@/lib/api/endpoints/customers'
import { posInvoicesApi, type PosInvoiceDocument } from '@/lib/api/endpoints/pos-invoices'
import type { CartResponse } from '@/lib/api/endpoints/pos'
import { PosInvoiceDocumentView } from './pos-invoice-document'
import { ApiError } from '@/lib/api/errors'
import { toast } from '@/components/ui/sonner'
import { formatCurrency, formatNumber } from '@/lib/utils'

export function IssueInvoiceDialog({
  open,
  onOpenChange,
  cart,
  cartReference,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  cart: CartResponse | undefined
  cartReference: string | null
}) {
  const queryClient = useQueryClient()
  const [customerId, setCustomerId] = useState('')
  const [dueDate, setDueDate] = useState('')
  const [notes, setNotes] = useState('')
  const [document, setDocument] = useState<PosInvoiceDocument | null>(null)

  const customers = useQuery({
    queryKey: ['customers', 'invoice-picker'],
    queryFn: () => customersApi.list({ per_page: 100 }),
    enabled: open,
  })

  const issue = useMutation({
    mutationFn: () => posInvoicesApi.issue({
      customer_id: Number(customerId),
      reference: cartReference ?? undefined,
      due_date: dueDate || undefined,
      notes: notes || undefined,
    }),
    onSuccess: async (res) => {
      toast.success(`Invoice ${res.data.reference} issued — sent to finance for approval`)
      void queryClient.invalidateQueries({ queryKey: ['pos-cart'] })
      void queryClient.invalidateQueries({ queryKey: ['pos-invoices'] })
      void queryClient.invalidateQueries({ queryKey: ['finance'] })
      try {
        const doc = await posInvoicesApi.document(res.data.id)
        setDocument(doc.data)
      } catch {
        setDocument(null)
      }
      setCustomerId('')
      setDueDate('')
      setNotes('')
      onOpenChange(false)
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not issue invoice'),
  })

  const items = cart?.items ?? []
  const canIssue = customerId !== '' && items.length > 0

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><FileText className="h-5 w-5 text-primary" /> Issue Invoice</DialogTitle>
            <DialogDescription>
              Snapshot the cart as a printable invoice for finance payment confirmation. Stock, sale and payment are not recorded until finance approves.
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-3">
            <div className="grid gap-1.5">
              <Label>Customer (required)</Label>
              <select
                value={customerId}
                onChange={(e) => setCustomerId(e.target.value)}
                className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm"
              >
                <option value="">Select a registered customer...</option>
                {(customers.data?.data ?? []).map((c) => (
                  <option key={c.id} value={String(c.id)}>{c.name}{c.phone ? ` · ${c.phone}` : ''}</option>
                ))}
              </select>
            </div>
            <div className="grid gap-1.5">
              <Label>Due date (optional)</Label>
              <Input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
            </div>
            <div className="grid gap-1.5">
              <Label>Notes (optional)</Label>
              <Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. 30-day credit terms" />
            </div>

            <div className="rounded-xl border border-border/70 bg-surface-sunken/40 p-3">
              <p className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                {items.length} item{items.length === 1 ? '' : 's'} · {formatNumber(items.reduce((s, i) => s + Number(i.quantity), 0))} units
              </p>
              <div className="mt-2 max-h-36 space-y-1 overflow-y-auto">
                {items.map((item) => (
                  <div key={item.id} className="flex items-center justify-between gap-2 text-xs">
                    <span className="truncate text-foreground">{item.product_name}</span>
                    <span className="shrink-0 font-mono text-muted-foreground">
                      {formatNumber(item.quantity)} × {formatCurrency(item.unit_price)} = {formatCurrency(item.line_total)}
                    </span>
                  </div>
                ))}
              </div>
              <div className="mt-2 flex items-center justify-between border-t border-border/60 pt-2 text-sm font-bold">
                <span>Invoice total</span>
                <span className="font-mono text-primary">{formatCurrency(cart?.total ?? 0)}</span>
              </div>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button loading={issue.isPending} disabled={!canIssue} onClick={() => issue.mutate()}>
              <Printer className="h-4 w-4" /> Issue invoice
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={document !== null} onOpenChange={(o) => !o && setDocument(null)}>
        <DialogContent className="max-h-[92vh] max-w-4xl overflow-y-auto">
          {document && <PosInvoiceDocumentView doc={document} onClose={() => setDocument(null)} />}
        </DialogContent>
      </Dialog>
    </>
  )
}
